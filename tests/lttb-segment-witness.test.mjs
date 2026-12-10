import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,sampleIndices,createHitIndex,createChartEngine} from '../dist/index.js';
import {columnarSummary,cachedColumnarRuns} from '../dist/data.js';

function split(rows){
 const runs=[];
 for(let i=0;i<rows.length;){
  const missing=rows[i].y===null,start=i++;
  while(i<rows.length&&(rows[i].y===null)===missing)i++;
  runs.push({missing,ids:Array.from({length:i-start},(_,j)=>start+j)});
 }
 return runs;
}
// Independent integer determinant. Multiply the centroid displacement
// by its population instead of computing a rounded mean. Rank every
// original candidate, including the last row of each half-open bucket.
function select(rows,ids,algorithm,budget){
 if(ids.length<=budget)return ids.slice();
 const buckets=algorithm==='lttb'?budget-2:Math.floor((budget-2)/2);
 const interior=BigInt(ids.length-2),cut=b=>1+Number(BigInt(b)*interior/BigInt(buckets));
 const selected=[ids[0]];
 for(let b=0;b<buckets;b++){
  const candidates=ids.slice(cut(b),cut(b+1));
  if(algorithm==='min-max'){
   let lo=candidates[0],hi=lo;
   for(const id of candidates){
    if(rows[id].y<rows[lo].y)lo=id;
    if(rows[id].y>rows[hi].y)hi=id;
   }
   selected.push(...[...new Set([lo,hi])].sort((a,b)=>a-b));
  }else{
   const anchor=rows[selected.at(-1)],ax=BigInt(anchor.x),ay=BigInt(anchor.y);
   const next=ids.slice(cut(b+1),b===buckets-1?ids.length:cut(b+2));
   const dx=next.reduce((sum,id)=>sum+BigInt(rows[id].x)-ax,0n);
   const dy=next.reduce((sum,id)=>sum+BigInt(rows[id].y)-ay,0n);
   const area=id=>{
    const p=rows[id],s=(BigInt(p.x)-ax)*dy-(BigInt(p.y)-ay)*dx;
    return s<0n?-s:s;
   };
   let winner=candidates[0],best=area(winner);
   for(const id of candidates.slice(1)){const score=area(id);if(score>best){winner=id;best=score;}}
   selected.push(winner);
  }
 }
 return selected.concat(ids.at(-1));
}
function reference(rows,algorithm,budget){
 return split(rows).flatMap(({missing,ids})=>missing?[ids[0]]:select(rows,ids,algorithm,budget));
}
function columns(rows){
 return new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN),
  size:Float64Array.from(rows,p=>p.size??NaN)});
}
function sources(rows){
 const cold=columns(rows),warm=columns(rows);columnarSummary(warm);
 assert.equal(cachedColumnarRuns(cold),undefined);assert.ok(cachedColumnarRuns(warm));
 const ring=storage=>{
  const r=new RingBuffer(rows.length,{snapshotStorage:storage}),shift=1021%rows.length;
  if(shift)r.appendMany(rows.slice(-shift));
  r.appendMany(rows);
  const data=r.snapshot();assert.deepEqual([...data],rows);return data;
 };
 return [rows,cold,warm,ring('contiguous'),ring('segmented')];
}
function signal(n,seed){
 return Array.from({length:n},(_,i)=>({x:i*2+(i%3===0?0:1),y:(i*i*13+i*seed*7+seed*3)%239-119}));
}
test('LTTB exact winners cross scalar and segmented bucket thresholds without losing centroid or candidate endpoints',()=>{
 const rows=[{x:0,y:null},{x:1,y:null}];
 const fixtures=[[191,1],[194,135],[197,99],[198,184],[203,95]];
 const witnesses=[
  [0,22,69,129,190],[0,22,94,192,193],[0,20,77,195,196],
  [0,3,70,196,197],[0,2,82,201,202]
 ];
 for(const [j,[n,seed]] of fixtures.entries()){
  const run=signal(n,seed);
  assert.deepEqual(reference(run,'lttb',5),witnesses[j]);
  rows.push(...run,{x:0,y:null},{x:1,y:null});
 }
 // Constant X/Y, exact triangle ties, and very short segments must
 // share the same source-order contract as the nondegenerate runs.
 for(const run of [
  Array.from({length:197},(_,i)=>({x:0,y:i%19-9})),
  Array.from({length:194},(_,i)=>({x:i,y:-0})),
  Array.from({length:203},(_,i)=>({x:i,y:2*i-5})),
  [{x:5,y:1}],[{x:6,y:2},{x:7,y:3}]
 ])rows.push(...run,{x:0,y:null},{x:1,y:null});
 rows.forEach((p,i)=>{p.size=i;});
 const saved=structuredClone(rows);let checks=0;
 for(const data of sources(rows))for(const algorithm of ['lttb','min-max']){
  for(const budget of [4,5,6,7,9,17,64,127,2048]){
   const wanted=reference(rows,algorithm,budget),options={algorithm,maxPointsPerSegment:budget};
   const actual=sampleIndices(data,options),again=sampleIndices(data,options);
   assert.deepEqual(actual,Uint32Array.from(wanted));
   assert.deepEqual(again,actual);assert.equal(actual.byteOffset,0);
   assert.equal(actual.byteLength,actual.buffer.byteLength);assert.notEqual(actual.buffer,again.buffer);
   actual[0]=0xffffffff;assert.deepEqual(again,Uint32Array.from(wanted));
   checks++;
  }
 }
 assert.equal(checks,90);assert.deepEqual(rows,saved);
});

