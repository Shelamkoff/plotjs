import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DenseCells} from '../dist/hit-dense.js';

// Internal resource policy documented in stream-hit-contract.md. These
// constants are independently chosen from that policy, not imported from
// the implementation being checked. No wall-clock performance threshold.
const min=4096,budget=262144;
const ids=Uint32Array.from({length:budget},(_,i)=>i);
function attempt(cache,id,count,reader){
 cache.record(id,ids,0,count,0,reader);
 assert.equal(cache.get(id),undefined,'first scan must not build the refinement');
 cache.record(id,ids,0,count,0,reader);
 return cache.get(id);
}
function reader(uniform=false){
 let reads=0;
 return {get reads(){return reads;},geometryAt(i){
  reads++;
  return {kind:'point',x:uniform?0:i%1024,y:uniform?0:Math.floor(i/1024)};
 }};
}

test('dense refinements share the documented total ordinal budget and admit its exact boundary',()=>{
 const cache=new DenseCells(),large=reader();
 const first=attempt(cache,0,budget-min,large);
 assert.ok(first);assert.ok(large.reads>=budget-min);
 const tooLarge=reader();
 assert.equal(attempt(cache,1,min+1,tooLarge),undefined);
 assert.equal(tooLarge.reads,0,'budget must be enforced before reading geometry');
 const exact=reader(),second=attempt(cache,2,min,exact);
 assert.ok(second,'the remaining 4096 ordinals must fit exactly');
 assert.ok(exact.reads>=min);
 assert.equal(cache.get(0),first);assert.equal(cache.get(2),second);
 const full=reader();assert.equal(attempt(cache,3,min,full),undefined);
 assert.equal(full.reads,0);
 const saved=tooLarge.reads;cache.record(1,ids,0,min+1,0,tooLarge);
 assert.equal(tooLarge.reads,saved,'a rejected attempt is not retried');
});
test('a failed dense-cell build consumes an attempt, not the retained ordinal budget',()=>{
 const cache=new DenseCells(),uniform=reader(true);
 assert.equal(attempt(cache,0,min,uniform),undefined);
 assert.ok(uniform.reads>=min,'fixture must reach construction and reject a uniform cell');
 const exact=reader(),tree=attempt(cache,1,budget,exact);
 assert.ok(tree,'no retained ordinals should have been charged for the failed build');
 const rejected=reader();assert.equal(attempt(cache,2,min,rejected),undefined);
 assert.equal(rejected.reads,0);assert.equal(cache.get(1),tree);
 // The public traversal seam must still contain every member of an
 // admitted tree. Use an unpruned traversal and independently count IDs.
 const seen=new Uint8Array(budget);let visited=0;
 tree.visit(0,0,Number.MAX_VALUE,d=>d,id=>{
  assert.ok(Number.isInteger(id)&&id>=0&&id<budget);
  assert.equal(seen[id],0,'duplicate ordinal '+id);seen[id]=1;visited++;
  return Number.MAX_VALUE;
 });
 assert.equal(visited,budget);assert.ok(seen.every(v=>v===1));
});
