import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
if(!process.versions.node.startsWith('22.'))process.exit(0);
const root=process.cwd(),work=mkdtempSync(join(tmpdir(),'plotjs-detached-compare-')),cwd=join(work,'baseline');
const sha='ded35146d3ab16e970c71ac9784c872ada0c4460';let added=false;
try{
 execFileSync('git',['fetch','--depth=1','origin',sha],{stdio:'inherit'});
 execFileSync('git',['worktree','add','--detach',cwd,sha],{stdio:'inherit'});added=true;
 execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p','tsconfig.json'],{cwd,stdio:'inherit'});
 const versions=[['alpha.47',join(cwd,'dist/index.js')],['alpha.48',resolve('dist/index.js')]];
 const run=(script,args,path)=>execFileSync(process.execPath,['--expose-gc','benchmarks/'+script,...args,path],{cwd:root,encoding:'utf8',timeout:180000,maxBuffer:4*1024*1024}).trim();
 for(const n of [100000,1000000])for(const mode of ['each','lazy','never','off'])for(const [label,path] of versions){
  console.log('PLOTJS_DETACHED_MEMORY '+label+' '+run('grouped-memory.mjs',[String(n),mode],path));
 }
 for(const [label,path] of versions){
  const output=execFileSync(process.execPath,['--expose-gc','benchmarks/grouped-memory.mjs','1000000','lazy',path,'trace'],{cwd:root,encoding:'utf8',timeout:180000,maxBuffer:4*1024*1024});
  console.log('PLOTJS_DETACHED_MEMORY '+label+' '+output.trim());
 }
 for(const n of [100000,1000000])for(const kind of ['line','scatter','bubble','bar'])for(const [label,path] of versions){
  console.log('PLOTJS_DETACHED_SPEED '+label+' '+(kind==='bar'?run('stream-bar.mjs',[String(n),'gaps','hits'],path):run('stream-grid.mjs',[kind,String(n),'gaps'],path)));
 }
}finally{
 if(added)execFileSync('git',['worktree','remove','--force',cwd],{stdio:'inherit'});
 rmSync(work,{recursive:true,force:true});
}
