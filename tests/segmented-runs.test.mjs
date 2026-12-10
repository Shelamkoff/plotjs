import test from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,sampleIndices,buildScene} from '../dist/index.js';
import {columnarSummary,visitRuns} from '../dist/data.js';
import {visitSegmentedRunRanges} from '../dist/ring-segments.js';

const makeRing=(capacity,rows)=>{const ring=new RingBuffer(capacity,{snapshotStorage:'segmented'});ring.appendMany(rows);return ring;};
function withoutScalarReads(fn){
 const x=ColumnarData.prototype.xAt,y=ColumnarData.prototype.yAt;
 try{
  ColumnarData.prototype.xAt=ColumnarData.prototype.yAt=()=>{throw Error('Unexpected scalar run traversal');};
  return fn();
 }finally{ColumnarData.prototype.xAt=x;ColumnarData.prototype.yAt=y;}
}
function collect(data,ascending){
 const ranges=[];let error;
 try{visitRuns(data,ascending,(...args)=>{ranges.push(args);});}catch(e){error=e;}
 return {ranges,error};
}
// Reference groups are derived from original row ordinals, not
// visitRuns, published run metadata or the segmented storage directory.
function referenceRuns(rows,ascending){
 const groups=[];
 for(const [i,p] of rows.entries()){
  if(p.y===null)continue;
  const last=groups.at(-1);
  if(last&&last.at(-1)===i-1)last.push(i);else groups.push([i]);
 }
 const ranges=[];
 for(const group of groups){
  if(ascending&&group.some((i,j)=>j>0&&rows[i].x<rows[group[j-1]].x))
   return {ranges,error:{name:'RangeError',message:'Area requires nondecreasing X order within a segment'}};
  ranges.push([group[0],group.at(-1)+1,ascending?true:undefined]);
 }
 return {ranges,error:undefined};
}
function compare(data,rows,ascending){
 const expected=referenceRuns(rows,ascending),actual=withoutScalarReads(()=>collect(data,ascending));
 assert.deepEqual(actual.ranges,expected.ranges);
 if(expected.error){
  assert.ok(actual.error instanceof RangeError);
  assert.deepEqual({name:actual.error.name,message:actual.error.message},expected.error);
 }else assert.equal(actual.error,undefined);
}
test('fragmented segmented run traversal preserves FIFO boundaries, gaps and Area validation',()=>{
 const n=2051,append=1011;
 for(const bad of [undefined,1024,2051])for(const trailingGap of [false,true]){
  const row=i=>({x:i===bad?-100:i%43===0?i-1:i,y:(i>=990&&i<1060||i>=2020&&i<2080)?1:(trailingGap&&i>=n+append-5||i%5<2)?null:i%2?-0:i});
  const all=Array.from({length:n+append},(_,i)=>row(i)),ring=makeRing(n,all.slice(0,n));
  const saved=ring.snapshot();ring.appendMany(all.slice(n));const current=ring.snapshot();
  for(const [data,rows] of [[saved,all.slice(0,n)],[current,all.slice(-n)]]){
   assert.equal(columnarSummary(data).runs,undefined);
   for(const ascending of [false,true])compare(data,rows,ascending);
  }
  // An observer failure must abort at the first emitted range, before a
  // later descending edge could change error precedence.
  const stop=Error('stop');let calls=0;
  assert.throws(()=>withoutScalarReads(()=>visitRuns(current,false,()=>{calls++;throw stop;})),e=>e===stop);
  assert.equal(calls,1);
 }
});
test('fragmented segmented sampling preserves the first null per gap without scalar range discovery',()=>{
 const n=4099,make=i=>({x:i,y:i%7<4?null:i%3===0?-0:i%13});
 const all=Array.from({length:n+1027},(_,i)=>make(i)),ring=makeRing(n,all.slice(0,n));
 const saved=ring.snapshot();ring.appendMany(all.slice(n));
 for(const [data,rows] of [[saved,all.slice(0,n)],[ring.snapshot(),all.slice(-n)]]){
  assert.equal(columnarSummary(data).runs,undefined);
  for(const algorithm of ['min-max','lttb'])for(const maxPointsPerSegment of [4,9,64]){
   const options={algorithm,maxPointsPerSegment};
   // The fixture has at most three consecutive nonmissing rows.
   // Both algorithms must retain all visible rows and the first null
   // of each logical gap, even if the gap crosses a physical block.
   const reference=referenceRuns(rows,false);
   assert.ok(reference.ranges.every(([a,b])=>b-a<=maxPointsPerSegment));
   const expected=Uint32Array.from(rows.flatMap((p,i)=>p.y!==null||i===0||rows[i-1].y!==null?[i]:[]));
   const actual=withoutScalarReads(()=>sampleIndices(data,options));
   assert.deepEqual(actual,expected);
   assert.equal(actual.byteLength,actual.buffer.byteLength);assert.equal(actual.byteOffset,0);
   actual[0]=0xffffffff;assert.deepEqual(withoutScalarReads(()=>sampleIndices(data,options)),expected);
  }
 }
});
test('fragmented mixed short and long segments preserve row/column sampling and scene parity',()=>{
 const n=4099,row=i=>({x:i,y:i%1009<240?Math.sin(i*.1):i%5===0?null:i%13});
 const all=Array.from({length:n+1027},(_,i)=>row(i)),ring=makeRing(n,all.slice(0,n));
 ring.appendMany(all.slice(n));const data=ring.snapshot(),rows=all.slice(-n);
 assert.equal(columnarSummary(data).runs,undefined);
 for(const algorithm of ['min-max','lttb'])for(const maxPointsPerSegment of [4,11,64]){
  const sampling={algorithm,maxPointsPerSegment};
  assert.deepEqual(sampleIndices(data,sampling),sampleIndices(rows,sampling));
  for(const kind of ['line','step-line','area']){
   const cfg=input=>({width:800,height:400,hitTesting:true,xAxis:{domain:[0,6000]},yAxis:{domain:[-1,13]},series:[{id:'a',kind,data:input,...(kind==='step-line'?{}:{sampling})}]});
   assert.deepEqual(buildScene(cfg(data)),buildScene(cfg(rows)));
  }
 }
});
test('direct run traversal rejects impossible non-progressing blocks',()=>{
 const block={x:Float64Array.of(1),y:Float64Array.of(2),size:Float64Array.of(3)};
 const invalid={capacity:1024,start:1,length:1024,shift:10,mask:1023,blocks:[block]};
 assert.throws(()=>visitSegmentedRunRanges(invalid,false,()=>{}),/Invalid segmented run extent/);
});

