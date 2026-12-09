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
