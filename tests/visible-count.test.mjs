import test from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer} from '../dist/index.js';
import {columnarSummary,countNonNull} from '../dist/data.js';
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