function logRows(){
 const rows=[];
 const gap=()=>rows.push({x:1,y:null,size:rows.length},{x:1,y:null,size:rows.length+1});
 function run(first,last,repeat){
  for(let exponent=first;exponent<=last;exponent++)for(let j=0;j<repeat;j++){
   const id=rows.length;rows.push({x:2**exponent,y:id+1,size:id});
  }
  gap();
 }
 gap();run(0,2,5);run(0,16,32);run(2,14,17);run(16,16,1);
 run(4,4,1);run(3,3,1);run(12,12,1);run(13,13,1);
 rows.push({x:1,y:rows.length+1,size:rows.length});
 rows.push({x:65536,y:rows.length+1,size:rows.length});gap();
 return rows;
}
// On a power-of-two domain the mathematical projected X coordinate
// is an integer multiple of 16px. Retain the endpoints of every
// original edge meeting the closed guard band, rather than duplicate
// the production binary-search implementation.
function clipped(rows,ids,window){
 const [lo,hi]=window,position=id=>32+16*(Math.log2(rows[id].x)-lo);
 assert.equal(hi-lo,8);
 if(ids.length===1)return position(ids[0])>=28&&position(ids[0])<=164?ids:[];
 const retained=new Set();
 for(let j=1;j<ids.length;j++){
  if(position(ids[j-1])<=163&&position(ids[j])>=29){
   retained.add(ids[j-1]);retained.add(ids[j]);
  }
 }
 return [...retained];
}
function model(rows,kind,orientation,window,algorithm,budget){
 const marks=[],hits=[],horizontal=orientation==='horizontal';
 // Use logical Y increasing from 32 to 160; vertical physical Y is
 // 192 minus that position, not the domain's raw data value.
 const project=id=>{
  const x=32+16*(Math.log2(rows[id].x)-window[0]),y=32+rows[id].y/16;
  return horizontal?[y,x]:[x,192-y];
 };
 const baseline=point=>horizontal?[32,point[1]]:[point[0],160];
 for(const {missing,ids} of split(rows)){
  if(missing)continue;
  const kept=clipped(rows,ids,window);
  if(!kept.length)continue;
  const picks=algorithm?select(rows,kept,algorithm,budget):kept;
  const coords=picks.map(project),single=kept.length===1;
  if(kind==='area'&&!single)marks.push({type:'polygon',color:'blue',coordinates:[baseline(coords[0]),...coords,baseline(coords.at(-1))].flat()});
  marks.push(single?{type:'dots',color:'blue',radius:3,coordinates:coords.flat()}:
   {type:'polyline',color:'red',lineWidth:4,coordinates:coords.flat()});
  for(const [j,id] of picks.entries()){
   const [x,y]=coords[j];
   hits.push({source:{kind:'cartesian',seriesId:'a',pointIndex:id,point:rows[id]},
    geometry:single?{kind:'circle',x,y,radius:3}:{kind:'point',x,y}});
  }
 }
 return {marks,hits};
}
function config(data,kind,orientation,window,algorithm,budget){
 return {width:192,height:192,insets:{left:32,right:32,top:32,bottom:32},orientation,hitTesting:true,
  xAxis:{scale:'log',domain:[1,65536],viewport:window.map(e=>2**e)},
  yAxis:{domain:[0,2048],viewport:[0,2048]},
  series:[{id:'a',kind,data,baseline:0,viewportCulling:true,style:{stroke:'red',fill:'blue',lineWidth:4,radius:3},
   ...(algorithm?{sampling:{algorithm,maxPointsPerSegment:budget}}:{})}]};
}
function verify(scene,index,wanted){
 assert.deepEqual(scene.plot,{x:32,y:32,width:128,height:128});
 assert.equal(scene.marks.length,wanted.marks.length);
 assert.equal(scene.hitTargets.length,wanted.hits.length);
 const near=(a,b)=>assert.ok(Math.abs(a-b)<=2e-10,'projected coordinate '+a+' != '+b);
 for(const [i,mark] of scene.marks.entries()){
  const expected=wanted.marks[i];
  assert.deepEqual({...mark,coordinates:undefined},{...expected,coordinates:undefined});
  assert.equal(mark.coordinates.length,expected.coordinates.length);
  for(const [j,v] of mark.coordinates.entries())near(v,expected.coordinates[j]);
 }
 for(const [i,hit] of scene.hitTargets.entries()){
  const expected=wanted.hits[i],g=hit.geometry;
  assert.deepEqual(hit.source,expected.source);
  assert.deepEqual({...g,x:undefined,y:undefined},{...expected.geometry,x:undefined,y:undefined});
  near(g.x,expected.geometry.x);near(g.y,expected.geometry.y);
  if(i%11===0||i===scene.hitTargets.length-1){
   const winner=g.x>=32&&g.x<=160&&g.y>=32&&g.y<=160?
    scene.hitTargets.findLast(({geometry:h})=>Math.hypot(g.x-h.x,g.y-h.y)<=(h.radius??0)):undefined;
   assert.deepEqual(index.hitTest(g.x,g.y,0),winner?{...winner,distance:0}:undefined);
  }
 }
}
test('logarithmic culling precedes raw-coordinate sampling and preserves the exact original hit provenance',()=>{
 const rows=logRows(),saved=structuredClone(rows);
 // LTTB is defined on the original observations, not the nonlinear
 // screen projection. Verify the fixture distinguishes those choices.
 const projected=rows.map(p=>({...p,x:Math.log2(p.x)}));
 let distinguish=0;
 for(const window of [[4,12],[5,13]])for(const {missing,ids} of split(rows)){
  if(missing)continue;
  const kept=clipped(rows,ids,window);
  if(kept.length>5){
   const raw=select(rows,kept,'lttb',5),screen=select(projected,kept,'lttb',5);
   if(raw.some((id,i)=>id!==screen[i]))distinguish++;
  }
 }
 assert.ok(distinguish>0,'raw/projected ranking must be observably different');
 let frames=0;
 for(const data of sources(rows))for(const kind of ['line','area'])for(const orientation of ['vertical','horizontal']){
  const initial=config(data,kind,orientation,[4,12],'lttb',5),failure=new Error('rejected sampled frame');
  let fail=false,updates=0;
  const chart=createChartEngine(initial,{render(){if(fail)throw failure;},destroy(){}});
  chart.on('update',()=>updates++);
  const old=chart.getScene(),oldIndex=createHitIndex(old),oldFrame=chart.getFrame();
  const before=model(rows,kind,orientation,[4,12],'lttb',5);
  try{
   verify(old,chart,before);frames++;
   fail=true;
   assert.throws(()=>chart.update(config(data,kind,orientation,[5,13],'lttb',5)),e=>e===failure);
   assert.equal(chart.getFrame(),oldFrame);assert.equal(updates,0);verify(chart.getScene(),chart,before);
   fail=false;
   for(const [window,algorithm,budget] of [
    [[5,13],'lttb',5],[[5,13],'min-max',7],[[4,12],undefined,0],[[4,12],'lttb',5]
   ]){
    const cfg=config(data,kind,orientation,window,algorithm,budget),wanted=model(rows,kind,orientation,window,algorithm,budget);
    chart.update(cfg);const scene=chart.getScene();verify(scene,chart,wanted);
    assert.equal(chart.getHitTargetCount(),wanted.hits.length);
    for(const [i,hit] of scene.hitTargets.entries())assert.deepEqual(chart.getHitTargetAt(i),hit);
    verify(old,oldIndex,before);frames++;
   }
   assert.equal(updates,4);
  }finally{chart.destroy();}
 }
 assert.equal(frames,100);assert.deepEqual(rows,saved);
});
