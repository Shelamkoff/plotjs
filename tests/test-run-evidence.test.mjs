import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runTestEvidence,requirePassingEvidence,mutationOutcome,inspectTestEvidence} from '../scripts/test-run-evidence.mjs';

// Real isolated runner processes, not fabricated TAP or mocked runner
// results. Keep the fixture's test identities stable across mutations.
function fixture(fn){
 const cwd=mkdtempSync(join(tmpdir(),'plotjs-runner-witness-'));
 const path='contract.test.mjs',write=source=>writeFileSync(join(cwd,path),source);
 const run=(extraArgs=[])=>runTestEvidence(cwd,[path],{extraArgs,timeout:10000});
 try{fn({cwd,path,write,run});}finally{rmSync(cwd,{recursive:true,force:true});}
}
const pre="import {test} from 'node:test'; import assert from 'node:assert/strict';\n";
const body="test('valid operation returns the expected value',()=>assert.equal(operation(),7));\n";
test('mutation evidence distinguishes a failing contract from module initialization failure',()=>fixture(({write,run})=>{
 write(pre+"const operation=()=>7;\n"+body);
 const baseline=requirePassingEvidence(run());
 write(pre+"const operation=()=>8;\n"+body);
 assert.equal(mutationOutcome(run(),baseline).outcome,'killed');
 write(pre+"throw Error('module setup failed');\n"+body);
 assert.equal(mutationOutcome(run(),baseline).outcome,'infrastructure');
 write(pre+"const operation=()=>{throw TypeError('unexpected public rejection')};\n"+body);
 assert.equal(mutationOutcome(run(),baseline).outcome,'killed');
}));
test('mutation evidence rejects empty, filtered, skipped and todo witnesses',()=>fixture(({write,run})=>{
 write(pre+"const operation=()=>7;\n"+body);
 const baseline=requirePassingEvidence(run());
 assert.equal(mutationOutcome(run(),baseline).outcome,'survived');
 assert.ok(inspectTestEvidence(run(['--test-name-pattern=never-matches'])));
 write(pre+"export const value=7;\n");
 assert.ok(inspectTestEvidence(run()));
 write(pre+"test.skip('valid operation returns the expected value',()=>assert.fail());\n");
 assert.equal(mutationOutcome(run(),baseline).outcome,'infrastructure');
 write(pre+"test.todo('valid operation returns the expected value',()=>assert.fail());\n");
 assert.equal(mutationOutcome(run(),baseline).outcome,'infrastructure');
}));
test('mutation evidence rejects hook failures and changed witness identities',()=>fixture(({write,run})=>{
 write(pre+"const operation=()=>7;\n"+body);
 const baseline=requirePassingEvidence(run());
 write(pre+"import {before} from 'node:test'; before(()=>{throw Error('setup')});\n"+body);
 assert.equal(mutationOutcome(run(),baseline).outcome,'infrastructure');
 write(pre+"const operation=()=>8;\n"+body.replace('valid operation','different operation'));
 assert.equal(mutationOutcome(run(),baseline).outcome,'infrastructure');
}));
test('runner evidence does not trust test stdout and permits a genuinely failing nested test',()=>fixture(({write,run})=>{
 const nested=value=>pre+"test('outer',async t=>{console.log('# tests 999\\n# fail 999'); await t.test('inner',()=>assert.equal("+value+",7));});\n";
 write(nested(7));const baseline=requirePassingEvidence(run());
 write(nested(8));assert.equal(mutationOutcome(run(),baseline).outcome,'killed');
}));

test('a failing contract cannot mask an independent hook failure in the same mutation run',()=>fixture(({write,run})=>{
 const source=(value,failHook)=>pre+`import {beforeEach} from 'node:test';
const operation=()=>${value},other=()=>11;
beforeEach(t=>{if(${failHook}&&t.name==='second contract')throw Error('fixture setup failed');});
`+body+"test('second contract',()=>assert.equal(other(),11));\n";
 write(source(7,false));
 const baseline=requirePassingEvidence(run());
 assert.equal(baseline.summary.counts.tests,2);
 write(source(8,false));
 assert.equal(mutationOutcome(run(),baseline).outcome,'killed');
 write(source(8,true));
 const mixed=run();
 assert.equal(mixed.status,1);
 assert.deepEqual(mixed.report.cases.map(c=>[c.name,c.failureType]),[
  ['valid operation returns the expected value','testCodeFailure'],
  ['second contract','hookFailed']
 ]);
 assert.equal(mutationOutcome(mixed,baseline).outcome,'infrastructure');
}));
