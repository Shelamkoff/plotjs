import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
if(!process.versions.node.startsWith('22.'))process.exit(0);
const root=process.cwd(),work=mkdtempSync(join(tmpdir(),'plotjs-grid-compare-')),cwd=join(work,'baseline');
const sha='a1a44da18aa6ebd1d75f73fb81131fdfb94603d0';
let added=false;
try{
 execFileSync('git',['fetch','--depth=1','origin',sha],{stdio:'inherit'});
 execFileSync('git',['worktree','add','--detach',cwd,sha],{stdio:'inherit'});added=true;
 execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p','tsconfig.json'],{cwd,stdio:'inherit'});
 const versions=[['alpha.27',join(cwd,'dist/index.js')],['alpha.28',resolve('dist/index.js')]];
 for(const [mode,n] of [['dense',10000],['dense',100000],['dense',1000000],['spread',100000],['spread',1000000],['bars',100000],['nonzero',100000]]){
  for(const [label,path] of versions){
   const output=execFileSync(process.execPath,['--expose-gc','benchmarks/packed-grid.mjs',mode,String(n),path],{cwd:root,encoding:'utf8',timeout:120000});
   console.log('PLOTJS_GRID '+label+' '+output.trim());
  }
 }
 for(const [kind,n] of [['scatter',100000],['scatter',1000000],['bar',100000],['bubble',100000],['step-line',100000],['grouped',100000],['stacked',100000]]){
  for(const [label,path] of versions){
   const output=execFileSync(process.execPath,['--expose-gc','benchmarks/native-columns.mjs',kind,String(n),path,'hits'],{cwd:root,encoding:'utf8',timeout:120000});
   console.log('PLOTJS_NATIVE '+label+' '+output.trim());
  }
 }
}finally{
 if(added)execFileSync('git',['worktree','remove','--force',cwd],{stdio:'inherit'});
 rmSync(work,{recursive:true,force:true});
}
