import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildScene,createHitIndex,createChartEngine,ColumnarData,RingBuffer} from '../dist/index.js';

// Square 128-pixel plot. Both windows have width 128 data units;
// consequently logical X and Y projections are exact integer translations.
const rows=[];
function run(xs,ys){
 const start=rows.length;
 xs.forEach((x,i)=>rows.push({x,y:ys[i],size:start+i}));
 rows.push({x:0,y:null});return Array.from({length:xs.length},(_,i)=>start+i);
}
const omitted=run([0,20,60],[1,2,3]);
const crossing=run([0,40,216,256],[8,9,10,11]);
const main=run([0,10,60,61,61,64,80,96,112,128,144,160,176,192,195,195,196,240,256],
 [16,17,18,19,20,21,30,22,28,23,26,24,29,25,31,32,33,34,35]);
const singletons=[run([59],[48]),run([60],[56]),run([61],[64]),run([195],[72]),run([196],[80]),run([197],[88])];
const right=run([196,240,256],[104,105,106]);
const allRuns=[omitted,crossing,main,...singletons,right];
function spec(data,kind,orientation,sampling,window=[64,192]){
 return {width:192,height:192,insets:{top:32,right:32,bottom:32,left:32},orientation,
  xAxis:{domain:[0,256],viewport:window},yAxis:{domain:[0,128]},hitTesting:true,
  series:[{id:'a',kind,data,baseline:16,viewportCulling:true,style:{radius:3,lineWidth:4},...(sampling?{sampling}:{})}]};
}
function coords(point,orientation,window){const along=point.x-window[0]+32;return orientation==='horizontal'?[32+point.y,along]:[along,160-point.y];}
// Enumerate original edges; a multi-point run contributes precisely the
// endpoints of the edges intersecting its closed 3-pixel guard band.
// A singleton uses its own 4-pixel guard instead. No scale, trimSegment,
// sampleIndices, buildScene or production hit collector is the oracle.
function retained(run,window){
 if(run.length===1)return rows[run[0]].x>=window[0]-4&&rows[run[0]].x<=window[1]+4?run:[];
 if(run.some((id,i)=>i>0&&rows[id].x<rows[run[i-1]].x))return run;
 const ids=new Set();
 for(let i=1;i<run.length;i++)if(rows[run[i-1]].x<=window[1]+3&&rows[run[i]].x>=window[0]-3){ids.add(run[i-1]);ids.add(run[i]);}
 return [...ids];
}
function sampled(ids,options){
 if(!options||ids.length<=options.maxPointsPerSegment)return ids;
 const budget=options.maxPointsPerSegment,mm=options.algorithm==='min-max',buckets=mm?Math.floor((budget-2)/2):budget-2;
 const boundary=b=>1+Number(BigInt(b)*BigInt(ids.length-2)/BigInt(buckets));
 const result=[ids[0]];
 for(let b=0;b<buckets;b++){
  const from=boundary(b),to=boundary(b+1),candidates=ids.slice(from,to);
  if(mm){
   const sorted=candidates.slice().sort((i,j)=>rows[i].y-rows[j].y||i-j);
   const lo=sorted[0],hi=candidates.find(i=>rows[i].y===rows[sorted.at(-1)].y);
   result.push(...[...new Set([lo,hi])].sort((a,b)=>a-b));
  }else{
   const a=rows[result.at(-1)],next=ids.slice(to,b===buckets-1?ids.length:boundary(b+2));
   const dx=next.reduce((sum,id)=>sum+BigInt(rows[id].x-a.x),0n),dy=next.reduce((sum,id)=>sum+BigInt(rows[id].y-a.y),0n);
   const score=id=>{const p=rows[id],s=BigInt(p.x-a.x)*dy-BigInt(p.y-a.y)*dx;return s<0n?-s:s;};
   result.push(candidates.reduce((best,id)=>score(id)>score(best)?id:best));
  }
 }
 return result.concat(ids.at(-1));
}
function reference(runs,kind,orientation,sampling,window){
 const marks=[],hits=[];
 for(const run of runs){
  const trimmed=retained(run,window),ids=sampled(trimmed,sampling);
  if(!ids.length)continue;
  const points=ids.map(i=>coords(rows[i],orientation,window)),single=trimmed.length===1;
  if(kind==='area'&&!single){
   const base=p=>orientation==='horizontal'?[48,p[1]]:[p[0],144];
   marks.push(['polygon',Float64Array.from([base(points[0]),...points,base(points.at(-1))].flat())]);
  }
  marks.push([single?'dots':'polyline',Float64Array.from(points.flat())]);
  ids.forEach((pointIndex,j)=>{const [x,y]=points[j];hits.push({source:{kind:'cartesian',seriesId:'a',pointIndex,point:rows[pointIndex]},geometry:single?{kind:'circle',x,y,radius:3}:{kind:'point',x,y}});});
 }
 return {marks,hits};
}
function verify(scene,index,expected,orientation,window){
 assert.deepEqual(scene.plot,{x:32,y:32,width:128,height:128});
 assert.deepEqual(scene.navigation.x,{kind:'linear',fullDomain:[0,256],domain:window,range:[32,160]});
 assert.deepEqual(scene.navigation.yAxes[0].fullDomain,[0,128]);
 assert.deepEqual(scene.marks.map(m=>[m.type,m.coordinates]),expected.marks);
 assert.deepEqual(scene.hitTargets,expected.hits);
 let misses=0;
 for(const run of allRuns)for(const id of run){
  const [x,y]=coords(rows[id],orientation,window);
  if(x<32||x>160||y<32||y>160){assert.equal(index.hitTest(x,y,0),undefined);continue;}
  // Exact zero-tolerance inclusion on this small integer lattice;
  // queries are inside the plot, so a containing shape cannot be clipped.
  const winner=expected.hits.findLast(({geometry:g})=>(g.x-x)**2+(g.y-y)**2<=(g.radius??0)**2);
  assert.deepEqual(index.hitTest(x,y,0),winner?{...winner,distance:0}:undefined);
  if(!winner)misses++;
 }
 return misses;
}
function columns(){return new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN),size:Float64Array.from(rows,p=>p.size??NaN)});}
function snapshot(storage){const ring=new RingBuffer(rows.length,{snapshotStorage:storage});ring.appendMany(rows.slice(-7));ring.appendMany(rows);const data=ring.snapshot();assert.deepEqual([...data],rows);return data;}

