import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
if(!process.versions.node.startsWith('22.'))process.exit(0);
const root=process.cwd(),work=mkdtempSync(join(tmpdir(),'plotjs-bar-stream-')),cwd=join(work,'baseline');
const sha='e2e5015605626a4dd0ee3cbda046a50c8e206b39';let added=false;
try{
 execFileSync('git',['fetch','--depth=1','origin',sha],{stdio:'inherit'});
 execFileSync('git',['worktree','add','--detach',cwd,sha],{stdio:'inherit'});added=true;
 execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p','tsconfig.json'],{cwd,stdio:'inherit'});
 // Remove the new internal helper import for the baseline acceptance check.
 const test=readFileSync(join(root,'tests/stream-bar.test.mjs'),'utf8').replace("import {barHits} from '../dist/hit-storage.js';","const barHits=()=>{throw Error('Missing native Bar hit-range helper');};");
 writeFileSync(join(cwd,'tests/stream-bar.test.mjs'),test);
 const red=spawnSync(process.execPath,['--test','tests/stream-bar.test.mjs'],{cwd,encoding:'utf8'});
 assert.equal(red.status,1);
 assert.ok(red.stdout.includes('not ok 1 - overlay FIFO projects only new rectangles'));
 console.log('PLOTJS_BAR_RED '+JSON.stringify(red.stdout.split('\n').filter(l=>/^not ok |^# (?:tests|pass|fail) /.test(l))));
 const versions=[['alpha.40',join(cwd,'dist/index.js')],['alpha.41',resolve('dist/index.js')]];
 const cases=[];
 for(const n of [100000,1000000]){
  for(const mode of ['continuous','gaps','dense'])cases.push([n,mode,'hits']);
  cases.push([n,'gaps','no-hits']);
 }
 for(const [n,mode,hits] of cases)for(const [label,path] of versions){
  const output=execFileSync(process.execPath,['--expose-gc','benchmarks/stream-bar.mjs',String(n),mode,hits,path],{cwd:root,encoding:'utf8',timeout:120000});
  console.log('PLOTJS_BAR '+label+' '+output.trim());
 }
 for(const [label,path] of versions)for(const hits of ['hits','no-hits']){
  const output=execFileSync(process.execPath,['--expose-gc','benchmarks/native-columns.mjs','bar','100000',path,hits],{cwd:root,encoding:'utf8',timeout:120000});
  console.log('PLOTJS_BAR_FRESH '+label+' '+output.trim());
 }
}finally{
 if(added)execFileSync('git',['worktree','remove','--force',cwd],{stdio:'inherit'});
 rmSync(work,{recursive:true,force:true});
}
