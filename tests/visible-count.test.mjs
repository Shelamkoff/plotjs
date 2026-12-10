import test from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer} from '../dist/index.js';
import {columnarSummary,countNonNull,countColumnarVisibleRange} from '../dist/data.js';
import {composedSummary} from '../dist/composed-summary.js';

const columns=rows=>new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN)});
const count=rows=>rows.reduce((n,p)=>n+Number(p.y!==null),0);
function withoutYReads(fn){
 const yAt=ColumnarData.prototype.yAt,isNaN=Number.isNaN;
 try{
  ColumnarData.prototype.yAt=()=>{throw Error('Unexpected scalar Y read');};
  Number.isNaN=()=>{throw Error('Unexpected column scan');};
  fn();
 }finally{ColumnarData.prototype.yAt=yAt;Number.isNaN=isNaN;}
}
function check(data,rows){
 const expected=count(rows),summary=columnarSummary(data);
 assert.equal(summary.visibleCount,expected);
 assert.ok(Object.isFrozen(summary));
 withoutYReads(()=>assert.equal(countNonNull(data),expected));
}
test('ordinary immutable visible counts survive global run overflow and distinguish zero from missing',()=>{
 for(const rows of [[],[{x:0,y:null}], [{x:0,y:-0},{x:1,y:0},{x:2,y:Number.MIN_VALUE},{x:3,y:null}],Array.from({length:32771},(_,i)=>({x:i,y:i%2?null:1}))]){
  const data=columns(rows);check(data,rows);
  if(rows.length>32768)assert.equal(columnarSummary(data).runs,undefined);
  assert.equal(composedSummary(data).count,count(rows));
 }
 const mutable=[{x:0,y:null},{x:1,y:0}];
 assert.equal(countNonNull(mutable),1);mutable[0].y=-0;assert.equal(countNonNull(mutable),2);
 mutable[1].y=null;assert.equal(countNonNull(mutable),1);
});
test('published visible counts survive fragmented growth, partial blocks, wraps, evictions, rejected batches and clear',()=>{
 for(const snapshotStorage of ['contiguous','segmented'])for(const capacity of [1,17,1024,1025,2051,34001]){
  const ring=new RingBuffer(capacity,{snapshotStorage}),saved=[];
  let rows=[],offset=0,previous;
  const make=(i,pattern)=>({x:i,y:pattern==='missing'?null:pattern==='full'?-0:i%3===0?null:i%2?-0:i});
  for(const [n,pattern] of [[0,'missing'],[Math.floor(capacity/2),'fragmented'],[capacity+3,'fragmented'],[1,'missing'],[31,'full'],[1024,'fragmented'],[capacity,'missing'],[capacity+1,'full'],[1,'missing']]){
   const batch=Array.from({length:n},(_,i)=>make(offset+i,pattern));offset+=n;
   ring.appendMany(n%2?columns(batch):batch);
   rows=rows.concat(batch).slice(-capacity);
   const current=ring.snapshot();check(current,rows);
   assert.equal(composedSummary(current,previous).count,count(rows));
   if(capacity>=1024&&pattern==='fragmented'&&n>=capacity)assert.equal(columnarSummary(current).runs,undefined);
   if(saved.length<3)saved.push([current,rows]);
   assert.throws(()=>ring.appendMany([{x:offset,y:0},{x:NaN,y:1}]),RangeError);
   assert.equal(ring.snapshot(),current);check(current,rows);
   previous=current;
  }
  ring.clear();check(ring.snapshot(),[]);
  ring.append({x:0,y:-0});check(ring.snapshot(),[{x:0,y:-0}]);
  for(const [data,oldRows] of saved)check(data,oldRows);
 }
});

test('visible range counts are half-open across physical blocks, partial blocks and FIFO wrap',()=>{
 // Capacity 2051 uses two full 1024-row blocks and a final 3-row block.
 // After 1023 evictions, logical boundary offsets are 1, 1025, 1028
 // (wrap) and 2052 (outside the snapshot). Choose literal neighbors.
 const capacity=2051,shift=1023,selected=[0,1,2,1024,1025,1026,1027,1028,1029,2050];
 const row=id=>({x:id,y:selected.includes(id-shift)?(id%2?-0:Number.MIN_VALUE):null});
 const ranges=[[0,0],[0,1],[1,2],[2,3],[0,3],[3,1024],[1023,1024],
  [1024,1025],[1025,1026],[1026,1028],[1027,1029],[1028,1029],
  [1029,1030],[1024,1030],[1,2050],[2049,2051],[2050,2051],[2051,2051],[0,2051]];
 const verify=(data,ids)=>{
  assert.equal(data.length,capacity);
  assert.equal(countNonNull(data),ids.length);
  for(const [a,b] of ranges)assert.equal(countColumnarVisibleRange(data,a,b),ids.filter(i=>a<=i&&i<b).length,
   'range ['+a+','+b+')');
  for(const [a,b] of [[-1,1],[0,capacity+1],[2,1],[0.5,2],[0,NaN]])assert.throws(
   ()=>countColumnarVisibleRange(data,a,b),{name:'RangeError',message:'Invalid visible count interval'});
 };
 const rows=Array.from({length:capacity},(_,i)=>row(shift+i));
 verify(columns(rows),selected);
 for(const snapshotStorage of ['contiguous','segmented']){
  const ring=new RingBuffer(capacity,{snapshotStorage});
  ring.appendMany(Array.from({length:capacity},(_,i)=>row(i)));
  ring.appendMany(Array.from({length:shift},(_,i)=>row(capacity+i)));
  const old=ring.snapshot();assert.deepEqual([...old],rows);verify(old,selected);
  // Remove exactly the first three selected points and add one at
  // the last logical position. Neither snapshot may alias the other.
  ring.appendMany([{x:capacity+shift,y:null},{x:capacity+shift+1,y:null},{x:capacity+shift+2,y:0}]);
  const current=ring.snapshot(),expected=selected.filter(i=>i>=3).map(i=>i-3).concat(capacity-1);
  verify(current,expected);verify(old,selected);
  assert.deepEqual([...old],rows);
 }
 const mutable=Object.freeze([{x:0,y:null},{x:1,y:0}]);
 assert.equal(countNonNull(mutable),1);
 mutable[0].y=-0;assert.equal(countNonNull(mutable),2);
 mutable[1].y=null;assert.equal(countNonNull(mutable),1);
});
