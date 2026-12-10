import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RowMask,collectRowSelection,compactRowSelection} from '../dist/row-mask.js';

const MAX=0xffffffff;
const bitmapBytes=n=>4*(Math.ceil(n/32)+Math.ceil(n/256)+1);
function verify(selection,rows,length,{dense=false,exhaustive=true}={}){
 assert.equal(selection.sourceLength,length);
 assert.equal(selection.count,rows.length);
 assert.equal(selection.byteLength,dense?bitmapBytes(length):Math.min(4*rows.length,bitmapBytes(length)));
 // Query every selected row in ascending, descending and deliberately
 // nonsequential order. An immediate repeated select must return the
 // same row, and a subsequent adjacent select must restart correctly.
 const ordinals=Array.from({length:rows.length},(_,i)=>i);
 const zigzag=ordinals.flatMap((i)=>i%2===0?[i,rows.length-1-i]:[rows.length-1-i,i]);
 for(const order of [ordinals,ordinals.slice().reverse(),zigzag])for(const i of order){
  assert.equal(selection.rowAt(i),rows[i]);
  assert.equal(selection.rowAt(i),rows[i]);
  if(i+1<rows.length)assert.equal(selection.rowAt(i+1),rows[i+1]);
 }
 const cutoffs=exhaustive?Array.from({length:length+1},(_,i)=>i):
  [...new Set([0,1,31,32,255,256,2**31-1,2**31,length-1,length,
   ...rows.flatMap(row=>[row-1,row,row+1])].filter(row=>row>=0&&row<=length))].sort((a,b)=>a-b);
 let cursor=0;
 for(const row of cutoffs){
  while(cursor<rows.length&&rows[cursor]<row)cursor++;
  assert.equal(selection.rank(row),cursor,'rank at '+row);
 }
 for(const i of [-1,.5,rows.length,NaN,Infinity])assert.throws(()=>selection.rowAt(i),{name:'RangeError',message:'Invalid row ordinal'});
 for(const i of [-1,.5,length+1,NaN,Infinity])assert.throws(()=>selection.rank(i),{name:'RangeError',message:'Invalid row rank'});
}
test('every word-shift alignment preserves exact ranks through empty prefix blocks, high bits and a newly selected tail',()=>{
 const n=2305;
 const rows=Array.from({length:n},(_,i)=>i).filter(i=>
  i===0||i===n-1||i%32===31&&(i<512||i>=1536)||
  i%32===0&&(i<256||i>=1792)||
  i<192&&i%3!==0||i>=2016&&i%5!==2);
 const input=Uint32Array.from(rows),original=RowMask.fromRows(n,input);
 // The mask owns membership, not the caller's typed array.
 input.fill(MAX);verify(original,rows,n,{dense:true});
 assert.equal(original.rank(512),original.rank(1536),'fixture must contain empty directory blocks');
 let cases=0,positiveCarry=0,emptyRetained=0;
 for(const block of [0,256,1024,2048])for(let shift=0;shift<32;shift++){
  const offset=block+shift,retained=n-offset;
  const length=retained+65+shift,tail=Array.from({length:length-retained},(_,i)=>retained+i)
   .filter(i=>i===retained||i===length-1||i%32===0||i%32===31||i%7===1);
  const retainedRows=rows.filter(row=>row>=offset).map(row=>row-offset);
  const wanted=retainedRows.concat(tail);
  const calls=[],tailSet=new Set(tail);
  const a=original.advance(offset,retained,length,row=>{calls.push(row);return tailSet.has(row);});
  assert.deepEqual(calls,Array.from({length:length-retained},(_,i)=>retained+i));
  let sink,produced=0;
  const b=original.advanceSelected(offset,retained,length,add=>{sink=add;produced++;tail.forEach(add);});
  assert.equal(produced,1);assert.throws(()=>sink(length-1),{name:'Error',message:'Row selection is closed'});
  verify(a,wanted,length,{dense:true});
  verify(b,wanted,length,{dense:true});
  verify(compactRowSelection(a),wanted,length);
  verify(compactRowSelection(b),wanted,length);
  if(shift&&retainedRows.some(row=>row%32>=32-shift))positiveCarry++;
  // Previously populated locality cursors cannot influence a later
  // rebasing, or be corrupted by querying the independent new masks.
  for(const i of [rows.length-1,0,Math.floor(rows.length/2)])assert.equal(original.rowAt(i),rows[i]);
  cases++;
 }
 for(const length of [0,1,31,32,33,255,256,257]){
  const wanted=Array.from({length},(_,i)=>i).filter(i=>i%3===0);
  const next=original.advanceSelected(n,0,length,add=>wanted.forEach(add));
  verify(next,wanted,length,{dense:true});emptyRetained++;
 }
 verify(original,rows,n,{dense:true});
 assert.equal(cases,128);assert.equal(emptyRetained,8);assert.ok(positiveCarry>0);
});

