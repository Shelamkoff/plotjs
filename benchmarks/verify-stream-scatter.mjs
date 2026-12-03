import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
if(!process.versions.node.startsWith('22.'))process.exit(0);
const root=process.cwd(),work=mkdtempSync(join(tmpdir(),'plotjs-scatter-compare-')),cwd=join(work,'baseline');
const sha='4f70b88327d7829230d4f81b5a0784f2c08257fc';
let added=false;
try{
 execFileSync('git',['fetch','--depth=1','origin',sha],{stdio:'inherit'});
 execFileSync('git',['worktree','add','--detach',cwd,sha],{stdio:'inherit'});added=true;
 execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p','tsconfig.json'],{cwd,stdio:'inherit'});
 const versions=[['alpha.29',join(cwd,'dist/index.js')],['alpha.30',resolve('dist/index.js')]];
 for(const n of [100000,1000000])for(const mode of ['continuous','gaps'])for(const hits of ['hits','no-hits']){
  for(const [label,path] of versions){
   const output=execFileSync(process.execPath,['--expose-gc','benchmarks/stream-scatter.mjs',String(n),mode,hits,path],{cwd:root,encoding:'utf8',timeout:120000});
   console.log('PLOTJS_SCATTER '+label+' '+output.trim());
  }
 }
}finally{
 if(added)execFileSync('git',['worktree','remove','--force',cwd],{stdio:'inherit'});
 rmSync(work,{recursive:true,force:true});
}
