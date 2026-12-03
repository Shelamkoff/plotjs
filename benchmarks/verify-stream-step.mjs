import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,cpSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
if(!process.versions.node.startsWith('22.'))process.exit(0);
const root=process.cwd(),work=mkdtempSync(join(tmpdir(),'plotjs-step-compare-')),cwd=join(work,'baseline');
const sha='d10941766e8386b86d8ae1b7e1bc45fcdd7f415e';
let added=false;
try{
 execFileSync('git',['fetch','--depth=1','origin',sha],{stdio:'inherit'});
 execFileSync('git',['worktree','add','--detach',cwd,sha],{stdio:'inherit'});added=true;
 execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p','tsconfig.json'],{cwd,stdio:'inherit'});
 cpSync(join(root,'tests/stream-step.test.mjs'),join(cwd,'tests/stream-step.test.mjs'));
 const red=spawnSync(process.execPath,['--test','tests/stream-step.test.mjs'],{cwd,encoding:'utf8'});
 assert.equal(red.status,1,'incremental step acceptance tests must fail against alpha.31');
 assert.ok(red.stdout.includes('not ok 1 - step FIFO projects only new vertices'));
 console.log('PLOTJS_STEP_BASELINE_RED '+JSON.stringify(red.stdout.split('\n').filter(l=>/^not ok |^# (?:tests|pass|fail) /.test(l))));
 const versions=[['alpha.31',join(cwd,'dist/index.js')],['alpha.32',resolve('dist/index.js')]];
 const cases=[];
 for(const n of [100000,1000000])for(const mode of ['continuous','gaps'])for(const step of ['before','after','middle'])cases.push([n,mode,step,'hits']);
 cases.push([100000,'gaps','middle','no-hits'],[1000000,'continuous','middle','no-hits']);
 for(const [n,mode,step,hits] of cases){
  for(const [label,path] of versions){
   const output=execFileSync(process.execPath,['--expose-gc','benchmarks/stream-step.mjs',String(n),mode,step,hits,path],{cwd:root,encoding:'utf8',timeout:120000});
   console.log('PLOTJS_STEP '+label+' '+output.trim());
  }
 }
 for(const hits of ['hits','no-hits'])for(const [label,path] of versions){
  const output=execFileSync(process.execPath,['--expose-gc','benchmarks/native-columns.mjs','step-line','100000',path,hits],{cwd:root,encoding:'utf8',timeout:120000});
  console.log('PLOTJS_STEP_FRESH '+label+' '+output.trim());
 }
}finally{
 if(added)execFileSync('git',['worktree','remove','--force',cwd],{stdio:'inherit'});
 rmSync(work,{recursive:true,force:true});
}
