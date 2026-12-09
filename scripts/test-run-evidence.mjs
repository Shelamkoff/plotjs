import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {resolve,relative,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
const reporter=fileURLToPath(new URL('./test-run-reporter.mjs',import.meta.url));
const normal=(cwd,file)=>relative(cwd,resolve(cwd,file)).split(sep).join('/');
const identity=c=>JSON.stringify([c.file,c.name,c.line,c.column,c.nesting,c.kind]);
const ordered=cases=>cases.map(identity).sort();
const same=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);

/** Run the real Node test runner in a separate process. A nested test
 * subprocess must not inherit Node's worker-only recursion marker. */
export function runTestEvidence(cwd,paths,{timeout=180000,concurrency=1,extraArgs=[]}={}){
 const env={...process.env,FORCE_COLOR:'0'};
 delete env.NODE_TEST_CONTEXT;
 const result=spawnSync(process.execPath,['--test','--test-concurrency='+concurrency,'--test-reporter='+reporter,...extraArgs,...paths],{
  cwd,env,encoding:'utf8',timeout,maxBuffer:16*1024*1024
 });
 let report;
 try{report=JSON.parse(result.stdout??'');}catch{}
 return {status:result.status,signal:result.signal,error:result.error,report,stderr:result.stderr??'',expected:paths.map(p=>normal(cwd,p))};
}
function summaryValid(s){
 if(!s||typeof s.success!=='boolean'||!s.counts)return false;
 const c=s.counts;
 return ['tests','passed','failed','cancelled','skipped','todo','suites'].every(k=>Number.isSafeInteger(c[k])&&c[k]>=0)&&
  c.tests>0&&c.tests===c.passed+c.failed+c.cancelled+c.skipped+c.todo&&
  c.cancelled===0&&c.skipped===0&&c.todo===0&&s.success===(c.failed===0);
}
export function inspectTestEvidence(result){
 if(result.error||result.signal||![0,1].includes(result.status))return 'test process failed';
 const r=result.report;
 if(!r||r.globalSummaries!==1||!summaryValid(r.summary))return 'missing, empty, skipped, cancelled or invalid test summary';
 if((result.status===0)!==r.summary.success)return 'exit status disagrees with summary';
 const expected=[...result.expected].sort();
 if(expected.length===0||new Set(expected).size!==expected.length)return 'invalid test selection';
 if(!same(r.files.map(f=>f.file).sort(),expected)||r.files.some(f=>!summaryValid(f)))return 'a requested file did not complete its real test suite';
 if(r.cases.some(c=>!expected.includes(c.file)||c.skip||c.todo||!['test','suite'].includes(c.kind)))return 'unexpected or disabled test event';
 for(const f of r.files){
  const cases=r.cases.filter(c=>c.file===f.file),tests=cases.filter(c=>c.kind==='test');
  if(tests.length!==f.counts.tests||cases.length!==f.counts.tests+f.counts.suites||
    tests.filter(c=>c.status==='pass').length!==f.counts.passed||
    tests.filter(c=>c.status==='fail').length!==f.counts.failed)return 'test events disagree with file summary';
 }
 for(const field of ['tests','passed','failed','cancelled','skipped','todo','suites']){
  if(r.files.reduce((n,f)=>n+f.counts[field],0)!==r.summary.counts[field])return 'file summaries disagree with total';
 }
 if(r.cases.some(c=>c.status==='fail'&&!['testCodeFailure','subtestsFailed'].includes(c.failureType)))return 'test hook, cancellation or other runner failure';
 return undefined;
}
function failureEvidence(result){
 const r=result.report;
 return JSON.stringify({status:result.status,signal:result.signal,error:result.error?.message,summary:r?.summary,
  incompleteFiles:result.expected.filter(p=>!r?.files.some(f=>f.file===p&&f.success)),
  failures:r?.cases.filter(c=>c.status==='fail'||c.skip||c.todo),
  diagnostics:r?.diagnostics,stderr:result.stderr},null,2);
}
export function requirePassingEvidence(result){
 const problem=inspectTestEvidence(result);
 if(problem)assert.fail(problem+'\n'+failureEvidence(result));
 if(result.status!==0)assert.fail('Test baseline failed:\n'+failureEvidence(result));
 return result.report;
}
export function mutationOutcome(result,baseline){
 const problem=inspectTestEvidence(result);
 if(problem)return {outcome:'infrastructure',reason:problem};
 // The union baseline was run once, but each mutant must execute
 // exactly the same named test identities in its chosen witness files.
 const expected=baseline.cases.filter(c=>result.expected.includes(c.file));
 const actual=result.report.cases;
 if(!same(ordered(expected),ordered(actual)))return {outcome:'infrastructure',reason:'witness identities changed'};
 if(result.status===0)return {outcome:'survived'};
 if(!actual.some(c=>c.status==='fail'&&c.failureType==='testCodeFailure'))return {outcome:'infrastructure',reason:'no failing test body'};
 return {outcome:'killed'};
}
