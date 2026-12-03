import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,cpSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
if(!process.versions.node.startsWith('22.'))process.exit(0);
const root=process.cwd(),work=mkdtempSync(join(tmpdir(),'plotjs-bubble-compare-')),cwd=join(work,'baseline');
const sha='a7088260c43f3b5f33903e89e2573bb60fe4e137';let added=false;
try{
 execFileSync('git',['fetch','--depth=1','origin',sha],{stdio:'inherit'});
 execFileSync('git',['worktree','add','--detach',cwd,sha],{stdio:'inherit'});added=true;
 execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p','tsconfig.json'],{cwd,stdio:'inherit'});
 cpSync(join(root,'tests/bubble-cache.test.mjs'),join(cwd,'tests/bubble-cache.test.mjs'));
 const red=spawnSync(process.execPath,['--test','tests/bubble-cache.test.mjs'],{cwd,encoding:'utf8'});
 assert.equal(red.status,1,'immutable size-cache acceptance tests must fail against alpha.32');
 assert.ok(red.stdout.includes('not ok 1 - bubble size metadata scans an immutable source once'));
 console.log('PLOTJS_BUBBLE_BASELINE_RED '+JSON.stringify(red.stdout.split('\n').filter(l=>/^not ok |^# (?:tests|pass|fail) /.test(l))));
 const versions=[['alpha.32',join(cwd,'dist/index.js')],['alpha.33',resolve('dist/index.js')]];
 for(const n of [100000,1000000])for(const mode of ['reuse','resize','new-source']){
  for(const [label,path] of versions){
   const output=execFileSync(process.execPath,['--expose-gc','benchmarks/bubble-cache.mjs',String(n),mode,path],{cwd:root,encoding:'utf8',timeout:120000});
   console.log('PLOTJS_BUBBLE '+label+' '+output.trim());
  }
 }
}finally{
 if(added)execFileSync('git',['worktree','remove','--force',cwd],{stdio:'inherit'});
 rmSync(work,{recursive:true,force:true});
}
