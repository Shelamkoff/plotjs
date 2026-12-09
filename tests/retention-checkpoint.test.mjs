import test from 'node:test';
import assert from 'node:assert/strict';
import {assertRetention,collectCheckpoint,RetentionMismatch,RETENTION_ATTEMPTS} from '../scripts/retention-checkpoint.mjs';

test('ownership checkpoint retries delayed collection without relaxing exact membership',async()=>{
 const current={},old={};
 let collections=0;
 const retries=[];
 const result=await collectCheckpoint(async()=>{collections++;await new Promise(r=>setImmediate(r));},
  ()=>{assertRetention('frame','sources',collections===1?[current,old]:[current],[current]);return 'exact';},
  (error,attempt)=>retries.push({attempt,expected:error.expected,actual:error.actual,group:error.group}));
 assert.deepEqual(result,{value:'exact',attempts:2});assert.equal(collections,2);
 assert.deepEqual(retries,[{attempt:1,expected:1,actual:2,group:'sources'}]);
});
test('ownership checkpoint fails permanently retained objects and incorrect identity at the fixed bound',async()=>{
 for(const expected of [[],[{}]]){
  const retained={};let collections=0,checks=0,retries=0;
  await assert.rejects(collectCheckpoint(async()=>{collections++;},
   ()=>{checks++;assertRetention('destroyed','sources',[retained],expected);},
   ()=>{retries++;}),error=>error instanceof RetentionMismatch&&error.actual===1&&error.identityMismatch);
  assert.equal(collections,RETENTION_ATTEMPTS);assert.equal(checks,RETENTION_ATTEMPTS);assert.equal(retries,RETENTION_ATTEMPTS-1);
 }
});
test('functional and collection failures never retry or become successful observations',async()=>{
 let collections=0,checks=0,retries=0;
 const original=new Error('cache admission failure');
 await assert.rejects(collectCheckpoint(async()=>{collections++;},()=>{checks++;throw original;},()=>{retries++;}),error=>error===original);
 assert.equal(collections,1);assert.equal(checks,1);assert.equal(retries,0);
 await assert.rejects(collectCheckpoint(async()=>{throw original;},()=>{checks++;},()=>{retries++;}),error=>error===original);
 assert.equal(checks,1);assert.equal(retries,0);
});

test('equal counts with duplicated or substituted live identities cannot satisfy an ownership checkpoint',()=>{
 const a={},b={},foreign={};
 const mismatch=error=>error instanceof RetentionMismatch&&error.expected===2&&error.actual===2&&error.identityMismatch;
 for(const actual of [[a,a],[b,b],[a,foreign],[a,,]])assert.throws(()=>assertRetention('frame','sources',actual,[a,b]),mismatch);
 assert.doesNotThrow(()=>assertRetention('frame','sources',[b,a],[a,b,undefined,a]));
 assert.doesNotThrow(()=>assertRetention('frame','sources',[],[undefined]));
});
test('an equal-count identity mismatch cannot be retried beyond three collections',async()=>{
 const a={},b={};let collections=0,checks=0;const retries=[];
 await assert.rejects(collectCheckpoint(async()=>{collections++;},()=>{
  checks++;assertRetention('frame','sources',[a,a],[a,b]);
 },(error,attempt)=>retries.push([error.identityMismatch,attempt])),
 error=>error instanceof RetentionMismatch&&error.identityMismatch);
 assert.equal(collections,3);assert.equal(checks,3);assert.deepEqual(retries,[[true,1],[true,2]]);
});
