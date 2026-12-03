import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,cpSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
if(!process.versions.node.startsWith('22.'))process.exit(0);
const root=process.cwd(),work=mkdtempSync(join(tmpdir(),'plotjs-bubble-stream-compare-')),cwd=join(work,'baseline');
const sha='914e371de61265be1b7784e89fc3c90e96e7a314';let added=false;
try{
 execFileSync('git',['fetch','--depth=1','origin',sha],{stdio:'inherit'});
 execFileSync('git',['worktree','add','--detach',cwd,sha],{stdio:'inherit'});added=true;
 execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p','tsconfig.json'],{cwd,stdio:'inherit'});
 cpSync(join(root,'tests/stream-bubble.test.mjs'),join(cwd,'tests/stream-bubble.test.mjs'));
 const red=spawnSync(process.execPath,['--test','tests/stream-bubble.test.mjs'],{cwd,encoding:'utf8'});
 assert.equal(red.status,1,'incremental Bubble acceptance tests must fail against alpha.34');
 assert.ok(red.stdout.includes('not ok 1 - bubble FIFO projects only new visible disks'));
 console.log('PLOTJS_BUBBLE_STREAM_RED '+JSON.stringify(red.stdout.split('\n').filter(l=>/^not ok |^# (?:tests|pass|fail) /.test(l))));
 const versions=[['alpha.34',join(cwd,'dist/index.js')],['alpha.35',resolve('dist/index.js')]];
 const cases=[];
 for(const n of [100000,1000000])for(const mode of ['continuous','gaps','dense'])cases.push([n,mode,'hits']);
 cases.push([100000,'gaps','no-hits'],[1000000,'gaps','no-hits']);
 for(const [n,mode,hits] of cases){
  for(const [label,path] of versions){
   const output=execFileSync(process.execPath,['--expose-gc','benchmarks/stream-bubble.mjs',String(n),mode,hits,path],{cwd:root,encoding:'utf8',timeout:120000});
   console.log('PLOTJS_BUBBLE_STREAM '+label+' '+output.trim());
  }
 }
 for(const hits of ['hits','no-hits'])for(const [label,path] of versions){
  const output=execFileSync(process.execPath,['--expose-gc','benchmarks/native-columns.mjs','bubble','100000',path,hits],{cwd:root,encoding:'utf8',timeout:120000});
  console.log('PLOTJS_BUBBLE_FRESH '+label+' '+output.trim());
 }
}finally{
 if(added)execFileSync('git',['worktree','remove','--force',cwd],{stdio:'inherit'});
 rmSync(work,{recursive:true,force:true});
}
