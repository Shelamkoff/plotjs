import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RingBuffer} from '../dist/index.js';

// Derive FIFO expectations from caller rows. Do not warm the snapshot
// accidentally through another API before entering a getter.
const row=i=>({x:i,y:i%2===0?null:i,size:i%3===0?-0:i});
const live=ring=>Array.from({length:ring.length},(_,i)=>ring.at(i));
function fixture(storage,phase){
 const capacity=phase==='wrapped'?1025:3;
 const input=Array.from({length:phase==='empty'?0:phase==='partial'?2:capacity+31},(_,i)=>row(i));
 const ring=new RingBuffer(capacity,{snapshotStorage:storage});ring.appendMany(input);
 return {ring,capacity,expected:input.slice(-capacity)};
}
function verifyLive(ring,expected){
 assert.equal(ring.length,expected.length);
 assert.deepEqual(live(ring),expected);assert.equal(ring.at(expected.length),undefined);
}
function verifyBusy(error){
 assert.ok(error instanceof Error);assert.equal(error.constructor,Error);assert.equal(error.message,'Ring buffer is busy');
}
function publishRead(ring,reads){
 const before=live(ring),snapshot=ring.snapshot();
 reads.push({before,snapshot,repeated:ring.snapshot()});
}
const nested=(ring,kind)=>kind==='append'?ring.append(row(80)):kind==='batch'?ring.appendMany([row(81),row(82)]):ring.clear();

// Every nested call attempts a real mutation (clear is only exercised
// on a nonempty ring). The getter records what it sees before trying
// the nested operation; assertions happen after the outer operation.
test('both append entry points reject reentrant writes from each row getter and recover without changing published history',()=>{
 let checked=0;
 for(const storage of ['contiguous','segmented'])for(const phase of ['partial','wrapped'])for(const mode of ['append','batch'])for(const field of ['x','y','size'])for(const operation of ['append','batch','clear']){
  const {ring,capacity,expected}=fixture(storage,phase),published=ring.snapshot();
  const wanted={x:7,y:null,size:-0},reads=[],observed=[];
  const getter=Object.defineProperties({},Object.fromEntries(['x','y','size'].map(key=>[key,{get(){
   observed.push(key);
   if(key===field){publishRead(ring,reads);nested(ring,operation);}
   return wanted[key];
  }}])));
  // Batch includes a valid earlier row, which must remain uncommitted.
  const outer=()=>mode==='append'?ring.append(getter):ring.appendMany([row(6),getter]);
  let error;try{outer();}catch(e){error=e;}
  verifyBusy(error);assert.deepEqual(observed,['x','y','size'].slice(0,['x','y','size'].indexOf(field)+1));
  assert.equal(reads.length,1);assert.deepEqual(reads[0].before,expected);assert.equal(reads[0].snapshot,published);assert.equal(reads[0].repeated,published);
  verifyLive(ring,expected);assert.equal(ring.snapshot(),published);assert.deepEqual([...published],expected);
  ring.append(wanted);const recovered=expected.concat(wanted).slice(-capacity);
  verifyLive(ring,recovered);assert.notEqual(ring.snapshot(),published);assert.deepEqual([...ring.snapshot()],recovered);assert.deepEqual([...published],expected);
  checked++;
 }
 assert.equal(checked,72);
});

test('cold snapshots created by getters see the complete pre-commit FIFO, even when a nested rejection is caught or the outer operation throws',()=>{
 let checked=0;
 for(const storage of ['contiguous','segmented'])for(const phase of ['empty','partial','wrapped'])for(const mode of ['append','batch'])for(const outcome of ['commit','reject']){
  const {ring,capacity,expected}=fixture(storage,phase),wanted={x:7,y:null,size:-0};
  const reads=[],observed=[],nestedErrors=[],failure=new Error('getter failed after observing snapshot');
  // This is the first snapshot call since constructing/filling the
  // ring. Earlier staged rows must not leak into its publication.
  const getter=Object.defineProperties({},Object.fromEntries(['x','y','size'].map(key=>[key,{get(){
   observed.push(key);
   if(key==='y'){
    publishRead(ring,reads);
    try{ring.append(row(90));}catch(e){nestedErrors.push(e);}
    publishRead(ring,reads);
    if(outcome==='reject')throw failure;
   }
   return wanted[key];
  }}])));
  const added=mode==='append'?[wanted]:[row(6),wanted];
  const outer=()=>mode==='append'?ring.append(getter):ring.appendMany([row(6),getter]);
  if(outcome==='reject')assert.throws(outer,e=>e===failure);else assert.doesNotThrow(outer);
  assert.deepEqual(observed,outcome==='reject'?['x','y']:['x','y','size']);
  assert.equal(nestedErrors.length,1);verifyBusy(nestedErrors[0]);
  assert.equal(reads.length,2);const old=reads[0].snapshot;
  for(const entry of reads){assert.deepEqual(entry.before,expected);assert.equal(entry.snapshot,old);assert.equal(entry.repeated,old);}
  assert.deepEqual([...old],expected);
  const next=outcome==='reject'?expected:expected.concat(added).slice(-capacity);
  verifyLive(ring,next);const committed=ring.snapshot();assert.deepEqual([...committed],next);
  if(outcome==='reject')assert.equal(committed,old);else assert.notEqual(committed,old);
  assert.equal(ring.snapshot(),committed);
  // Neither rejected mutation nor throwing getter may leave the ring busy.
  ring.append(row(91));const recovered=next.concat(row(91)).slice(-capacity);
  verifyLive(ring,recovered);assert.deepEqual([...ring.snapshot()],recovered);
  assert.deepEqual([...old],expected);assert.deepEqual([...committed],next);checked++;
 }
 assert.equal(checked,24);
});
