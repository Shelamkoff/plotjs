import test from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,createRegistry,createChartEngine,buildScene,createHitIndex} from '../dist/index.js';
import {columnarSummary} from '../dist/data.js';
import {buildCachedScene} from '../dist/scene.js';
import {FragmentedContourHitRange,fragmentedLineHits,HitList,rankHitRows} from '../dist/hit-storage.js';
import {createCachedHitIndex,carryStreamGrids} from '../dist/hit.js';

const kinds=[['line',{}],['step-line',{step:'before'}],['step-line',{step:'middle'}],['step-line',{step:'after'}],['area',{baseline:-3}]];
const row=i=>({x:i%100,y:i%13===2||i%13===4||i%13===9?null:i%2?-0:i%31,...(i%11===0?{}:{size:i%7===0?-0:i})});
const ascending=i=>({...row(i),x:i});
const cfg=(data,kind,options={},orientation='vertical')=>({width:800,height:450,xAxis:{domain:[0,20000]},yAxis:{domain:[-10,40]},orientation,hitTesting:true,series:[{id:'a',kind,data,...options}]});
function instrument(fn){
 const at=ColumnarData.prototype.at,Native=globalThis.Uint32Array,allocations=[];
 let reads=0;
 ColumnarData.prototype.at=function(i){reads++;return at.call(this,i);};
 globalThis.Uint32Array=new Proxy(Native,{construct(target,args){const a=Reflect.construct(target,args,target);allocations.push(a.length);return a;}});
 try{return {value:fn(),reads,allocations};}
 finally{ColumnarData.prototype.at=at;globalThis.Uint32Array=Native;}
}
function verify(range,expected,rows,marks){
 assert.ok(range instanceof FragmentedContourHitRange);
 assert.equal(range.length,expected.length);
 // Independently count the starts of nonmissing runs from the input.
 const runs=rows.filter((p,i)=>p.y!==null&&(i===0||rows[i-1].y===null)).length;
 assert.equal(marks.filter(m=>m.type!=='polygon').length,runs);
 assert.equal(range.descriptorBytes,runs*8);
 for(const i of [-1,.5,range.length,NaN,Infinity,'0',Number.MAX_SAFE_INTEGER+1])
  for(const read of [()=>range.rowAt(i),()=>range.geometryAt(i),()=>range.at(i)])
   assert.throws(read,{name:'RangeError',message:'Invalid contour hit ordinal'});
 for(const i of [-1,.5,rows.length+1,NaN,Infinity,'0',Number.MAX_SAFE_INTEGER+1])
  assert.throws(()=>range.rowRank(i),{name:'RangeError',message:'Invalid contour row rank'});
 // Sequential, reverse and alternating endpoint ordinals exercise the locality hint
 // and the independent source/geometry address calculations.
 for(const order of [Array.from({length:range.length},(_,i)=>i),Array.from({length:range.length},(_,i)=>range.length-1-i),Array.from({length:range.length},(_,i)=>i%2===0?i/2:range.length-1-(i-1)/2)]){
  for(const i of order){
   assert.equal(range.rowAt(i),expected[i].source.pointIndex);
   assert.deepEqual(range.geometryAt(i),expected[i].geometry);
   const record=range.at(i);assert.deepEqual(record,expected[i]);
   for(const obj of [record,record.source,record.source.point,record.geometry])assert.ok(Object.isFrozen(obj));
  }
 }
 let count=0;
 for(let row=0;row<=rows.length;row++){
  assert.equal(rankHitRows(range,row),count);
  if(rows[row]?.y!==null&&row<rows.length)count++;
 }
 const slice=new HitList([range]).slice(1,range.length-1);
 assert.equal(slice.length,range.length-2);
 for(const row of [0,1,rows.length>>1,rows.length])assert.equal(rankHitRows(slice,row),expected.slice(1,-1).filter(t=>t.source.pointIndex<row).length);
}
test('fragmented native contours allocate two numeric descriptors per run and defer all source records',()=>{
 const n=2051;
 for(const storage of ['contiguous','segmented','ordinary'])for(const [kind,options] of kinds)for(const orientation of ['vertical','horizontal']){
  const rows=Array.from({length:n},(_,i)=>ascending(i));
  let data;
  if(storage==='ordinary')data=new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN),size:Float64Array.from(rows,p=>p.size??NaN)});
  else{const ring=new RingBuffer(n,{snapshotStorage:storage});ring.appendMany(rows);data=ring.snapshot();}
  // Ordinary column summaries admit more runs than ring-local summaries:
  // test their direct range as well, but keep the bounded engine path.
  const spec=cfg(data,kind,options,orientation),expected=buildScene(cfg(rows,kind,options,orientation)),registry=createRegistry();
  const measured=instrument(()=>buildCachedScene(spec,registry)),built=measured.value;
  assert.equal(measured.reads,0);
  assert.deepEqual(built.scene.marks,expected.marks);
  const range=columnarSummary(data).runs===undefined?built.hits.slice(0,built.hits.length):fragmentedLineHits(data,'a',built.scene.marks,kind==='step-line'?(options.step==='middle'?3:2):1,kind==='area');
  verify(range,expected.hitTargets,rows,built.scene.marks);
  if(columnarSummary(data).runs===undefined){
   const runs=expected.marks.filter(m=>m.type!=='polygon').length;
   assert.deepEqual(measured.allocations,[runs,runs],'no per-point or synthetic vertex mapping');
  }
  const index=instrument(()=>createCachedHitIndex(built,new WeakMap()));
  assert.equal(index.reads,0);
  const p=built.scene.plot,q=[p.x+p.width*.42,p.y+p.height*.64,Number.MAX_VALUE],hit=instrument(()=>index.value.hitTest(...q));
  assert.ok(hit.reads<=1);
  assert.deepEqual(hit.value,createHitIndex(expected).hitTest(...q));
  const all=instrument(()=>built.scene.hitTargets);
  assert.equal(all.reads,expected.hitTargets.length);assert.deepEqual(all.value,expected.hitTargets);
  assert.equal(instrument(()=>built.scene.hitTargets).reads,0);assert.equal(built.scene.hitTargets,all.value);
  for(const obj of [all.value,all.value[0],all.value[0].source,all.value[0].source.point,all.value[0].geometry])assert.ok(Object.isFrozen(obj));
 }
});
test('fragmented hit spans survive bounded transitions, skips, failed renders and old-index access',()=>{
 const n=4099;
 for(const [kind,options] of kinds){
  const ring=new RingBuffer(n,{snapshotStorage:'segmented'}),registry=createRegistry(),cache=new WeakMap();
  let rows=Array.from({length:n},(_,i)=>({x:i,y:i%31,size:i})),cursor=n;
  ring.appendMany(rows);
  const spec=data=>cfg(data,kind,options),first=buildCachedScene(spec(ring.snapshot()),registry);
  let b=first;
  const oldIndex=createCachedHitIndex(first,cache),oldScene=buildScene(spec(rows));
  for(const [batch,pattern,query] of [[1024,'fragmented',true],[31,'fragmented',false],[33,'fragmented',true],[n-32,'full',true]]){
   const before=b,tail=Array.from({length:batch},(_,i)=>pattern==='full'?{x:cursor+i,y:i%31,size:i}:ascending(cursor+i));cursor+=batch;
   ring.appendMany(tail);rows=rows.concat(tail).slice(-n);
   const next=spec(ring.snapshot()),built=instrument(()=>buildCachedScene(next,registry,before));
   assert.equal(built.reads,0);b=built.value;carryStreamGrids(before,b,cache);
   const oracle=buildScene(spec(rows));assert.deepEqual(b.scene,oracle);
   const range=b.hits.slice(0,b.hits.length);
   if(columnarSummary(next.series[0].data).runs===undefined)assert.ok(range instanceof FragmentedContourHitRange);
   if(query){const p=b.scene.plot,q=[p.x+p.width*.42,p.y+p.height*.64,Number.MAX_VALUE];assert.deepEqual(createCachedHitIndex(b,cache).hitTest(...q),createHitIndex(oracle).hitTest(...q));}
  }
  const p=oldScene.plot,q=[p.x+p.width*.42,p.y+p.height*.64,Number.MAX_VALUE];
  assert.deepEqual(oldIndex.hitTest(...q),createHitIndex(oldScene).hitTest(...q));assert.deepEqual(first.scene,oldScene);
  let fail=false,updates=0,renders=0;
  const failure=Error('renderer refused fragmented contour');
  const chart=createChartEngine(spec(ring.snapshot()),{render(){renders++;if(fail)throw failure;},destroy(){}});
  chart.on('update',()=>updates++);
  try{
   const saved=chart.getScene(),frame=chart.getFrame(),savedIndex=createHitIndex(saved);
   const p=saved.plot,q=[p.x+p.width*.42,p.y+p.height*.64,Number.MAX_VALUE];
   const beforeHit=savedIndex.hitTest(...q);assert.deepEqual(chart.hitTest(...q),beforeHit);
   const tail=Array.from({length:1024},(_,i)=>ascending(cursor+i));
   ring.appendMany(tail);const candidate=spec(ring.snapshot());
   fail=true;assert.throws(()=>chart.update(candidate),e=>e===failure);
   assert.equal(chart.getFrame(),frame);assert.deepEqual(chart.getScene(),saved);
   assert.deepEqual(chart.hitTest(...q),beforeHit);assert.deepEqual([renders,updates],[2,0]);
   fail=false;assert.equal(instrument(()=>chart.update(candidate)).reads,0);
   assert.deepEqual(chart.getScene(),buildScene(spec(rows.concat(tail).slice(-n))));
   assert.deepEqual(savedIndex.hitTest(...q),beforeHit);assert.deepEqual([renders,updates],[3,1]);
  }finally{chart.destroy();}
 }
});
test('packed spans reject inconsistent contours and preserve explicit mapping paths',()=>{
 const n=2051,rows=Array.from({length:n},(_,i)=>ascending(i)),ring=new RingBuffer(n,{snapshotStorage:'segmented'});
 ring.appendMany(rows);const data=ring.snapshot();
 const area=buildScene(cfg(rows,'area'));
 for(const marks of [area.marks.slice(1),[...area.marks,area.marks[0]],area.marks.map(m=>m.type==='polygon'?{...m,coordinates:Float64Array.of(0,0)}:m)]){
  assert.throws(()=>fragmentedLineHits(data,'a',marks,1,true),/fragmented/);
 }
 const line=cfg(data,'line'),registry=createRegistry();
 for(const series of [{sampling:{algorithm:'min-max',maxPointsPerSegment:8}},{viewportCulling:true}]){
  const spec={...line,xAxis:{domain:[0,20000],viewport:[300,1500]},series:[{...line.series[0],...series}]};
  const b=buildCachedScene(spec,registry);
  assert.ok(!(b.hits.slice(0,b.hits.length) instanceof FragmentedContourHitRange));
  assert.deepEqual(b.scene,buildScene(spec));
 }
});

