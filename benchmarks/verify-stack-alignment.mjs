import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
if(!process.versions.node.startsWith('22.'))process.exit(0);
const root=process.cwd(),work=mkdtempSync(join(tmpdir(),'plotjs-alignment-compare-')),cwd=join(work,'baseline');
const sha='27c2c93591e81cb53f50b7177f81a7e467072bed';let added=false;
try{
 execFileSync('git',['fetch','--depth=1','origin',sha],{stdio:'inherit'});
 execFileSync('git',['worktree','add','--detach',cwd,sha],{stdio:'inherit'});added=true;
 execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p','tsconfig.json'],{cwd,stdio:'inherit'});
 const versions=[['alpha.46',join(cwd,'dist/index.js')],['alpha.47',resolve('dist/index.js')]];
 for(const n of [100000,1000000])for(const mode of ['aligned','shared','shifted','disjoint','sparse','late-mismatch'])for(const [label,path] of versions){
  const output=execFileSync(process.execPath,['--expose-gc','benchmarks/stack-alignment.mjs',String(n),mode,path],{cwd:root,encoding:'utf8',timeout:120000});
  console.log('PLOTJS_ALIGNMENT '+label+' '+output.trim());
 }
}finally{
 if(added)execFileSync('git',['worktree','remove','--force',cwd],{stdio:'inherit'});
 rmSync(work,{recursive:true,force:true});
}
