import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
if(!process.versions.node.startsWith('22.'))process.exit(0);
const root=process.cwd(),work=mkdtempSync(join(tmpdir(),'plotjs-fragmented-stack-')),cwd=join(work,'baseline');
const sha='072738299bb1f548cf900098000948ce75a2d424';let added=false;
try{
 execFileSync('git',['fetch','--depth=1','origin',sha],{stdio:'inherit'});
 execFileSync('git',['worktree','add','--detach',cwd,sha],{stdio:'inherit'});added=true;
 execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p','tsconfig.json'],{cwd,stdio:'inherit'});
 const path='tests/fragmented-stack-stream.test.mjs';
 const test=readFileSync(join(root,path),'utf8').replace("import {MaskedBarHitRange} from '../dist/hit-storage.js';","class MaskedBarHitRange {}");
 writeFileSync(join(cwd,path),test);
 const red=spawnSync(process.execPath,['--test',path],{cwd,encoding:'utf8'});
 assert.equal(red.status,1);assert.ok(red.stdout.includes('not ok 2 - fragmented synchronized stacks'));
 console.log('PLOTJS_FRAGMENTED_RED '+JSON.stringify(red.stdout.split('\n').filter(l=>/^not ok |^# (?:tests|pass|fail) /.test(l))));
 const versions=[['alpha.54',join(cwd,'dist/index.js')],['alpha.55',resolve('dist/index.js')]];
 const cases=[[100000,'fragmented','hits'],[1000000,'fragmented','hits'],[1000000,'fragmented','no-hits'],[1000000,'gaps','hits'],[1000000,'shared','no-hits']];
 for(const [n,mode,hits] of cases)for(const [label,path] of versions){
  const out=execFileSync(process.execPath,['--expose-gc','benchmarks/stack-stream-grid.mjs',String(n),mode,hits,path],{cwd:root,encoding:'utf8',timeout:240000,maxBuffer:4*1024*1024});
  console.log('PLOTJS_FRAGMENTED_STACK '+label+' '+out.trim());
 }
}finally{
 if(added)execFileSync('git',['worktree','remove','--force',cwd],{stdio:'inherit'});
 rmSync(work,{recursive:true,force:true});
}
