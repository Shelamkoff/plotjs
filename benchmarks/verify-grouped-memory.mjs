import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
if(!process.versions.node.startsWith('22.'))process.exit(0);
const root=process.cwd(),work=mkdtempSync(join(tmpdir(),'plotjs-grouped-memory-')),added=[];
try{
 const versions=[];
 for(const [label,sha] of [['alpha.41','45f8197b19527c1e86eb7558c6e60bf9d2b63a54'],['alpha.42','1ab1f71b7a0c49ad9c0eef12986c30a13444322a']]){
  const cwd=join(work,label);
  execFileSync('git',['fetch','--depth=1','origin',sha],{stdio:'inherit'});
  execFileSync('git',['worktree','add','--detach',cwd,sha],{stdio:'inherit'});added.push(cwd);
  execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p','tsconfig.json'],{cwd,stdio:'inherit'});
  versions.push([label,join(cwd,'dist/index.js')]);
 }
 versions.push(['alpha.47',resolve('dist/index.js')]);
 // Separate instrumented and normal processes, and never time proxies.
 const cases=[[100000,'each',false],[100000,'lazy',true],[1000000,'each',false],[1000000,'each',true],[1000000,'lazy',false],[1000000,'off',false],[1000000,'never',false]];
 for(const [n,mode,trace] of cases)for(const [label,path] of versions){
  const output=execFileSync(process.execPath,['--expose-gc','benchmarks/grouped-memory.mjs',String(n),mode,path,...(trace?['trace']:[])],{cwd:root,encoding:'utf8',timeout:240000,maxBuffer:8*1024*1024});
  console.log('PLOTJS_GROUPED_MEMORY '+label+' '+output.trim());
 }
}finally{
 for(const cwd of added)execFileSync('git',['worktree','remove','--force',cwd],{stdio:'inherit'});
 rmSync(work,{recursive:true,force:true});
}
