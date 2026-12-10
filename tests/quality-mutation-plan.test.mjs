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

test('catalogue and matrix validation accept the exact group limit and preserve frozen inputs',()=>{
 const ids=Object.freeze(Array.from({length:256},(_,i)=>'mutant-'+i));
 const groups=Object.freeze([...ids].reverse());
 const result=validateMutationPlan(ids,groups);
 assert.deepEqual(result,groups);assert.notEqual(result,groups);
 result.pop();assert.equal(groups.length,256);assert.equal(ids.length,256);
 const extra=[...ids,'mutant-256'];
 assert.throws(()=>validateMutationPlan(extra,extra),{message:'Invalid mutation matrix size'});
 assert.deepEqual(validateMutationPlan(extra,[extra.join(' ')]),[extra.join(' ')]);
});

test('invalid catalogue IDs and malformed groups cannot reach a scheduled mutation command',()=>{
 for(const id of ['','Uppercase','a--b','-a','a-','a b','a_b','a.b','a/b',1,null,undefined])
  assert.throws(()=>validateMutationPlan([id],['a']),{message:'Invalid mutation catalogue'});
 for(const ids of [null,undefined,'a',{0:'a',length:1}])
  assert.throws(()=>validateMutationPlan(ids,['a']),{message:'Invalid mutation catalogue'});
 for(const groups of [null,undefined,'a',{0:'a',length:1}])
  assert.throws(()=>validateMutationPlan(['a'],groups),{message:'Invalid mutation matrix size'});
 for(const group of ['a\tb','a\rb','a\nb','a  b','a; b','a|b','a$','A','a\u00a0b'])
  assert.throws(()=>validateMutationPlan(['a','b'],[group]),{message:'Invalid mutation group'});
 assert.throws(()=>validateMutationPlan(['a','b','c'],['b']),{message:'Unscheduled mutants: a, c'});
 assert.throws(()=>validateMutationPlan(['a','b'],['a a','b']),{message:'Duplicate scheduled mutant a'});
 assert.throws(()=>validateMutationPlan(['a','b'],['a','b b']),{message:'Duplicate scheduled mutant b'});
});
