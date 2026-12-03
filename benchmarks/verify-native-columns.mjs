import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,cpSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
if(!process.versions.node.startsWith('22.'))process.exit(0);
const root=process.cwd(),work=mkdtempSync(join(tmpdir(),'plotjs-native-compare-'));
const baseline={'alpha.25':'d0a6e847f345040715e897ccf8fda37d224eb0fa','alpha.26':'c10a08aacb789b649b5911a012863f7ccbc2d8db'};
const dirs=[];
try{
 for(const [label,sha] of Object.entries(baseline)){
  const cwd=join(work,label);execFileSync('git',['fetch','--depth=1','origin',sha],{stdio:'inherit'});
  execFileSync('git',['worktree','add','--detach',cwd,sha],{stdio:'inherit'});dirs.push(cwd);
  execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p','tsconfig.json'],{cwd,stdio:'inherit'});
  if(label==='alpha.26'){
   cpSync(join(root,'tests/scalar-columnar.test.mjs'),join(cwd,'tests/scalar-columnar.test.mjs'));
   const red=spawnSync(process.execPath,['--test','tests/scalar-columnar.test.mjs'],{cwd,encoding:'utf8'});
   assert.equal(red.status,1,'allocation acceptance tests must fail against alpha.26');
   const failures=red.stdout.split('\n').filter(l=>/^not ok |^# (?:tests|pass|fail) /.test(l));
   console.log('PLOTJS_BASELINE_RED '+JSON.stringify(failures));
   assert.ok(red.stdout.includes('Unexpected columnar row materialization'));
  }
 }
 const versions=[['alpha.25',join(work,'alpha.25/dist/index.js')],['alpha.26',join(work,'alpha.26/dist/index.js')],['alpha.27',resolve('dist/index.js')]];
 const cases=[['scatter',10000],['scatter',100000],['step-line',100000],['bar',100000],['bubble',100000],['grouped',100000],['stacked',100000],['scatter',1000000]];
 for(const [kind,n] of cases){
  for(const [label,path] of versions){
   const output=execFileSync(process.execPath,['--expose-gc','benchmarks/native-columns.mjs',kind,String(n),path,'hits'],{cwd:root,encoding:'utf8',timeout:120000});
   console.log('PLOTJS_BENCH '+label+' '+output.trim());
  }
 }
 for(const kind of ['scatter','step-line','bar','bubble','grouped','stacked']){
  for(const [label,path] of versions.slice(1)){
   const output=execFileSync(process.execPath,['--expose-gc','benchmarks/native-columns.mjs',kind,'100000',path,'no-hits'],{cwd:root,encoding:'utf8',timeout:120000});
   console.log('PLOTJS_BENCH '+label+' '+output.trim());
  }
 }
}finally{
 for(const cwd of dirs)execFileSync('git',['worktree','remove','--force',cwd],{stdio:'inherit'});
 rmSync(work,{recursive:true,force:true});
}
