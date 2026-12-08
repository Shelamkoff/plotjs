import test from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,buildScene,createChartEngine,createHitIndex,appendSeriesData} from '../dist/index.js';
import {columnarSummary,visitSegmentedRows,countNonNull} from '../dist/data.js';
import {columnarBubbleSizes,columnarBubbleVisibility} from '../dist/bubble-size.js';
import {snapshotOverlap} from '../dist/ring-buffer.js';
import {visitSegmentedVisible} from '../dist/ring-segments.js';

const row=i=>({x:i%113===0?-0:i,y:i%19===0?null:i%71===0?-0:i%101-50,...(i%13===0?{}:{size:i%41===0?-0:i%31})});
const columns=rows=>new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN),size:Float64Array.from(rows,p=>p.size??NaN)});
const segmented=capacity=>new RingBuffer(capacity,{snapshotStorage:'segmented'});
function equal(a,b){
 assert.equal(a.length,b.length);
 for(let i=0;i<a.length;i++){
  assert.ok(Object.is(a.xAt(i),b.xAt(i)),'x '+i);
  assert.ok(Object.is(a.yAt(i),b.yAt(i)),'y '+i);
  assert.ok(Object.is(a.sizeAt(i),b.sizeAt(i)),'size '+i);
 }
 assert.deepEqual(columnarSummary(a),columnarSummary(b));
}
test('segmented snapshots preserve exact FIFO rows, summaries, independence and provenance across boundaries',()=>{
 for(const capacity of [1,17,1023,1024,1025,2049,4099,65537]){
  const a=segmented(capacity),b=new RingBuffer(capacity),saved=[];
  let offset=0;
  for(const n of [0,1,Math.floor(capacity/2),capacity+7,1,31,1024,capacity+1,0,3]){
   const batch=Array.from({length:n},(_,i)=>row(offset+i));offset+=n;
   const oldA=a.snapshot(),oldB=b.snapshot();
   const input=n%2?columns(batch):batch;
   a.appendMany(input);b.appendMany(input);
   const p=a.snapshot(),q=b.snapshot();
   assert.ok(p instanceof ColumnarData&&Object.isFrozen(p));
   assert.equal(a.snapshot(),p);
   equal(p,q);
   assert.deepEqual(snapshotOverlap(oldA,p),snapshotOverlap(oldB,q));
   if(saved.length<3||n===1024)saved.push([p,q]);
   for(const i of [-1,1.5,NaN,Infinity,'0',p.length,2**32])for(const method of ['at','xAt','yAt','sizeAt'])assert.equal(p[method](i),undefined);
   assert.deepEqual(p.at(0),q.at(0));
  }
  a.clear();b.clear();equal(a.snapshot(),b.snapshot());
  a.append({x:Number.MIN_VALUE,y:-0,size:Number.MAX_VALUE});b.append({x:Number.MIN_VALUE,y:-0,size:Number.MAX_VALUE});
  equal(a.snapshot(),b.snapshot());
  for(const [p,q] of saved)equal(p,q);
 }
 assert.throws(()=>new RingBuffer(4,{snapshotStorage:'unknown'}),/snapshotStorage/);
});
test('segmented publication copies only invalidated blocks and never rereads rows',()=>{
 const n=4099,b=segmented(n);
 b.appendMany(columns(Array.from({length:n},(_,i)=>row(i))));
 const prior=b.snapshot(),oracle=[...prior];
 function trace(action){
  const original=globalThis.Float64Array,finite=Number.isFinite;
  const allocations=[];let validations=0,value;
  try{
   globalThis.Float64Array=new Proxy(original,{construct(target,args){const a=Reflect.construct(target,args,target);allocations.push(a.length);return a;}});
   Number.isFinite=function(v){validations++;return finite(v);};
   value=action();
  }finally{globalThis.Float64Array=original;Number.isFinite=finite;}
  assert.equal(validations,0);
  return {value,allocations};
 }
 b.append(row(n));
 const first=trace(()=>b.snapshot());
 assert.deepEqual(first.allocations,[1024,1024,1024]);
 assert.deepEqual([...first.value],oracle.slice(1).concat(row(n)));
 assert.deepEqual(trace(()=>b.snapshot()).allocations,[]);
 b.appendMany(Array.from({length:1024},(_,i)=>row(n+1+i)));
 const second=trace(()=>b.snapshot());
 assert.deepEqual(second.allocations,[1024,1024,1024,1024,1024,1024]);
 assert.deepEqual([...prior],oracle);
 // Reaching the final short physical block and wrapping must invalidate
 // the old last block and the first block, not all intermediate blocks.
 const extra=Array.from({length:n-1025},(_,i)=>row(n+1025+i));
 b.appendMany(extra);b.snapshot();
 b.append(row(2*n));const wrapped=trace(()=>b.snapshot());
 assert.deepEqual(wrapped.allocations,[1024,1024,1024]);
 assert.deepEqual([...prior],oracle);
});
test('segmented sources transfer directly to contiguous and segmented rings without materializing rows',()=>{
 const source=segmented(2051);
 source.appendMany(columns(Array.from({length:3100},(_,i)=>row(i))));
 source.appendMany(columns(Array.from({length:1100},(_,i)=>row(3100+i))));
 const snap=source.snapshot(),expected=[...snap];
 for(const targetMode of ['contiguous','segmented'])for(const capacity of [1,17,1025,2051,4099]){
  const target=new RingBuffer(capacity,{snapshotStorage:targetMode});
  target.appendMany(Array.from({length:capacity-1},(_,i)=>row(-capacity+i)));
  const before=target.snapshot(),saved=[...before],original=ColumnarData.prototype.at;
  try{ColumnarData.prototype.at=()=>{throw Error('Unexpected row materialization');};target.appendMany(snap);}
  finally{ColumnarData.prototype.at=original;}
  assert.deepEqual([...target.snapshot()],[...saved,...expected].slice(-capacity));
  assert.deepEqual([...before],saved);
 }
 source.clear();assert.deepEqual([...snap],expected);
});
test('segmented chart scenes, streaming geometry and exact hits match contiguous and row references',()=>{
 const n=2051,a=segmented(n),b=new RingBuffer(n);
 // Increasing X in insertion order, including gaps and varying sizes.
 const make=i=>({x:i,y:i%29===0?null:i%23,size:i%11});
 const batch=Array.from({length:n},(_,i)=>make(i));
 a.appendMany(batch);b.appendMany(batch);
 const cfg=(data,kind,orientation)=>({width:600,height:400,orientation,hitTesting:true,xAxis:{domain:[0,5000]},yAxis:{domain:[0,30]},series:[{id:'a',kind,data,...(kind==='bubble'?{sizeDomainMax:10}: {})}]});
 const charts=[];
 for(const kind of ['line','step-line','area','scatter','bubble','bar'])for(const orientation of ['vertical','horizontal']){
  let sa,sb;
  const ca=createChartEngine(cfg(a.snapshot(),kind,orientation),{render(scene){sa=scene;},destroy(){sa=undefined;}});
  const cb=createChartEngine(cfg(b.snapshot(),kind,orientation),{render(scene){sb=scene;},destroy(){sb=undefined;}});
  charts.push({ca,cb,kind,orientation,scenes:()=>[sa,sb]});
 }
 try{
  for(const nBatch of [1,31,1024,1,79]){
   const next=Array.from({length:nBatch},(_,i)=>make(a.snapshot().xAt(n-1)+1+i));
   a.appendMany(columns(next));b.appendMany(next);
   const x=a.snapshot(),y=b.snapshot();equal(x,y);
   for(const {ca,cb,kind,orientation,scenes} of charts){
    ca.update(cfg(x,kind,orientation));cb.update(cfg(y,kind,orientation));
    const [sa,sb]=scenes();assert.deepEqual(sa.marks,sb.marks);assert.deepEqual(sa.navigation,sb.navigation);
    assert.deepEqual(sa.marks,buildScene(cfg([...y],kind,orientation)).marks);
    assert.equal(ca.getHitTargetCount(),cb.getHitTargetCount());
    for(const i of [0,Math.floor(ca.getHitTargetCount()/2),ca.getHitTargetCount()-1])assert.deepEqual(ca.getHitTargetAt(i),cb.getHitTargetAt(i));
    const p=ca.getFrame().plot;
    for(const q of [[p.x,p.y,0],[p.x+p.width*.4,p.y+p.height*.6,5],[p.x+p.width/2,p.y+p.height/2,Number.MAX_VALUE]])assert.deepEqual(ca.hitTest(...q),cb.hitTest(...q));
   }
  }
  const spec=cfg(a.snapshot(),'line','vertical'),result=appendSeriesData(spec,'a',[{x:5000,y:1}],{maxPoints:5});
  assert.deepEqual([...result.series[0].data],[...b.snapshot(),{x:5000,y:1}].slice(-5));
 }finally{for(const {ca,cb} of charts){ca.destroy();cb.destroy();}}
});
test('segmented invalid batches retain the previous snapshot and cached blocks',()=>{
 const b=segmented(2049);b.appendMany(columns(Array.from({length:2049},(_,i)=>row(i))));
 const before=b.snapshot(),saved=[...before];
 for(const input of [[{x:NaN,y:0},row(7)],[row(8),{get x(){b.clear();return 1;},y:1}]]){
  assert.throws(()=>b.appendMany(input));
  assert.equal(b.snapshot(),before);assert.deepEqual([...before],saved);
 }
 b.append(row(2050));assert.deepEqual([...b.snapshot()],saved.slice(1).concat(row(2050)));
});