test('fragmented contours retain only real vertices and exact source rows through FIFO gaps and shape transitions',()=>{
 const n=2051,insets={left:64,right:64,top:64,bottom:64},all=Array.from({length:n+1061},(_,i)=>ascending(i));
 for(const [kind,options] of kinds)for(const orientation of ['vertical','horizontal']){
  const horizontal=orientation==='horizontal',radius=1/256;
  const spec=data=>({width:640,height:640,insets,orientation,hitTesting:true,
   xAxis:{domain:[0,32768],viewport:[0,32768]},yAxis:{domain:[-16,48],viewport:[-16,48]},
   series:[{id:'a',kind,data,...options,style:{radius}}]});
  // Independent dyadic projection and row-run model. Synthetic step
  // vertices and the area's baseline polygon are not pickable.
  function expected(rows){
   const hits=[];
   for(const [pointIndex,point] of rows.entries()){
    if(point.y===null)continue;
    const c=64+point.x/64,v=horizontal?192+8*point.y:448-8*point.y;
    const x=horizontal?v:c,y=horizontal?c:v;
    const singleton=(pointIndex===0||rows[pointIndex-1].y===null)&&
     (pointIndex===rows.length-1||rows[pointIndex+1].y===null);
    const geometry=singleton?{kind:'circle',x,y,radius}:{kind:'point',x,y};
    hits.push({source:{kind:'cartesian',seriesId:'a',pointIndex,point},geometry});
   }
   return hits;
  }
  function verifyFrame(built,index,rows){
   assert.deepEqual(built.scene.plot,{x:64,y:64,width:512,height:512});
   const hits=expected(rows);
   verify(built.hits.slice(0,built.hits.length),hits,rows,built.scene.marks);
   assert.deepEqual(built.scene.hitTargets,hits);
   for(const hit of [hits[0],hits[Math.floor(hits.length/2)],hits.at(-1)]){
    const {x,y}=hit.geometry;
    assert.deepEqual(index.hitTest(x,y,0),{...hit,distance:0});
   }
   const missing=rows.find(p=>p.y===null),c=64+missing.x/64;
   assert.equal(index.hitTest(horizontal?192:c,horizontal?c:448,0),undefined);
   return hits;
  }
  const ring=new RingBuffer(n,{snapshotStorage:'segmented'}),registry=createRegistry(),cache=new WeakMap();
  ring.appendMany(all.slice(0,n));
  let rows=all.slice(0,n),built=buildCachedScene(spec(ring.snapshot()),registry),index=createCachedHitIndex(built,cache);
  verifyFrame(built,index,rows);
  for(const end of [n+31,n+1061]){
   const old=built,oldIndex=index,oldRows=rows,start=oldRows.at(-1).x+1;
   ring.appendMany(all.slice(start,end));rows=all.slice(end-n,end);
   built=buildCachedScene(spec(ring.snapshot()),registry,old);carryStreamGrids(old,built,cache);
   index=createCachedHitIndex(built,cache);
   verifyFrame(built,index,rows);const oldHits=verifyFrame(old,oldIndex,oldRows);
   const expired=oldHits[0],{x,y}=expired.geometry;
   assert.deepEqual(oldIndex.hitTest(x,y,0),{...expired,distance:0});
   assert.equal(index.hitTest(x,y,0),undefined);
  }
 }
});