test('fragmented segmented run boundaries split at nulls, not at physical blocks or the FIFO seam',()=>{
 const n=2051,shift=1023;
 // Retained physical boundaries: logical 1, 1025 and 1028 (wrap).
 // Isolated even rows outside the deliberately continuous runs force
 // the local run budget to overflow. The last run is not followed by a gap.
 const spans=[[0,3],[1023,1030],[2048,2051]];
 const row=id=>{
  const local=id-shift;
  const inSpan=spans.some(([a,b])=>a<=local&&local<b);
  const isolated=local>=4&&local<=1020&&local%2===0;
  return {x:id,y:inSpan||isolated?(local%2?-0:1):null};
 };
 const ring=makeRing(n,Array.from({length:n},(_,i)=>row(i)));
 ring.appendMany(Array.from({length:shift},(_,i)=>row(n+i)));
 const snapshot=ring.snapshot(),expectedRows=Array.from({length:n},(_,i)=>row(shift+i));
 assert.deepEqual([...snapshot],expectedRows);
 assert.equal(columnarSummary(snapshot).runs,undefined);
 const expected=[[0,3],...Array.from({length:509},(_,i)=>[4+2*i,5+2*i]),[1023,1030],[2048,2051]];
 for(const ascending of [false,true]){
  const actual=withoutScalarReads(()=>collect(snapshot,ascending));
  assert.equal(actual.error,undefined);
  assert.deepEqual(actual.ranges,expected.map(([a,b])=>[a,b,ascending?true:undefined]));
 }
 const selected=Uint32Array.from(expectedRows.flatMap((p,i)=>p.y!==null||i===0||expectedRows[i-1].y!==null?[i]:[]));
 for(const algorithm of ['min-max','lttb']){
  const actual=withoutScalarReads(()=>sampleIndices(snapshot,{algorithm,maxPointsPerSegment:8}));
  assert.deepEqual(actual,selected);
  assert.equal(actual.byteLength,actual.buffer.byteLength);
 }
});
