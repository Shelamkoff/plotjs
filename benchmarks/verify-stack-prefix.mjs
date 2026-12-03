import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,cpSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
if(!process.versions.node.startsWith('22.'))process.exit(0);
const root=process.cwd(),work=mkdtempSync(join(tmpdir(),'plotjs-prefix-compare-')),cwd=join(work,'baseline');
const sha='50bacda591799ec6a22f73072c1bf58e35acdbd5';let added=false;
try{
 execFileSync('git',['fetch','--depth=1','origin',sha],{stdio:'inherit'});
 execFileSync('git',['worktree','add','--detach',cwd,sha],{stdio:'inherit'});added=true;
 execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p','tsconfig.json'],{cwd,stdio:'inherit'});
 cpSync(join(root,'tests/stack-prefix.test.mjs'),join(cwd,'tests/stack-prefix.test.mjs'));
 const red=spawnSync(process.execPath,['--test','tests/stack-prefix.test.mjs'],{cwd,encoding:'utf8'});
 assert.equal(red.status,1);
 assert.ok(red.stdout.includes('not ok 1 - removing a trailing stack member'));
 assert.ok(red.stdout.includes('not ok 3 - small changed suffix'));
 console.log('PLOTJS_PREFIX_RED '+JSON.stringify(red.stdout.split('\n').filter(l=>/^not ok |^# (?:tests|pass|fail) /.test(l))));
 const versions=[['alpha.45',join(cwd,'dist/index.js')],['alpha.46',resolve('dist/index.js')]];
 const cases=[];
 for(const n of [100000,1000000]){
  for(const mode of ['small-tail','tail','unordered-tail','head','truncate'])cases.push([n,mode,'hits']);
  cases.push([n,'small-tail','no-hits']);
 }
 for(const [n,mode,hits] of cases)for(const [label,path] of versions){
  const output=execFileSync(process.execPath,['--expose-gc','benchmarks/stack-prefix.mjs',String(n),mode,hits,path],{cwd:root,encoding:'utf8',timeout:120000});
  console.log('PLOTJS_PREFIX '+label+' '+output.trim());
 }
}finally{
 if(added)execFileSync('git',['worktree','remove','--force',cwd],{stdio:'inherit'});
 rmSync(work,{recursive:true,force:true});
}
