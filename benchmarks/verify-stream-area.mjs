import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,cpSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
if(!process.versions.node.startsWith('22.'))process.exit(0);
const root=process.cwd(),work=mkdtempSync(join(tmpdir(),'plotjs-area-compare-')),cwd=join(work,'baseline');
const sha='2f17f2d8c9f802d20ef685f8ca78a8ffd9cdacfe';let added=false;
try{
 execFileSync('git',['fetch','--depth=1','origin',sha],{stdio:'inherit'});
 execFileSync('git',['worktree','add','--detach',cwd,sha],{stdio:'inherit'});added=true;
 execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p','tsconfig.json'],{cwd,stdio:'inherit'});
 cpSync(join(root,'tests/stream-area.test.mjs'),join(cwd,'tests/stream-area.test.mjs'));
 const red=spawnSync(process.execPath,['--test','tests/stream-area.test.mjs'],{cwd,encoding:'utf8'});
 assert.equal(red.status,1,'incremental area acceptance tests must fail against alpha.33');
 assert.ok(red.stdout.includes('not ok 1 - area FIFO copies retained contours'));
 console.log('PLOTJS_AREA_BASELINE_RED '+JSON.stringify(red.stdout.split('\n').filter(l=>/^not ok |^# (?:tests|pass|fail) /.test(l))));
 const versions=[['alpha.33',join(cwd,'dist/index.js')],['alpha.34',resolve('dist/index.js')]];
 for(const n of [100000,1000000])for(const mode of ['continuous','gaps'])for(const hits of ['hits','no-hits']){
  for(const [label,path] of versions){
   const output=execFileSync(process.execPath,['--expose-gc','benchmarks/stream-area.mjs',String(n),mode,hits,path],{cwd:root,encoding:'utf8',timeout:120000});
   console.log('PLOTJS_AREA '+label+' '+output.trim());
  }
 }
 for(const hits of ['hits','no-hits'])for(const [label,path] of versions){
  const output=execFileSync(process.execPath,['--expose-gc','benchmarks/native-columns.mjs','area','100000',path,hits],{cwd:root,encoding:'utf8',timeout:120000});
  console.log('PLOTJS_AREA_FRESH '+label+' '+output.trim());
 }
}finally{
 if(added)execFileSync('git',['worktree','remove','--force',cwd],{stdio:'inherit'});
 rmSync(work,{recursive:true,force:true});
}
