import {test} from 'node:test';
import assert from 'node:assert/strict';
import {collectRowSelection,compactRowSelection,RowMask} from '../dist/row-mask.js';

// Documented numeric storage policy: one bit per source row and a
// uint32 prefix per 256 rows, or four bytes per selected row. Ties in
// retained bytes need not use either particular representation.
const bitmapBytes=n=>4*(Math.ceil(n/32)+Math.ceil(n/256)+1);
function verify(selection,rows,n){
 assert.equal(selection.sourceLength,n);assert.equal(selection.count,rows.length);
 assert.equal(selection.byteLength,Math.min(rows.length*4,bitmapBytes(n)));
 for(let i=0;i<rows.length;i++)assert.equal(selection.rowAt(i),rows[i]);
 for(let i=rows.length-1;i>=0;i--)assert.equal(selection.rowAt(i),rows[i]);
 let rank=0;
 for(let cutoff=0;cutoff<=n;cutoff++){
  assert.equal(selection.rank(cutoff),rank);
  if(rows[rank]===cutoff)rank++;
 }
 for(const row of [-1,.5,n+1,NaN,Infinity])assert.throws(()=>selection.rank(row),{name:'RangeError',message:/Invalid row rank/});
 for(const ordinal of [-1,.5,rows.length,NaN,Infinity])assert.throws(()=>selection.rowAt(ordinal),{name:'RangeError',message:/Invalid row ordinal/});
}
const sample=(n,count)=>Array.from({length:count},(_,i)=>Math.ceil((i+1)*n/count)-1);

test('adaptive selections retain precisely the selected rows and minimum numeric bytes despite an overestimated capacity',()=>{
 let checked=0;
 for(const n of [0,1,31,32,33,255,256,257,1024,1025,4099]){
  const threshold=bitmapBytes(n)/4;
  const counts=[...new Set([0,1,threshold-1,threshold,threshold+1,n-1,n].filter(k=>k>=0&&k<=n))];
  for(const count of counts){
   const rows=sample(n,count);
   for(const upper of [...new Set([count,Math.min(n,Math.max(count,threshold-1)),Math.min(n,Math.max(count,threshold)),n])]){
    let calls=0,sink;
    const selection=collectRowSelection(n,upper,add=>{calls++;sink=add;rows.forEach(add);});
    assert.equal(calls,1);verify(selection,rows,n);
    assert.throws(()=>sink(0),{message:/Row selection is closed/});
    verify(selection,rows,n);checked++;
   }
   verify(compactRowSelection(RowMask.fromRows(n,Uint32Array.from(rows))),rows,n);
  }
 }
 assert.equal(checked,166);
});

test('both adaptive construction paths reject capacity overflow and invalid producers and close abandoned sinks',()=>{
 const n=1025,threshold=bitmapBytes(n)/4;
 for(const upper of [-1,n+1,.5,NaN,Infinity]){
  let calls=0;assert.throws(()=>collectRowSelection(n,upper,()=>calls++),{name:'RangeError',message:/Invalid row selection capacity/});assert.equal(calls,0);
 }
 for(const upper of [2,threshold,n]){
  if(upper<n){
   let sink;
   assert.throws(()=>collectRowSelection(n,upper,add=>{sink=add;for(let i=0;i<=upper;i++)add(i);}),{name:'RangeError',message:/Invalid row selection capacity/});
   assert.throws(()=>sink(upper+1),{message:/Row selection is closed/});
  }
  for(const invalid of [-1,.5,NaN,Infinity,n,0]){
   let sink;
   assert.throws(()=>collectRowSelection(n,upper,add=>{sink=add;add(0);add(invalid);}),{name:'RangeError',message:/Invalid ordered row mapping/});
   assert.throws(()=>sink(1),{message:/Row selection is closed/});
  }
  let sink;const error=Error('producer failed after first row');
  assert.throws(()=>collectRowSelection(n,upper,add=>{sink=add;add(0);throw error;}),e=>e===error);
  assert.throws(()=>sink(1),{message:/Row selection is closed/});
  verify(collectRowSelection(n,upper,add=>add(n-1)),[n-1],n);
 }
 let sink;
 assert.throws(()=>collectRowSelection(n,0,add=>{sink=add;add(0);}),{name:'RangeError',message:/Invalid row selection capacity/});
 assert.throws(()=>sink(0),{message:/Row selection is closed/});
});

test('adaptive FIFO selections preserve ranks and old membership across density changes and word boundaries',()=>{
 const n=1025;let checked=0;
 for(const rows of [[0,31,32,255,256,1024],Array.from({length:n},(_,i)=>i).filter(i=>i%3!==0)]){
  const previous=collectRowSelection(n,rows.length,add=>rows.forEach(add));verify(previous,rows,n);
  for(const offset of [0,1,31,32,255,256,1024,n])for(const extra of [0,1,257]){
   const retained=n-offset,length=retained+extra;
   for(const tail of [[],Array.from({length:extra},(_,i)=>retained+i)]){
    const wanted=rows.filter(i=>i>=offset).map(i=>i-offset).concat(tail),tailSet=new Set(tail),reads=[];
    const next=compactRowSelection(previous.advance(offset,retained,length,i=>{reads.push(i);return tailSet.has(i);}));
    assert.deepEqual(reads,Array.from({length:extra},(_,i)=>retained+i));verify(next,wanted,length);
    let sink,calls=0;
    const selected=compactRowSelection(previous.advanceSelected(offset,retained,length,add=>{calls++;sink=add;tail.forEach(add);}));
    assert.equal(calls,1);verify(selected,wanted,length);
    assert.throws(()=>sink(retained),{message:/Row selection is closed/});verify(previous,rows,n);checked++;
   }
  }
 }
 assert.equal(checked,96);
});
