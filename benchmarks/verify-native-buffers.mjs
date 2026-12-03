import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
if(!process.versions.node.startsWith('22.'))process.exit(0);
const root=process.cwd(),work=mkdtempSync(join(tmpdir(),'plotjs-buffer-compare-')),cwd=join(work,'baseline');
const sha='0a6a05ff573079d61a361e5274a29ceb5b31912e';
let added=false;
try{
 execFileSync('git',['fetch','--depth=1','origin',sha],{stdio:'inherit'});
 execFileSync('git',['worktree','add','--detach',cwd,sha],{stdio:'inherit'});added=true;
 execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p','tsconfig.json'],{cwd,stdio:'inherit'});
 const versions=[['alpha.28',join(cwd,'dist/index.js')],['alpha.29',resolve('dist/index.js')]];
 for(const [kind,n] of [['line',100000],['area',100000],['scatter',100000],['scatter',1000000],['step-line',100000],['step-line',1000000],['bar',100000],['bubble',100000],['grouped',100000],['stacked',100000]]){
  for(const [label,path] of versions){
   const output=execFileSync(process.execPath,['--expose-gc','benchmarks/native-columns.mjs',kind,String(n),path,'hits'],{cwd:root,encoding:'utf8',timeout:120000});
   console.log('PLOTJS_BUFFERS '+label+' '+output.trim());
  }
 }
 for(const kind of ['scatter','step-line','bubble']){
  for(const [label,path] of versions){
   const output=execFileSync(process.execPath,['--expose-gc','benchmarks/native-columns.mjs',kind,'100000',path,'no-hits'],{cwd:root,encoding:'utf8',timeout:120000});
   console.log('PLOTJS_BUFFERS '+label+' '+output.trim());
  }
 }
}finally{
 if(added)execFileSync('git',['worktree','remove','--force',cwd],{stdio:'inherit'});
 rmSync(work,{recursive:true,force:true});
}
