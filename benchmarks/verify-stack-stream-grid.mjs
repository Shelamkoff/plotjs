import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,cpSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
if(!process.versions.node.startsWith('22.'))process.exit(0);
const root=process.cwd(),work=mkdtempSync(join(tmpdir(),'plotjs-stacked-grid-compare-')),cwd=join(work,'baseline');
const sha='e0b3948a932e1f9e87bf5f37d1aa6b6dc99d5b42';let added=false;
try{
 execFileSync('git',['fetch','--depth=1','origin',sha],{stdio:'inherit'});
 execFileSync('git',['worktree','add','--detach',cwd,sha],{stdio:'inherit'});added=true;
 execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p','tsconfig.json'],{cwd,stdio:'inherit'});
 cpSync(join(root,'tests/stack-stream-grid.test.mjs'),join(cwd,'tests/stack-stream-grid.test.mjs'));
 const red=spawnSync(process.execPath,['--test','tests/stack-stream-grid.test.mjs'],{cwd,encoding:'utf8'});
 assert.equal(red.status,1);
 assert.ok(red.stdout.includes('not ok 1 - synchronized stacked FIFO'));
 console.log('PLOTJS_STACK_GRID_RED '+JSON.stringify(red.stdout.split('\n').filter(l=>/^not ok |^# (?:tests|pass|fail) /.test(l))));
 const versions=[['alpha.50',join(cwd,'dist/index.js')],['alpha.51',resolve('dist/index.js')]];
 const cases=[[100000,'continuous','hits'],[100000,'gaps','hits'],[100000,'fragmented','hits'],[100000,'async','hits'],[1000000,'continuous','hits'],[1000000,'gaps','hits'],[1000000,'fragmented','hits'],[1000000,'shared','no-hits']];
 for(const [n,mode,hits] of cases)for(const [label,path] of versions){
  const out=execFileSync(process.execPath,['--expose-gc','benchmarks/stack-stream-grid.mjs',String(n),mode,hits,path],{cwd:root,encoding:'utf8',timeout:240000,maxBuffer:4*1024*1024});
  console.log('PLOTJS_STACK_GRID '+label+' '+out.trim());
 }
}finally{
 if(added)execFileSync('git',['worktree','remove','--force',cwd],{stdio:'inherit'});
 rmSync(work,{recursive:true,force:true});
}
