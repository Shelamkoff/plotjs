import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assertBrowserLoadEvidence} from '../scripts/browser-load-evidence.mjs';

const request={backend:'canvas',kind:'bubble',count:100000,frames:12,cached:1,hits:0,viewport:1,probe:1,pathProbe:1,growth:1};
const timing={p50:1,p95:2};
function evidence(){return {backend:'canvas',kind:'bubble',count:100000,members:1,frames:12,batch:100,cached:true,hitTesting:false,orientation:'vertical',gaps:true,viewport:true,growth:true,finalRows:101700,
 operations:{fillRects:1},initialMs:5,snapshotMs:timing,updateAndFlushMs:timing,samples:{snapshots:12,updates:12,queries:0,changed:0,unchanged:0,phases:0},
 geometryParity:true,geometryMode:'as-rendered',queryOracle:false,outputParity:true,ownershipReleased:true};}
const check=(report,c=request)=>assertBrowserLoadEvidence(c,report);
test('complete growth evidence and large model-only hit workload are accepted',()=>{
 assert.doesNotThrow(()=>check(evidence()));
 const c={backend:'model',kind:'stacked',count:1000000,frames:5,cached:1,hits:1};
 const r={...evidence(),backend:'model',kind:'stacked',count:1000000,members:3,frames:5,hitTesting:true,viewport:false,geometryMode:'large-hit-disabled',queryOracle:true,queryMs:timing,
  samples:{snapshots:5,updates:5,queries:5,changed:0,unchanged:0,phases:0}};
 for(const field of ['growth','finalRows','operations','outputParity'])delete r[field];
 assert.doesNotThrow(()=>check(r,c));
});
test('a successful report must identify the requested workload and final growing data length',()=>{
 for(const [key,value] of [['backend','svg'],['kind','line'],['count',256],['members',3],['frames',3],['batch',1],['cached',false],['hitTesting',true],['orientation','horizontal'],['gaps',false],['viewport',false],['growth',false],['finalRows',100000]]){
  assert.throws(()=>check({...evidence(),[key]:value}),new RegExp(key));
 }
});
test('measured sample counts and meaningful timing values cannot be missing, shortened or nonfinite',()=>{
 for(const [key,value] of [['snapshots',0],['updates',11],['queries',12],['changed',1],['unchanged',1],['phases',1]])
  assert.throws(()=>check({...evidence(),samples:{...evidence().samples,[key]:value}}),new RegExp(key));
 for(const [key,value] of [['samples',undefined],['initialMs',null],['initialMs',-1],['snapshotMs',{p50:1,p95:NaN}],['updateAndFlushMs',{p50:3,p95:1}]])
  assert.throws(()=>check({...evidence(),[key]:value}),new RegExp(key));
});
test('a passing page status cannot replace parity, ownership or required operation evidence',()=>{
 for(const [key,value] of [['geometryParity',false],['geometryMode','large-hit-disabled'],['queryOracle',true],['outputParity',false],['ownershipReleased',false],['operations',undefined],['operations',{fillRects:-1}]])
  assert.throws(()=>check({...evidence(),[key]:value}),new RegExp(key));
});
test('mixed publications and SVG phase samples report their exact distinct counts',()=>{
 const mixed={...request,frames:5,mixed:1};delete mixed.growth;
 const r={...evidence(),frames:5,mixed:true,changedMs:timing,unchangedMs:timing,samples:{snapshots:5,updates:5,queries:0,changed:3,unchanged:2,phases:0}};delete r.growth;delete r.finalRows;
 assert.doesNotThrow(()=>check(r,mixed));
 assert.throws(()=>check({...r,samples:{...r.samples,changed:2,unchanged:3}},mixed),/changed/);
 const svg={backend:'svg',kind:'line',count:20000,frames:3,cached:1,hits:0,gaps:0,svgProbe:1,phases:1};
 const phaseReport={...evidence(),backend:'svg',kind:'line',count:20000,frames:3,gaps:false,viewport:false,domNodes:12,
  phases:Object.fromEntries(['serialize','model','nativeD','prepare','commit','layout','total'].map(k=>[k,timing])),samples:{snapshots:3,updates:3,queries:0,changed:0,unchanged:0,phases:3}};
 for(const field of ['growth','finalRows','operations'])delete phaseReport[field];
 assert.doesNotThrow(()=>check(phaseReport,svg));
 assert.throws(()=>check({...phaseReport,phases:{...phaseReport.phases,commit:undefined}},svg),/phases.commit/);
});
