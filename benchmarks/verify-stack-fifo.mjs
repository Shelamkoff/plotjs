import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
if(!process.versions.node.startsWith('22.'))process.exit(0);
const root=process.cwd(),work=mkdtempSync(join(tmpdir(),'plotjs-stack-fifo-compare-')),cwd=join(work,'baseline');
const sha='656b2e654d7122bb91ef41086391abccea55af84';let added=false;
try{
 execFileSync('git',['fetch','--depth=1','origin',sha],{stdio:'inherit'});
 execFileSync('git',['worktree','add','--detach',cwd,sha],{stdio:'inherit'});added=true;
 execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p','tsconfig.json'],{cwd,stdio:'inherit'});
 const test=readFileSync(join(root,'tests/stack-fifo.test.mjs'),'utf8').replace("import {alignedStackOverlap} from '../dist/stack-alignment.js';","const alignedStackOverlap=()=>undefined;");
 writeFileSync(join(cwd,'tests/stack-fifo.test.mjs'),test);
 const red=spawnSync(process.execPath,['--test','tests/stack-fifo.test.mjs'],{cwd,encoding:'utf8'});
 assert.equal(red.status,1);
 assert.ok(red.stdout.includes('not ok 1 - synchronous aligned FIFO'));
 console.log('PLOTJS_STACK_FIFO_RED '+JSON.stringify(red.stdout.split('\n').filter(l=>/^not ok |^# (?:tests|pass|fail) /.test(l))));
 const versions=[['alpha.49',join(cwd,'dist/index.js')],['alpha.50',resolve('dist/index.js')]];
 const cases=[[100000,'continuous','hits'],[100000,'gaps','hits'],[100000,'fragmented','hits'],[100000,'async','hits'],[1000000,'continuous','hits'],[1000000,'gaps','hits'],[1000000,'fragmented','hits'],[1000000,'shared','no-hits']];
 for(const [n,mode,hits] of cases)for(const [label,path] of versions){
  const out=execFileSync(process.execPath,['--expose-gc','benchmarks/stack-fifo.mjs',String(n),mode,hits,path],{cwd:root,encoding:'utf8',timeout:240000,maxBuffer:4*1024*1024});
  console.log('PLOTJS_STACK_FIFO '+label+' '+out.trim());
 }
}finally{
 if(added)execFileSync('git',['worktree','remove','--force',cwd],{stdio:'inherit'});
 rmSync(work,{recursive:true,force:true});
}
