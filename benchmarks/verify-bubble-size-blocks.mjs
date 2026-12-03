import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,cpSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
if(!process.versions.node.startsWith('22.'))process.exit(0);
const root=process.cwd(),work=mkdtempSync(join(tmpdir(),'plotjs-bubble-size-compare-')),cwd=join(work,'baseline');
const sha='7bfc59b580b43ab4919e94fdcd17ea7951025a68';let added=false;
try{
 execFileSync('git',['fetch','--depth=1','origin',sha],{stdio:'inherit'});
 execFileSync('git',['worktree','add','--detach',cwd,sha],{stdio:'inherit'});added=true;
 execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p','tsconfig.json'],{cwd,stdio:'inherit'});
 cpSync(join(root,'tests/bubble-size-stream.test.mjs'),join(cwd,'tests/bubble-size-stream.test.mjs'));
 const red=spawnSync(process.execPath,['--test','tests/bubble-size-stream.test.mjs'],{cwd,encoding:'utf8'});
 assert.equal(red.status,1,'incremental size acceptance tests must fail against alpha.36');
 assert.ok(red.stdout.includes('not ok 1 - native bubble measurement rescans'));
 console.log('PLOTJS_SIZE_RED '+JSON.stringify(red.stdout.split('\n').filter(l=>/^not ok |^# (?:tests|pass|fail) /.test(l))));
 const versions=[['alpha.36',join(cwd,'dist/index.js')],['alpha.37',resolve('dist/index.js')]];
 for(const n of [100000,1000000])for(const mode of ['continuous','gaps','auto'])for(const [label,path] of versions){
  const output=execFileSync(process.execPath,['--expose-gc','benchmarks/bubble-size-stream.mjs',String(n),mode,path],{cwd:root,encoding:'utf8',timeout:120000});
  console.log('PLOTJS_SIZE '+label+' '+output.trim());
 }
 for(const [label,path] of versions){
  const output=execFileSync(process.execPath,['--expose-gc','benchmarks/native-columns.mjs','bubble','100000',path,'hits'],{cwd:root,encoding:'utf8',timeout:120000});
  console.log('PLOTJS_SIZE_FRESH '+label+' '+output.trim());
 }
}finally{
 if(added)execFileSync('git',['worktree','remove','--force',cwd],{stdio:'inherit'});
 rmSync(work,{recursive:true,force:true});
}
