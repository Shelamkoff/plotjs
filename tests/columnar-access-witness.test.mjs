import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,pointAt} from '../dist/index.js';
import {hasSegmentedRows} from '../dist/data.js';

// Expected records come from the input fixture, never from another
// accessor, iterator, snapshot or freshly built scene.
const extremes=[-Number.MAX_VALUE,-1,-Number.MIN_VALUE,-0,0,Number.MIN_VALUE,1,Number.MAX_VALUE];
const row=i=>({x:extremes[i%8],y:i%5===0?null:extremes[(i+3)%8],...(i%7===0?{}:{size:extremes[(i+5)%8]})});
function verify(data,rows){
 assert.ok(data instanceof ColumnarData);assert.ok(Object.isFrozen(data));assert.equal(data.length,rows.length);
 for(const ids of [rows.map((_,i)=>i),rows.map((_,i)=>rows.length-1-i)])for(const i of ids){
  const wanted=rows[i];
  assert.equal(data.xAt(i),wanted.x);assert.equal(data.yAt(i),wanted.y);assert.equal(data.sizeAt(i),wanted.size);
  assert.deepEqual(data.at(i),wanted);assert.deepEqual(pointAt(data,i),wanted);
  const a=data.at(i),b=data.at(i);assert.notEqual(a,b);a.x=99;a.y=99;a.size=99;
  assert.deepEqual(b,wanted);assert.deepEqual(data.at(i),wanted);
 }
 assert.deepEqual([...data],rows);
 for(const i of [-1,.5,-.5,NaN,Infinity,-Infinity,rows.length,rows.length+1,2**32,Number.MAX_SAFE_INTEGER,'0','length',null,undefined,true,0n,Symbol('0'),{valueOf(){throw Error('must not coerce index');}}]){
  for(const name of ['xAt','yAt','sizeAt','at'])assert.equal(data[name](i),undefined);
  assert.equal(pointAt(data,i),undefined);
 }
 if(rows.length){assert.deepEqual(data.at(-0),rows[0]);assert.deepEqual(pointAt(data,-0),rows[0]);}
}
function borrowed(values,prefix,suffix,shared){
 const Constructor=shared?SharedArrayBuffer:ArrayBuffer;
 const all=new Float64Array(new Constructor((prefix+values.length+suffix)*8));
 // Invalid values beyond the supplied view must never be copied or validated.
 all.fill(Infinity);all.set(values,prefix);
 return {all,view:all.subarray(prefix,prefix+values.length)};
}

test('ColumnarData copies only the supplied typed array views and retains exact independent scalar and row values',()=>{
 let checked=0;
 for(const shared of [false,true])for(const offset of [1,3,1025])for(const length of [0,1,17,1025])for(const sized of [false,true]){
  const rows=Array.from({length},(_,i)=>row(i));if(!sized)for(const p of rows)delete p.size;
  const x=borrowed(rows.map(p=>p.x),offset,2,shared),y=borrowed(rows.map(p=>p.y??NaN),offset+1,1,shared);
  const size=borrowed(rows.map(p=>p.size??NaN),offset+2,3,shared);
  const data=new ColumnarData({x:x.view,y:y.view,...(sized?{size:size.view}:{})});
  for(const [column,expected] of [[x,rows.map(p=>p.x)],[y,rows.map(p=>p.y??NaN)],[size,rows.map(p=>p.size??NaN)]])assert.deepEqual([...column.view],expected);
  x.all.fill(99);y.all.fill(98);size.all.fill(97);
  verify(data,rows);checked++;
 }
 assert.equal(checked,48);
});

test('scalar access and full rows of published FIFO snapshots agree with original rows, including after clear and physical wrap',()=>{
 let checked=0;
 for(const snapshotStorage of ['contiguous','segmented'])for(const capacity of [1,17,1023,1024,1025,2051]){
  const ring=new RingBuffer(capacity,{snapshotStorage}),saved=[];let cursor=0,rows=[];
  for(const count of [0,1,Math.floor(capacity/2),capacity+3,31,1024]){
   const batch=Array.from({length:count},()=>row(cursor++));ring.appendMany(batch);rows=rows.concat(batch).slice(-capacity);
   const data=ring.snapshot();assert.equal(hasSegmentedRows(data),snapshotStorage==='segmented');
   verify(data,rows);saved.push([data,rows]);checked++;
  }
  ring.clear();verify(ring.snapshot(),[]);ring.append({x:-0,y:null,size:-0});verify(ring.snapshot(),[{x:-0,y:null,size:-0}]);
  for(const [data,expected] of saved)verify(data,expected);
 }
 assert.equal(checked,72);
});

test('pointAt never coerces invalid row-array indices or reads non-row properties',()=>{
 const rows=[{x:1,y:null},{x:2,y:-0,size:-0}],reads=[];
 // A property which happens to exist is not necessarily a row index.
 for(const key of ['0.5','-1','NaN','undefined','null','true'])Object.defineProperty(rows,key,{value:{x:99,y:99},configurable:true});
 const observed=new Proxy(rows,{get(target,key,receiver){if(key!=='length')reads.push(key);return Reflect.get(target,key,receiver);}});
 for(const i of [-1,.5,NaN,Infinity,-Infinity,2,2**32,'0','0.5',null,undefined,true,0n,Symbol('0'),{valueOf(){throw Error('must not coerce index');}}]){
  assert.equal(pointAt(observed,i),undefined);assert.deepEqual(reads,[]);
 }
 for(const i of [0,-0,1])assert.equal(pointAt(observed,i),rows[i]);
 assert.deepEqual(reads,['0','0','1']);
});

test('column validation rejects wrong column types, mismatched lengths and every nonfinite selected value regardless of missing Y',()=>{
 const valid={x:Float64Array.of(1,2,3),y:Float64Array.of(4,NaN,6),size:Float64Array.of(-1,-0,NaN)};
 assert.deepEqual([...new ColumnarData(valid)],[{x:1,y:4,size:-1},{x:2,y:null,size:-0},{x:3,y:6}]);
 for(const key of ['x','y','size']){
  for(const invalid of [null,[],new Float32Array(3),new Uint32Array(3),{}])assert.throws(()=>new ColumnarData({...valid,[key]:invalid}),{name:'TypeError',message:'Expected Float64Array columns'});
  for(const length of [0,2,4])assert.throws(()=>new ColumnarData({...valid,[key]:new Float64Array(length)}),{name:'RangeError',message:'Column lengths must match'});
  for(const i of [0,1,2])for(const value of key==='x'?[NaN,Infinity,-Infinity]:[Infinity,-Infinity]){
   const column=valid[key].slice();column[i]=value;
   assert.throws(()=>new ColumnarData({...valid,[key]:column}),{name:'RangeError',message:'Invalid numeric column value'});
  }
 }
 // A failed construction has no effect on a subsequent valid one.
 assert.deepEqual([...new ColumnarData(valid)],[{x:1,y:4,size:-1},{x:2,y:null,size:-0},{x:3,y:6}]);
 assert.throws(()=>new (class extends ColumnarData {})(valid),{name:'TypeError',message:'ColumnarData does not support subclassing'});
});