test('sparse row selection preserves unsigned ordinals through the full uint32 logical range and exact FIFO rebasing',()=>{
 const rows=[0,1,31,32,255,256,2**31-2,2**31-1,2**31,2**31+1,MAX-256,MAX-2,MAX-1];
 const original=collectRowSelection(MAX,rows.length,add=>rows.forEach(add));
 // This is a legitimate sparse logical source, not a huge allocation:
 // thirteen uint32 slots represent the entire logical row domain.
 assert.equal(original.byteLength,52);assert.ok(!(original instanceof RowMask));
 verify(original,rows,MAX,{exhaustive:false});
 let cases=0;
 for(const [offset,tailLength] of [[0,0],[1,1],[32,31],[2**31-1,32],[2**31,33],[MAX-257,256],[MAX,65]]){
  const retained=MAX-offset,length=retained+tailLength;
  const tail=Array.from({length:tailLength},(_,i)=>retained+i).filter(i=>i===retained||i===length-1||i%32===31);
  const wanted=rows.filter(row=>row>=offset).map(row=>row-offset).concat(tail);
  const seen=[],visible=new Set(tail);
  const a=compactRowSelection(original.advance(offset,retained,length,row=>{seen.push(row);return visible.has(row);}));
  assert.deepEqual(seen,Array.from({length:tailLength},(_,i)=>retained+i));
  let producerCalls=0,sink;
  const b=compactRowSelection(original.advanceSelected(offset,retained,length,add=>{producerCalls++;sink=add;tail.forEach(add);}));
  assert.equal(producerCalls,1);assert.throws(()=>sink(retained),{name:'Error',message:'Row selection is closed'});
  verify(a,wanted,length,{exhaustive:false});verify(b,wanted,length,{exhaustive:false});
  verify(original,rows,MAX,{exhaustive:false});cases++;
 }
 assert.equal(cases,7);
 // Grow the logical source to its exact upper limit, retaining high
 // ordinals and selecting the final valid row. The next larger length
 // must fail before invoking either producer.
 const oldLength=MAX-64,oldRows=[0,2**31,oldLength-1];
 const old=collectRowSelection(oldLength,oldRows.length,add=>oldRows.forEach(add));
 const end=old.advanceSelected(0,oldLength,MAX,add=>{add(oldLength);add(MAX-1);});
 verify(compactRowSelection(end),oldRows.concat([oldLength,MAX-1]),MAX,{exhaustive:false});
 let calls=0;
 for(const length of [MAX+1,-1,.5,NaN,Infinity]){
  assert.throws(()=>collectRowSelection(length,0,()=>calls++),{name:'RangeError',message:'Invalid row mask length'});
  assert.throws(()=>original.advance(0,MAX,length,()=>{calls++;return false;}),{name:'RangeError',message:'Invalid row mask length'});
  assert.throws(()=>original.advanceSelected(0,MAX,length,()=>calls++),{name:'RangeError',message:'Invalid row mask length'});
 }
 assert.equal(calls,0);
 verify(old,oldRows,oldLength,{exhaustive:false});
});

test('failed dense and sparse FIFO producers never publish partial membership or leave a writable sink',()=>{
 const n=1025,offset=31,retained=n-offset,length=retained+67;
 for(const rows of [[0,31,32,255,1024],Array.from({length:n},(_,i)=>i).filter(i=>i%3!==1)]){
  const old=collectRowSelection(n,rows.length,add=>rows.forEach(add));
  const wanted=rows.filter(i=>i>=offset).map(i=>i-offset).concat([retained,retained+31,length-1]);
  const failure=Error('producer failed after appending two rows'),calls=[];
  assert.throws(()=>old.advance(offset,retained,length,row=>{
   calls.push(row);if(row===retained+2)throw failure;return true;
  }),error=>error===failure);
  assert.deepEqual(calls,[retained,retained+1,retained+2]);
  let sink;
  assert.throws(()=>old.advanceSelected(offset,retained,length,add=>{
   sink=add;add(retained);add(retained+1);throw failure;
  }),error=>error===failure);
  assert.throws(()=>sink(retained+2),{name:'Error',message:'Row selection is closed'});
  verify(old,rows,n);
  let invalidCalls=0;
  for(const args of [[-1,n+1,n+2],[1,n,n+1],[offset,retained,retained-1],[.5,n-.5,n+1]]){
   assert.throws(()=>old.advance(...args,()=>{invalidCalls++;return true;}),{name:'RangeError',message:'Invalid row mask overlap'});
   assert.throws(()=>old.advanceSelected(...args,()=>invalidCalls++),{name:'RangeError',message:'Invalid row mask overlap'});
  }
  assert.equal(invalidCalls,0);
  const next=old.advanceSelected(offset,retained,length,add=>[retained,retained+31,length-1].forEach(add));
  verify(compactRowSelection(next),wanted,length);
  verify(old,rows,n);
 }
});
