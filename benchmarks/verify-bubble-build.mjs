import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
if(!process.versions.node.startsWith('22.'))process.exit(0);
const root=process.cwd(),work=mkdtempSync(join(tmpdir(),'plotjs-bubble-build-')),cwd=join(work,'baseline');
const sha='05b9b8fc6ce8dd713a3cf9118956d3ae7e818a4e';let added=false;
try{
 execFileSync('git',['fetch','--depth=1','origin',sha],{stdio:'inherit'});
 execFileSync('git',['worktree','add','--detach',cwd,sha],{stdio:'inherit'});added=true;
 execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p','tsconfig.json'],{cwd,stdio:'inherit'});
 const versions=[['alpha.37',join(cwd,'dist/index.js')],['alpha.38',resolve('dist/index.js')]];
 for(const n of [100000,1000000])for(const mode of ['dense','sparse','underflow'])for(const [label,path] of versions){
  const output=execFileSync(process.execPath,['--expose-gc','benchmarks/bubble-build.mjs',String(n),mode,path],{cwd:root,encoding:'utf8',timeout:120000});
  console.log('PLOTJS_DIRECT '+label+' '+output.trim());
 }
 for(const [label,path] of versions){
  const output=execFileSync(process.execPath,['--expose-gc','benchmarks/bubble-size-stream.mjs','1000000','gaps',path],{cwd:root,encoding:'utf8',timeout:120000});
  console.log('PLOTJS_DIRECT_STREAM '+label+' '+output.trim());
 }
}finally{
 if(added)execFileSync('git',['worktree','remove','--force',cwd],{stdio:'inherit'});
 rmSync(work,{recursive:true,force:true});
}
