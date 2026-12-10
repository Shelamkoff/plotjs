import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,createRegistry,createChartEngine,createHitIndex} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {createCachedHitIndex,advanceHitGridCache} from '../dist/hit.js';

const config=(series,extra={})=>({width:256,height:256,
 insets:{left:0,right:0,top:0,bottom:0},
 xAxis:{domain:[-128,384],viewport:[0,256]},yAxis:{domain:[-128,384],viewport:[0,256]},
 hitTesting:true,series,...extra});
const columns=rows=>new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y)});
const far={x:192,y:64},lineNear={x:64,y:191},diskNear={x:69,y:192};
const nearFor=kind=>kind==='line'?lineNear:diskNear;
function group(i,n=128){
 const kind=i%2?'line':'scatter';
 const rows=Array.from({length:n-1},()=>({...far})).concat({...nearFor(kind)});
 return {id:'g'+i,kind,data:columns(rows),style:{radius:4,stroke:'red',fill:'blue'}};
}
const groups=Array.from({length:17},(_,i)=>group(i));
function small(id,rows,radius=2){return {id,kind:'scatter',data:rows,style:{radius,fill:'green'}};}
const head=small('head',[{x:32,y:224}]),middle=small('middle',[{x:96,y:160}]);
const tail=small('tail',[{x:128,y:128},{x:64,y:186}]);
// The 127-target range is eligible for native geometry reuse, but not
// for a reusable spatial partition. Its last point is separately visible.
const almost={id:'almost',kind:'scatter',style:{radius:4,fill:'orange'},
 data:columns(Array.from({length:126},()=>({...far})).concat({x:160,y:96}))};
const order=n=>[head,...groups.slice(0,Math.floor(n/2)),middle,almost,...groups.slice(Math.floor(n/2),n),tail];
function hit(seriesId,pointIndex,point,geometry,distance=0){
 return {source:{kind:'cartesian',seriesId,pointIndex,point},geometry,distance};
}
const circle=(x,y,radius)=>({kind:'circle',x,y,radius});
function winner(series,n=128){
 const p=nearFor(series.kind);
 return hit(series.id,n-1,p,series.kind==='line'?{kind:'point',x:64,y:65}:circle(69,64,4),1);
}
function exact(index,last){
 assert.deepEqual(index.hitTest(32,32,0),hit('head',0,{x:32,y:224},circle(32,32,2)));
 assert.deepEqual(index.hitTest(96,96,0),hit('middle',0,{x:96,y:160},circle(96,96,2)));
 assert.deepEqual(index.hitTest(128,128,0),hit('tail',0,{x:128,y:128},circle(128,128,2)));
 assert.deepEqual(index.hitTest(160,160,0),hit('almost',126,{x:160,y:96},circle(160,160,4)));
 assert.equal(index.hitTest(64,64,0),undefined);
 assert.equal(index.hitTest(64,64,1-2**-53),undefined);
 for(const tolerance of [1,4,Number.MAX_VALUE])assert.deepEqual(index.hitTest(64,64,tolerance),last);
 assert.equal(index.hitTest(-1,64,Number.MAX_VALUE),undefined);
}

