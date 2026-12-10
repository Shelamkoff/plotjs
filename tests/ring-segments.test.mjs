import test from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,buildScene,createChartEngine,createHitIndex,appendSeriesData} from '../dist/index.js';
import {columnarSummary,visitSegmentedRows,visitSegmentedXRows,visitSegmentedRowIndices,countNonNull,countColumnarVisibleRange} from '../dist/data.js';
import {columnarBubbleSizes,columnarBubbleVisibility} from '../dist/bubble-size.js';
import {snapshotOverlap} from '../dist/ring-buffer.js';
import {visitSegmentedVisible,visitSegmentedX} from '../dist/ring-segments.js';
import {composedSummary} from '../dist/composed-summary.js';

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
  let offset=0,model=[];
  for(const n of [0,1,Math.floor(capacity/2),capacity+7,1,31,1024,capacity+1,0,3]){
   const oldEnd=offset,oldLength=model.length;
   const batch=Array.from({length:n},(_,i)=>row(offset+i));offset+=n;
   model=model.concat(batch).slice(-capacity);
   const oldA=a.snapshot(),oldB=b.snapshot();
   const input=n%2?columns(batch):batch;
   a.appendMany(input);b.appendMany(input);
   const p=a.snapshot(),q=b.snapshot();
   assert.ok(p instanceof ColumnarData&&Object.isFrozen(p));
   assert.equal(a.snapshot(),p);
   equal(p,q);
   // Independent insertion-order model, not another implementation of
   // RingBuffer or values read back from either snapshot.
   assert.deepEqual([...p],model);
   assert.deepEqual([...q],model);
   assert.equal(a.length,model.length);assert.equal(b.length,model.length);
   const start=offset-model.length,retained=oldEnd-start;
   const overlap=n>0&&retained>0?{offset:oldLength-retained,count:retained}:undefined;
   assert.deepEqual(snapshotOverlap(oldA,p),overlap);
   assert.deepEqual(snapshotOverlap(oldB,q),overlap);
   assert.equal(snapshotOverlap(p,oldA),undefined);
   assert.equal(snapshotOverlap(oldA,q),undefined);
   if(saved.length<3||n===1024)saved.push([p,q,model]);
   for(const i of [-1,1.5,NaN,Infinity,'0',p.length,2**32])for(const method of ['at','xAt','yAt','sizeAt'])assert.equal(p[method](i),undefined);
   assert.deepEqual(p.at(0),q.at(0));
  }
  const beforeClear=a.snapshot(),beforeClearB=b.snapshot();
  a.clear();b.clear();equal(a.snapshot(),b.snapshot());
  assert.deepEqual([...a.snapshot()],[]);assert.deepEqual([...b.snapshot()],[]);
  assert.equal(snapshotOverlap(beforeClear,a.snapshot()),undefined);
  assert.equal(snapshotOverlap(beforeClearB,b.snapshot()),undefined);
  const point={x:Number.MIN_VALUE,y:-0,size:Number.MAX_VALUE};
  a.append(point);b.append(point);
  equal(a.snapshot(),b.snapshot());
  assert.deepEqual([...a.snapshot()],[point]);assert.deepEqual([...b.snapshot()],[point]);
  assert.equal(snapshotOverlap(beforeClear,a.snapshot()),undefined);
  for(const [p,q,expected] of saved){equal(p,q);assert.deepEqual([...p],expected);assert.deepEqual([...q],expected);}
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
 const before=b.snapshot(),saved=Array.from({length:2049},(_,i)=>row(i));
 assert.deepEqual([...before],saved);
 for(const [input,error] of [
  [[{x:NaN,y:0},row(7)],RangeError],
  [[row(8),{get x(){b.clear();return 1;},y:1}],Error]
 ]){
  assert.throws(()=>b.appendMany(input),error);
  assert.equal(b.snapshot(),before);assert.deepEqual([...before],saved);
 }
 b.append(row(2050));assert.deepEqual([...b.snapshot()],saved.slice(1).concat(row(2050)));
});