test('block visitor preserves half-open intervals, wrap order, missing values and early termination',()=>{
 const n=2051,b=segmented(n);
 b.appendMany(columns(Array.from({length:n},(_,i)=>row(i))));
 b.appendMany(columns(Array.from({length:1009},(_,i)=>row(n+i))));
 const data=b.snapshot(),oracle=[...data];
 for(const [start,end] of [[0,0],[0,n],[0,31],[0,16],[15,1040],[1038,1045],[1040,n],[n-5,n],[n,n]]){
  const expected=oracle.slice(start,end).map((r,i)=>[i+start,r]).filter(([,r])=>r.y!==null).map(([i,r])=>[i,r.x,r.y,r.size??NaN]);
  const actual=[];
  assert.equal(visitSegmentedRows(data,start,end,(...args)=>{actual.push(args);}),true);
  assert.deepEqual(actual,expected);
  const stopped=[];
  visitSegmentedRows(data,start,end,(...args)=>{stopped.push(args);return stopped.length<3;});
  assert.deepEqual(stopped,expected.slice(0,3));
 }
 for(const [start,end] of [[-1,2],[0,n+1],[2,1],[0.5,2],[0,NaN]])assert.throws(()=>visitSegmentedRows(data,start,end,()=>{}),RangeError);
 assert.equal(visitSegmentedRows(columns(oracle),0,n,()=>{throw Error('contiguous visitor invoked');}),false);
 const fake=Object.create(ColumnarData.prototype);
 assert.equal(visitSegmentedRows(fake,0,0,()=>{}),false);
});
test('native block projection and fragmented counting avoid per-row scalar dispatch and preserve hit indices',()=>{
 const n=4099,b=segmented(n);
 const rows=Array.from({length:n},(_,i)=>({x:i,y:i%2===0?null:i%101,size:i%13}));
 b.appendMany(columns(rows));
 b.appendMany(columns(Array.from({length:1030},(_,i)=>({x:n+i,y:i%2?null:i%101,size:i%13}))));
 const data=b.snapshot(),oracle=[...data];
 assert.equal(columnarSummary(data).runs,undefined);
 const count=oracle.filter(r=>r.y!==null).length;
 const original={};
 const cfg=(kind,input)=>({width:600,height:400,xAxis:{domain:[0,10000]},yAxis:{domain:[0,100]},hitTesting:false,series:[{id:'a',kind,data:input,...(kind==='bubble'?{sizeDomainMax:12}:{})}]});
 try{
  for(const name of ['xAt','yAt','sizeAt','at']){
   original[name]=ColumnarData.prototype[name];
   ColumnarData.prototype[name]=()=>{throw Error('Unexpected scalar dispatch '+name);};
  }
  assert.equal(countNonNull(data),count);
  for(const kind of ['scatter','bar','bubble']){
   const actual=buildScene(cfg(kind,data)),expected=buildScene(cfg(kind,oracle));
   assert.deepEqual(actual.marks,expected.marks);
  }
 }finally{for(const name of Object.keys(original))ColumnarData.prototype[name]=original[name];}
 for(const kind of ['scatter','bar','bubble']){
  const actual=buildScene({...cfg(kind,data),hitTesting:true}),expected=buildScene({...cfg(kind,oracle),hitTesting:true});
  assert.deepEqual(actual,expected);
 }
});
test('long contiguous runs use the block visitor while sampling and small runs keep their original semantics',()=>{
 const n=2051,b=segmented(n);
 b.appendMany(columns(Array.from({length:n},(_,i)=>({x:i,y:i%101,size:1}))));
 b.appendMany(columns(Array.from({length:1000},(_,i)=>({x:n+i,y:i%101,size:1}))));
 const data=b.snapshot(),oracle=[...data];
 for(const kind of ['line','area'])for(const orientation of ['vertical','horizontal']){
  const cfg=input=>({width:600,height:400,xAxis:{domain:[0,4000]},yAxis:{domain:[0,100]},orientation,hitTesting:false,series:[{id:'a',kind,data:input}]});
  const oldX=ColumnarData.prototype.xAt,oldY=ColumnarData.prototype.yAt;
  let actual;
  try{
   ColumnarData.prototype.xAt=ColumnarData.prototype.yAt=()=>{throw Error('Unexpected per-row contour access');};
   actual=buildScene(cfg(data));
  }finally{ColumnarData.prototype.xAt=oldX;ColumnarData.prototype.yAt=oldY;}
  assert.deepEqual(actual,buildScene(cfg(oracle)));
  const sampled=input=>({...cfg(input),series:[{...cfg(input).series[0],sampling:{algorithm:'lttb',maxPointsPerSegment:100}}]});
  assert.deepEqual(buildScene(sampled(data)),buildScene(sampled(oracle)));
 }
});
test('segmented Bubble scans preserve invalid-prefix summaries and underflow visibility boundaries',()=>{
 const rows=Array.from({length:2051},(_,i)=>({x:i,y:i%17===0?null:i%31,size:i%17===0?-1:i%3===0?Number.MIN_VALUE:i%3===1?0:Number.MAX_VALUE}));
 for(const invalid of [false,true]){
  const values=rows.map((r,i)=>invalid&&i===1025?{...r,y:1,size:-1}:r);
  const b=segmented(values.length);b.appendMany(columns(values));
  const source=b.snapshot(),fresh=columns(values);
  assert.deepEqual(columnarBubbleSizes(source),columnarBubbleSizes(fresh));
  if(invalid){assert.throws(()=>columnarBubbleVisibility(source,Math.sqrt(Number.MAX_VALUE),1e-100),/nonnegative/);continue;}
  for(const radius of [Number.MIN_VALUE,1e-100,1,1e100])
   assert.deepEqual(columnarBubbleVisibility(source,Math.sqrt(Number.MAX_VALUE),radius),columnarBubbleVisibility(fresh,Math.sqrt(Number.MAX_VALUE),radius));
 }
});

test('segmented traversal fails rather than looping on an impossible block extent',()=>{
 const block={x:Float64Array.of(1),y:Float64Array.of(2),size:Float64Array.of(3)};
 const invalid={capacity:1024,start:1,length:1024,shift:10,mask:1023,blocks:[block]};
 assert.throws(()=>visitSegmentedVisible(invalid,0,1,()=>{throw Error('unexpected row');}),/Invalid segmented row extent/);
 const negative={...invalid,start:2};
 assert.throws(()=>visitSegmentedVisible(negative,0,1,()=>{}),/Invalid segmented row extent/);
});