test('reusable hit partitions respect exact 128-target and sixteen-range budgets without dropping noncacheable spans',()=>{
 const registry=createRegistry();
 for(const n of [1,15,16,17]){
  const members=order(n),built=buildCachedScene(config(members),registry),cache=new WeakMap();
  const index=createCachedHitIndex(built,cache);
  assert.deepEqual(built.scene.plot,{x:0,y:0,width:256,height:256});
  exact(index,winner(groups[n-1]));
  exact(createHitIndex(built.scene),winner(groups[n-1]));
  for(const [id,entry] of built.geometry){
   assert.equal(entry.hitEnd-entry.hitStart,id==='almost'?127:128);
   assert.equal(cache.has(entry.key),id!=='almost'&&n<=16,JSON.stringify({n,id}));
  }
 }
 const first=buildCachedScene(config(order(16)),registry),cache=new WeakMap();
 const previous=createCachedHitIndex(first,cache),saved=new Map([...first.geometry].map(([id,e])=>[id,cache.get(e.key)]));
 // The same sixteen native ranges change draw order, not geometry.
 const reordered=[head,...groups.slice(0,16).reverse().slice(0,8),middle,almost,
  ...groups.slice(0,16).reverse().slice(8),tail];
 const next=buildCachedScene(config(reordered),registry,first),carried=advanceHitGridCache(first,next,cache);
 const current=createCachedHitIndex(next,carried);
 for(const [id,e] of next.geometry){
  assert.equal(e.key,first.geometry.get(id).key);
  assert.equal(carried.get(e.key),saved.get(id));
 }
 exact(current,winner(groups[0]));exact(previous,winner(groups[15]));
 // Removing a reusable range must not carry its old key even when
 // the old scene remains alive and queryable.
 const hidden=buildCachedScene(config(reordered,{hiddenIds:['g0']}),registry,next);
 const hiddenCache=advanceHitGridCache(next,hidden,carried);
 assert.equal(hiddenCache.has(next.geometry.get('g0').key),false);
 exact(createCachedHitIndex(hidden,hiddenCache),winner(groups[1]));
 exact(current,winner(groups[0]));
});

test('public hit testing crosses partition admission boundaries atomically across FIFO growth, eviction and hiding',()=>{
 for(const snapshotStorage of ['contiguous','segmented']){
  const ring=new RingBuffer(128,{snapshotStorage});
  const firstRows=Array.from({length:126},()=>({...far})).concat({...diskNear});
  ring.appendMany(firstRows);
  const ringSeries=()=>({id:'ring',kind:'scatter',data:ring.snapshot(),style:{radius:4,fill:'purple'}});
  const spec=(extra={},front=false)=>config(front?[head,ringSeries(),...groups.slice(0,8),middle,almost,...groups.slice(8,16),tail]:
   [...order(16).slice(0,-1),ringSeries(),tail],extra);
  const first=spec(),failure=new Error('renderer rejected hit boundary update');
  let fail=false,updates=0,renders=0;
  const chart=createChartEngine(first,{render(){renders++;if(fail)throw failure;},destroy(){}});
  chart.on('update',()=>updates++);
  const oldExpected=hit('ring',126,diskNear,circle(69,64,4),1);
  const center={x:64,y:192},centerHit=hit('ring',127,center,circle(64,64,4));
  const q=(t=8)=>chart.hitTest(64,64,t);
  const historic=createHitIndex(chart.getScene()),oldFrame=chart.getFrame();
  try{
   exact(chart,oldExpected);
   ring.append(center);const candidate=spec();
   fail=true;
   assert.throws(()=>chart.update(candidate),error=>error===failure);
   assert.equal(chart.getFrame(),oldFrame);assert.equal(updates,0);assert.equal(renders,2);
   exact(chart,oldExpected);
   fail=false;chart.update(candidate);
   assert.deepEqual(q(0),centerHit);assert.deepEqual(q(Number.MAX_VALUE),centerHit);
   assert.equal(chart.getHitTargetCount(),16*128+128+127+4);
   exact(historic,oldExpected);
   // A later series at a positive distance cannot displace the zero
   // distance winner when the ring becomes the first partition.
   chart.update(spec({},true));assert.deepEqual(q(),centerHit);
   ring.append({...center});chart.update(spec({},true));
   assert.deepEqual(q(),centerHit);
   assert.deepEqual(chart.getHitTargetAt(1+127).source,centerHit.source);
   chart.update(spec({hiddenIds:['ring']}));
   exact(chart,winner(groups[15]));
   chart.update(spec());assert.deepEqual(q(),centerHit);
   chart.update(spec({hitTesting:false}));
   assert.throws(()=>q(),/disabled/);
   chart.update(spec());assert.deepEqual(q(),centerHit);
   // A new epoch with 127 rows must discard the previous winning
   // center and resume the original positive-distance tie.
   ring.clear();ring.appendMany(firstRows);
   chart.update(spec());exact(chart,oldExpected);
   exact(historic,oldExpected);
   assert.equal(updates,8);assert.equal(renders,10);
  }finally{chart.destroy();}
 }
});
