import test from 'node:test';
import assert from 'node:assert/strict';
import {validateMutationPlan} from '../scripts/quality-mutation-plan.mjs';

test('release mutation plan requires every catalogue ID exactly once',()=>{
 const ids=['a','b','c'];
 const groups=['a b','c'];
 const result=validateMutationPlan(ids,groups);
 assert.deepEqual(result,groups);assert.notEqual(result,groups);
 assert.throws(()=>validateMutationPlan(ids,['a b']),/Unscheduled mutants: c/);
 assert.throws(()=>validateMutationPlan(ids,['a b','b c']),/Duplicate scheduled mutant b/);
 assert.throws(()=>validateMutationPlan(ids,['a b','c d']),/Unknown scheduled mutant d/);
 assert.throws(()=>validateMutationPlan(['a','a'],['a']),/Duplicate mutation catalogue ID/);
});
test('release mutation plan rejects empty or unsafe group definitions',()=>{
 for(const groups of [[],[''],['a  b'],[' a b'],['a b '],['a\nb'],['a;echo'],Array.from({length:257},()=> 'a')]){
  assert.throws(()=>validateMutationPlan(['a','b'],groups),/Invalid mutation/);
 }
 assert.throws(()=>validateMutationPlan([],['a']),/Invalid mutation catalogue/);
 assert.throws(()=>validateMutationPlan(['a$'],['a$']),/Invalid mutation catalogue/);
});
