import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assertBrowserRetention} from '../scripts/browser-retention-evidence.mjs';

// Small complete report for two 60-frame batches and two lifecycle
// batches of eight. These are literal evidence counts, not a call to
// the verifier's own schedule or counter formulas. SVG nodes can remain
// alive during active use if the retained renderer still needs them.
const plan={frames:120,interval:60,churn:16};
function evidence(backend='svg'){
 const empty={stage:'empty',completed:0,oracleChecks:0,ownershipChecks:0,liveDomNodes:0,
  oldSourceRefs:0,oldSourcesAlive:0,oldNodeRefs:0,oldNodesAlive:0,
  destroyedSourceRefs:0,destroyedSourcesAlive:0,destroyedTargetRefs:0,destroyedTargetsAlive:0,retainedDestroyedHandles:0};
 const first={...empty,stage:'frame-60',completed:60,oracleChecks:2,liveDomNodes:37,oldSourceRefs:4,oldNodeRefs:backend==='svg'?4:0};
 const second={...first,stage:'frame-120',completed:120,oracleChecks:3,oldSourceRefs:7,oldNodeRefs:backend==='svg'?7:0,oldNodesAlive:backend==='svg'?1:0};
 const destroyed={...second,stage:'destroyed',ownershipChecks:1,liveDomNodes:0,oldNodesAlive:0,destroyedSourceRefs:1,destroyedTargetRefs:2,retainedDestroyedHandles:3};
 return [empty,first,second,destroyed,
  {...destroyed,stage:'churn-8',ownershipChecks:9,destroyedSourceRefs:9,destroyedTargetRefs:18,retainedDestroyedHandles:43},
  {...destroyed,stage:'churn-16',ownershipChecks:17,destroyedSourceRefs:17,destroyedTargetRefs:34,retainedDestroyedHandles:83}];
}
const verify=(report,backend='svg')=>assertBrowserRetention(report,{...plan,backend});
test('complete Canvas and SVG evidence is accepted without requiring active retained SVG nodes to disappear',()=>{
 for(const backend of ['canvas','svg'])assert.doesNotThrow(()=>verify(evidence(backend),backend));
});
test('zero survivors cannot pass when WeakRef registration or retained destroyed handles are missing',()=>{
 for(const key of ['oldSourceRefs','oldNodeRefs','destroyedSourceRefs','destroyedTargetRefs','retainedDestroyedHandles']){
  const report=evidence().map(row=>({...row,[key]:0,...(key==='oldNodeRefs'?{oldNodesAlive:0}:{})}));
  assert.throws(()=>verify(report),new RegExp(key));
 }
});
test('missing, duplicated, reordered or miscounted checkpoints cannot pass with valid final totals',()=>{
 const cases=[r=>r.splice(1,1),r=>r.splice(2,0,{...r[1]}),r=>[r[1],r[0]]=[r[0],r[1]],r=>r[1].completed=59,r=>r[2].oracleChecks=2,r=>r[4].ownershipChecks=8];
 for(const change of cases){const report=evidence();change(report);assert.throws(()=>verify(report),assert.AssertionError);}
});
test('active and destroyed DOM, survivors and count validity remain mandatory',()=>{
 for(const [index,key,value] of [[1,'oldSourcesAlive',1],[5,'destroyedTargetsAlive',1],[5,'oldNodesAlive',1],
  [1,'liveDomNodes',0],[2,'liveDomNodes',38],[3,'liveDomNodes',1],[2,'oldNodesAlive',8],[1,'oldNodesAlive',-1],
  [2,'oldNodeRefs',NaN],[4,'destroyedSourcesAlive',undefined]]){
  const report=evidence();if(index===1&&key==='liveDomNodes')report[2].liveDomNodes=0;
  report[index][key]=value;assert.throws(()=>verify(report),assert.AssertionError);
 }
});