test('block visitor preserves half-open intervals, wrap order, missing values and early termination',()=>{
 const n=2051,b=segmented(n);
 b.appendMany(columns(Array.from({length:n},(_,i)=>row(i))));
 b.appendMany(columns(Array.from({length:1009},(_,i)=>row(n+i))));
 const data=b.snapshot(),oracle=Array.from({length:n},(_,i)=>row(1009+i));
 assert.deepEqual([...data],oracle);
 for(const [start,end] of [[0,0],[0,n],[0,31],[0,16],[15,1040],[1038,1045],[1040,n],[n-5,n],[n,n]]){
  const expected=oracle.slice(start,end).map((r,i)=>[i+start,r]).filter(([,r])=>r.y!==null).map(([i,r])=>[i,r.x,r.y,r.size??NaN]);
  const actual=[];
  assert.equal(visitSegmentedRows(data,start,end,(...args)=>{actual.push(args);}),true);
  assert.deepEqual(actual,expected);
  const stopped=[];
  visitSegmentedRows(data,start,end,(...args)=>{stopped.push(args);return stopped.length<3;});
  assert.deepEqual(stopped,expected.slice(0,3));
  const indices=[],prefix=[];
  assert.equal(visitSegmentedRowIndices(data,start,end,i=>{indices.push(i);}),true);
  assert.deepEqual(indices,expected.map(t=>t[0]));
  assert.equal(countColumnarVisibleRange(data,start,end),expected.length);
  assert.equal(visitSegmentedRowIndices(data,start,end,i=>{prefix.push(i);return prefix.length<3;}),true);
  assert.deepEqual(prefix,expected.slice(0,3).map(t=>t[0]));
  const failure=Error('visitor rejected'),calls=[];
  if(expected.length){
   assert.throws(()=>visitSegmentedRows(data,start,end,i=>{calls.push(i);throw failure;}),e=>e===failure);
   assert.deepEqual(calls,[expected[0][0]]);
   assert.equal(countColumnarVisibleRange(data,start,end),expected.length);
  }
 }
 for(const [start,end] of [[-1,2],[0,n+1],[2,1],[0.5,2],[0,NaN]]){
  assert.throws(()=>visitSegmentedRows(data,start,end,()=>{}),{name:'RangeError',message:'Invalid segmented row interval'});
  assert.throws(()=>visitSegmentedRowIndices(data,start,end,()=>{}),{name:'RangeError',message:'Invalid segmented index interval'});
  assert.throws(()=>countColumnarVisibleRange(data,start,end),{name:'RangeError',message:'Invalid visible count interval'});
 }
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

test('complete segmented row reads use one private lookup and return independent records',()=>{
 const b=segmented(2051);
 b.appendMany(columns(Array.from({length:3100},(_,i)=>row(i))));
 const source=b.snapshot(),oracle=Array.from({length:2051},(_,i)=>row(1049+i));
 assert.deepEqual([...source],oracle);
 const original={};
 try{
  for(const name of ['xAt','yAt','sizeAt']){
   original[name]=ColumnarData.prototype[name];
   ColumnarData.prototype[name]=()=>{throw Error('Unexpected scalar dispatch');};
  }
  assert.deepEqual([...source],oracle);
  for(const i of [0,1,1023,1024,2050]){
   const p=source.at(i);assert.deepEqual(p,oracle[i]);p.x=99;assert.deepEqual(source.at(i),oracle[i]);
  }
  for(const i of [-1,0.5,NaN,Infinity,'0',2051,2**32])assert.equal(source.at(i),undefined);
 }finally{for(const name of Object.keys(original))ColumnarData.prototype[name]=original[name];}
});
test('all-X segmented traversal includes missing rows and validates intervals',()=>{
 const b=segmented(2051);
 b.appendMany(columns(Array.from({length:3100},(_,i)=>row(i))));
 const data=b.snapshot(),oracle=Array.from({length:2051},(_,i)=>row(1049+i));
 assert.deepEqual([...data],oracle);
 for(const [from,to] of [[0,0],[0,2051],[0,31],[1000,1040],[2045,2051],[2051,2051]]){
  const actual=[];
  assert.equal(visitSegmentedXRows(data,from,to,(...args)=>{actual.push(args);}),true);
  assert.deepEqual(actual,oracle.slice(from,to).map((r,i)=>[from+i,r.x]));
  const prefix=[];visitSegmentedXRows(data,from,to,(i,x)=>{prefix.push([i,x]);return prefix.length<3;});
  assert.deepEqual(prefix,actual.slice(0,3));
 }
 for(const [start,end] of [[-1,2],[0,2052],[2,1],[0.5,2],[0,NaN]])assert.throws(()=>visitSegmentedXRows(data,start,end,()=>{}),RangeError);
 assert.equal(visitSegmentedXRows(columns(oracle),0,1,()=>{throw Error('Unexpected visit');}),false);
 const bad={capacity:1024,start:1,length:1024,shift:10,mask:1023,blocks:[{x:Float64Array.of(1),y:Float64Array.of(2),size:Float64Array.of(3)}]};
 assert.throws(()=>visitSegmentedX(bad,0,1,()=>{}),/Invalid segmented X extent/);
});
test('long segmented step contours preserve all three modes, viewport and original hits',()=>{
 const n=4099,b=segmented(n);
 const make=i=>({x:i,y:i%997===0?null:i%2===0?-0:i%101});
 b.appendMany(columns(Array.from({length:n},(_,i)=>make(i))));
 b.appendMany(columns(Array.from({length:1025},(_,i)=>make(n+i))));
 const data=b.snapshot(),oracle=[...data];
 for(const step of ['before','after','middle'])for(const orientation of ['vertical','horizontal'])for(const viewportCulling of [false,true]){
  const cfg=input=>({width:800,height:400,orientation,hitTesting:true,xAxis:{domain:[0,6000],...(viewportCulling?{viewport:[1900,3800]}:{})},yAxis:{domain:[0,101]},series:[{id:'a',kind:'step-line',step,viewportCulling,data:input}]});
  assert.deepEqual(buildScene(cfg(data)),buildScene(cfg(oracle)));
  const oldX=ColumnarData.prototype.xAt,oldY=ColumnarData.prototype.yAt;
  let reads=0,scene;
  try{
   ColumnarData.prototype.xAt=function(i){reads++;return oldX.call(this,i);};
   ColumnarData.prototype.yAt=function(i){reads++;return oldY.call(this,i);};
   scene=buildScene({...cfg(data),hitTesting:false});
  }finally{ColumnarData.prototype.xAt=oldX;ColumnarData.prototype.yAt=oldY;}
  if(!viewportCulling)assert.ok(reads<=2*columnarSummary(data).runs.length,'Unexpected scalar step reads '+reads);
  assert.deepEqual(scene,buildScene({...cfg(oracle),hitTesting:false}));
 }
});
test('segmented composed uniqueness includes missing Y, signed zero, nonmonotone X and FIFO suffixes',()=>{
 const capacity=2051;
 for(const direction of ['ascending','descending','unordered','duplicate','zero-sign']){
  const rows=Array.from({length:capacity},(_,i)=>({x:direction==='descending'?-i:direction==='unordered'?(i*17)%capacity:i,y:i%2?null:i%31}));
  if(direction==='duplicate')rows[1025].x=rows[15].x;
  if(direction==='zero-sign'){rows[0].x=-0;rows[1025].x=0;}
  const b=segmented(capacity);b.appendMany(columns(rows));
  const data=b.snapshot(),fresh=columns(rows);
  assert.deepEqual(composedSummary(data),composedSummary(fresh));
  const old=ColumnarData.prototype.xAt;
  // Warm metadata, then test a new source and require only the initial
  // adjacent-order anchor read (unordered uniqueness still visits all X).
  const a=segmented(capacity);a.appendMany(columns(rows));const other=a.snapshot();
  let reads=0;
  try{ColumnarData.prototype.xAt=function(i){reads++;return old.call(this,i);};assert.deepEqual(composedSummary(other),composedSummary(fresh));}
  finally{ColumnarData.prototype.xAt=old;}
  assert.ok(reads<=1);
  const next=Array.from({length:100},(_,i)=>({x:capacity+i,y:i}));
  b.appendMany(columns(next));const changed=b.snapshot();
  assert.deepEqual(composedSummary(changed,data),composedSummary(columns(rows.concat(next).slice(-capacity))));
 }
});
test('segmented grouped and stacked geometry preserve exact endpoint and row provenance',()=>{
 const n=2051,make=(i,member,pattern)=>({x:pattern==='reversed'&&member===1?10000-i:pattern==='shifted'&&member===1?i+1:i,y:(i+member)%17===0?null:(i*17+member)%31-15});
 for(const pattern of ['aligned','reversed','shifted'])for(const barLayout of ['grouped','stacked']){
  const rings=[segmented(n),segmented(n)],rows=[[],[]];
  for(let j=0;j<2;j++){rows[j]=Array.from({length:n},(_,i)=>make(i,j,pattern));rings[j].appendMany(columns(rows[j]));}
  const cfg=(input,orientation='vertical')=>({width:800,height:400,barLayout,orientation,hitTesting:true,xAxis:{domain:[0,11000]},yAxis:{domain:[-50,50]},series:input.map((data,i)=>({id:String(i),kind:'bar',data,style:{barWidth:2}}))});
  let scene;
  const chart=createChartEngine(cfg(rings.map(r=>r.snapshot())),{render(s){scene=s;},destroy(){scene=undefined;}});
  try{
   for(let iteration=0;iteration<3;iteration++){
    const batch=Array.from({length:31},(_,i)=>n+iteration*31+i);
    for(let j=0;j<2;j++){const next=batch.map(i=>make(i,j,pattern));rings[j].appendMany(columns(next));rows[j]=rows[j].concat(next).slice(-n);}
    const snapshots=rings.map(r=>r.snapshot()),orientation=iteration%2?'horizontal':'vertical';
    chart.update(cfg(snapshots,orientation));const expected=buildScene(cfg(rows,orientation));
    assert.deepEqual(chart.getScene(),expected);
    assert.deepEqual(buildScene(cfg(snapshots,orientation)),expected);
    const index=createHitIndex(expected),p=scene.plot;
    for(const q of [[p.x,p.y,0],[p.x+p.width*.4,p.y+p.height*.6,5],[p.x+p.width/2,p.y+p.height/2,Number.MAX_VALUE]])assert.deepEqual(chart.hitTest(...q),index.hitTest(...q));
   }
  }finally{chart.destroy();}
 }
});
