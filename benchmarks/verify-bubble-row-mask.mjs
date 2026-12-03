import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
if(!process.versions.node.startsWith('22.'))process.exit(0);
const root=process.cwd(),work=mkdtempSync(join(tmpdir(),'plotjs-mask-compare-')),cwd=join(work,'baseline');
const sha='3fa0cba82797a54160d0bc78623ec2b4d3791196';let added=false;
try{
 execFileSync('git',['fetch','--depth=1','origin',sha],{stdio:'inherit'});
 execFileSync('git',['worktree','add','--detach',cwd,sha],{stdio:'inherit'});added=true;
 execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p','tsconfig.json'],{cwd,stdio:'inherit'});
 const versions=[['alpha.35',join(cwd,'dist/index.js')],['alpha.36',resolve('dist/index.js')]];
 for(const n of [100000,1000000])for(const mode of ['continuous','gaps','dense'])for(const [label,path] of versions){
  const output=execFileSync(process.execPath,['--expose-gc','benchmarks/stream-bubble.mjs',String(n),mode,'hits',path],{cwd:root,encoding:'utf8',timeout:120000});
  console.log('PLOTJS_MASK '+label+' '+output.trim());
 }
 for(const mode of ['gaps','dense'])for(const [label,path] of versions){
  const output=execFileSync(process.execPath,['--expose-gc','benchmarks/bubble-memory.mjs','1000000',mode,path],{cwd:root,encoding:'utf8',timeout:120000});
  console.log('PLOTJS_MASK_MEMORY '+label+' '+output.trim());
 }
 for(const [label,path] of versions){
  const output=execFileSync(process.execPath,['--expose-gc','benchmarks/native-columns.mjs','bubble','100000',path,'hits'],{cwd:root,encoding:'utf8',timeout:120000});
  console.log('PLOTJS_MASK_FRESH '+label+' '+output.trim());
 }
}finally{
 if(added)execFileSync('git',['worktree','remove','--force',cwd],{stdio:'inherit'});
 rmSync(work,{recursive:true,force:true});
}
