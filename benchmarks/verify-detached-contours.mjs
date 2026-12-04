import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,cpSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
if(!process.versions.node.startsWith('22.'))process.exit(0);
const root=process.cwd(),work=mkdtempSync(join(tmpdir(),'plotjs-detached-contour-compare-')),cwd=join(work,'baseline');
const sha='b9dd3df4c350765dce67c4caabd442140aa9d194';let added=false;
try{
 execFileSync('git',['fetch','--depth=1','origin',sha],{stdio:'inherit'});
 execFileSync('git',['worktree','add','--detach',cwd,sha],{stdio:'inherit'});added=true;
 execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p','tsconfig.json'],{cwd,stdio:'inherit'});
 cpSync(join(root,'tests/detached-contour-seed.test.mjs'),join(cwd,'tests/detached-contour-seed.test.mjs'));
 const red=spawnSync(process.execPath,['--test','tests/detached-contour-seed.test.mjs'],{cwd,encoding:'utf8'});
 assert.equal(red.status,1);
 assert.ok(red.stdout.includes('not ok 1 - large contours carry'));
 console.log('PLOTJS_CONTOUR_RED '+JSON.stringify(red.stdout.split('\n').filter(l=>/^not ok |^# (?:tests|pass|fail) /.test(l))));
 const versions=[['alpha.48',join(cwd,'dist/index.js')],['alpha.49',resolve('dist/index.js')]];
 const run=(script,args,path)=>execFileSync(process.execPath,['--expose-gc','benchmarks/'+script,...args,path],{cwd:root,encoding:'utf8',timeout:180000,maxBuffer:4*1024*1024}).trim();
 for(const kind of ['line','step-line','area'])for(const n of [100000,1000000])for(const shape of ['continuous','gaps'])for(const [label,path] of versions){
  console.log('PLOTJS_CONTOUR_MEMORY '+label+' '+run('contour-memory.mjs',[kind,String(n),'lazy',shape],path));
 }
 for(const kind of ['line','step-line','area'])for(const [label,path] of versions){
  console.log('PLOTJS_CONTOUR_MEMORY '+label+' '+run('contour-memory.mjs',[kind,'1000000','each','gaps'],path));
  for(const shape of ['continuous','gaps','dense'])console.log('PLOTJS_CONTOUR_SPEED '+label+' '+run('stream-grid.mjs',[kind,'1000000',shape],path));
 }
}finally{
 if(added)execFileSync('git',['worktree','remove','--force',cwd],{stdio:'inherit'});
 rmSync(work,{recursive:true,force:true});
}
