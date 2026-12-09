import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer} from '../dist/index.js';
import {assertRepeatedIngestion} from '../scripts/ring-ingest-evidence.mjs';

const initial={x:-1,y:-1,size:123};
const rows=[{x:-0,y:null},{x:1,y:-0,size:-0},{x:2,y:4,size:7}];
const fixture=(actual,capacity,live=actual)=>({capacity,length:live.length,at:i=>live[i],snapshot:()=>({length:actual.length,xAt:i=>actual[i]?.x,yAt:i=>actual[i]?.y,sizeAt:i=>actual[i]?.size})});
const check=(ring,capacity,repetitions,batch=rows)=>assertRepeatedIngestion(ring,{capacity,initial,batchLength:batch.length,repetitions,expectedAt:i=>batch[i]});

test('independent repeated-ingestion evidence accepts partial, exact, wrapped and oversized FIFO snapshots',()=>{
 for(const capacity of [1,2,4,8,17])for(const repetitions of [0,1,2,7])for(const storage of ['rows','columns','no-size']){
  const batch=storage==='no-size'?rows.map(({x,y})=>({x,y})):rows;
  const input=storage==='rows'?batch:new ColumnarData({x:Float64Array.from(batch,p=>p.x),y:Float64Array.from(batch,p=>p.y??NaN),...(storage==='columns'?{size:Float64Array.from(batch,p=>p.size??NaN)}:{})});
  const ring=new RingBuffer(capacity);ring.append(initial);
  for(let i=0;i<repetitions;i++)ring.appendMany(input);
  check(ring,capacity,repetitions,batch);
 }
});
test('matching but incomplete snapshots cannot pass the independent FIFO oracle',()=>{
 // Former benchmark compared lengths and each retained scalar only to
 // the other implementation. Both identical empty/truncated snapshots passed.
 for(const actual of [[],[rows[2]],[rows[0],rows[1],rows[2]]]){
  const a=fixture(actual,4),b=fixture(actual,4);
  const x=a.snapshot(),y=b.snapshot();assert.equal(x.length,y.length);
  for(let i=0;i<x.length;i++){assert.equal(x.xAt(i),y.xAt(i));assert.equal(x.yAt(i),y.yAt(i));assert.equal(x.sizeAt(i),y.sizeAt(i));}
  assert.throws(()=>check(a,4,2),/FIFO length/);
 }
});
test('full-length snapshots with wrong order, signed zero, null or stale size fail independently of baseline parity',()=>{
 const expected=[rows[2],...rows];
 for(const [index,point,pattern] of [[0,rows[0],/FIFO X/],[1,{...rows[0],x:0},/FIFO X/],[1,{...rows[0],y:0},/FIFO Y/],[1,{...rows[0],size:123},/FIFO size/],[2,{...rows[1],size:0},/FIFO size/]]){
  const actual=expected.slice();actual[index]=point;
  assert.throws(()=>check(fixture(actual,4),4,2),pattern);
 }
 assert.throws(()=>check(fixture(expected,4,expected.slice(0,3)),4,2),/Live FIFO length/);
 const live=expected.slice();live[0]=rows[0];
 assert.throws(()=>check(fixture(expected,4,live),4,2),/Live FIFO row/);
});
