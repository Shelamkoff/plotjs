import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
if(!process.versions.node.startsWith('22.'))process.exit(0);
const root=process.cwd(),work=mkdtempSync(join(tmpdir(),'plotjs-final-compare-')),added=[];
try{
 const versions=[];
 for(const [label,sha] of [['alpha.50','e0b3948a932e1f9e87bf5f37d1aa6b6dc99d5b42'],['alpha.51','b328a8fd9a13fbc45bb791966919c0eac23b95f7']]){
  const cwd=join(work,label);execFileSync('git',['fetch','--depth=1','origin',sha],{stdio:'inherit'});
  execFileSync('git',['worktree','add','--detach',cwd,sha],{stdio:'inherit'});added.push(cwd);
  execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p','tsconfig.json'],{cwd,stdio:'inherit'});
  versions.push([label,join(cwd,'dist/index.js')]);
 }
 versions.push(['alpha.53',resolve('dist/index.js')]);
 function run(name,args,path){
  return execFileSync(process.execPath,['--expose-gc','benchmarks/'+name,...args,path],{cwd:root,encoding:'utf8',timeout:240000,maxBuffer:4*1024*1024}).trim();
 }
 for(const [n,mode,hits] of [[100000,'continuous','hits'],[100000,'gaps','hits'],[100000,'async','hits'],[1000000,'continuous','hits'],[1000000,'gaps','hits'],[1000000,'fragmented','hits'],[1000000,'shared','no-hits']])
  for(const [label,path] of versions)console.log('PLOTJS_STACK_FINAL '+label+' '+run('stack-stream-grid.mjs',[String(n),mode,hits],path));
 for(const [n,mode] of [[100000,'shifted'],[100000,'late-mismatch'],[1000000,'shifted'],[1000000,'disjoint'],[1000000,'sparse']])
  for(const [label,path] of versions.slice(1))console.log('PLOTJS_ORDERED_FINAL '+label+' '+run('stack-alignment.mjs',[String(n),mode],path));
 console.log('PLOTJS_DIRECTORY_FINAL '+execFileSync(process.execPath,['benchmarks/hit-directory.mjs'],{encoding:'utf8',timeout:120000}).trim());
}finally{
 for(const cwd of added)execFileSync('git',['worktree','remove','--force',cwd],{stdio:'inherit'});
 rmSync(work,{recursive:true,force:true});
}
