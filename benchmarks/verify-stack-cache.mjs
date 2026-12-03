import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,cpSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
if(!process.versions.node.startsWith('22.'))process.exit(0);
const root=process.cwd(),work=mkdtempSync(join(tmpdir(),'plotjs-stack-cache-compare-')),cwd=join(work,'baseline');
const sha='7b16f9f4f30e87f199c46618ea12f25aea8fa294';let added=false;
try{
 execFileSync('git',['fetch','--depth=1','origin',sha],{stdio:'inherit'});
 execFileSync('git',['worktree','add','--detach',cwd,sha],{stdio:'inherit'});added=true;
 execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p','tsconfig.json'],{cwd,stdio:'inherit'});
 cpSync(join(root,'tests/stack-cache.test.mjs'),join(cwd,'tests/stack-cache.test.mjs'));
 const red=spawnSync(process.execPath,['--test','tests/stack-cache.test.mjs'],{cwd,encoding:'utf8'});
 assert.equal(red.status,1);
 assert.ok(red.stdout.includes('not ok 1 - unchanged immutable stack composition'));
 console.log('PLOTJS_STACK_CACHE_RED '+JSON.stringify(red.stdout.split('\n').filter(l=>/^not ok |^# (?:tests|pass|fail) /.test(l))));
 const versions=[['alpha.43',join(cwd,'dist/index.js')],['alpha.44',resolve('dist/index.js')]];
 const cases=[];
 for(const n of [100000,1000000]){
  for(const mode of ['reuse','resize','replace'])cases.push([n,mode,'hits']);
  cases.push([n,'reuse','no-hits']);
 }
 for(const [n,mode,hits] of cases)for(const [label,path] of versions){
  const output=execFileSync(process.execPath,['--expose-gc','benchmarks/stack-cache.mjs',String(n),mode,hits,path],{cwd:root,encoding:'utf8',timeout:120000});
  console.log('PLOTJS_STACK_CACHE '+label+' '+output.trim());
 }
}finally{
 if(added)execFileSync('git',['worktree','remove','--force',cwd],{stdio:'inherit'});
 rmSync(work,{recursive:true,force:true});
}