test('closed culling guards, exact sampled indices and complete Area contours agree with an independent edge and integer oracle',()=>{
 let checked=0,misses=0;
 assert.deepEqual(retained(main,[64,192]),main.slice(2,17));
 assert.deepEqual(retained(crossing,[64,192]),crossing.slice(1,3));
 const variants=[undefined,...['min-max','lttb'].flatMap(algorithm=>[4,5,7,128].map(maxPointsPerSegment=>({algorithm,maxPointsPerSegment})))];
 for(const data of [rows,columns(),snapshot('contiguous'),snapshot('segmented')])for(const kind of ['line','area'])for(const orientation of ['vertical','horizontal'])for(const sampling of variants){
  const config=spec(data,kind,orientation,sampling),window=config.xAxis.viewport,scene=buildScene(config),expected=reference(allRuns,kind,orientation,sampling,window);
  misses+=verify(scene,createHitIndex(scene),expected,orientation,window);checked++;
  const without=buildScene({...config,hitTesting:false});assert.deepEqual(without.marks.map(m=>[m.type,m.coordinates]),expected.marks);assert.equal(without.hitTargets,undefined);
 }
 assert.equal(checked,144);assert.ok(misses>0,'must actually query discarded visible vertices');
});
test('controlled viewport updates preserve sampled source provenance and detached prior geometry on both FIFO storage modes',()=>{
 for(const storage of ['contiguous','segmented'])for(const orientation of ['vertical','horizontal']){
  const data=snapshot(storage),sampling={algorithm:'min-max',maxPointsPerSegment:5};
  const first=spec(data,'area',orientation,sampling),oldWindow=first.xAxis.viewport,newWindow=[96,224];
  const chart=createChartEngine(first,{render(){},destroy(){}});
  try{
   const scene=chart.getScene(),oldIndex=createHitIndex(scene),before=reference(allRuns,'area',orientation,sampling,oldWindow);
   verify(scene,chart,before,orientation,oldWindow);
   chart.update(spec(data,'area',orientation,sampling,newWindow));
   const after=reference(allRuns,'area',orientation,sampling,newWindow);
   verify(chart.getScene(),chart,after,orientation,newWindow);verify(scene,oldIndex,before,orientation,oldWindow);
  }finally{chart.destroy();}
 }
});
