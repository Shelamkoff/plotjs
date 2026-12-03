import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
if(!process.versions.node.startsWith('22.'))process.exit(0);
const root=process.cwd(),work=mkdtempSync(join(tmpdir(),'plotjs-grid-compare-')),cwd=join(work,'baseline');
const sha='5a672376e8f336902a3c78fa328d417e83bf1d11';let added=false;
try{
 execFileSync('git',['fetch','--depth=1','origin',sha],{stdio:'inherit'});
 execFileSync('git',['worktree','add','--detach',cwd,sha],{stdio:'inherit'});added=true;
 execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p','tsconfig.json'],{cwd,stdio:'inherit'});
 const versions=[['alpha.38',join(cwd,'dist/index.js')],['alpha.39',resolve('dist/index.js')]];
 const cases=[];
 for(const n of [100000,1000000]){
  for(const kind of ['line','step-line','area','scatter','bubble'])cases.push([kind,n,'gaps']);
  cases.push(['line',n,'continuous'],['line',n,'dense']);
 }
 cases.push(['line',256,'gaps'],['bubble',256,'gaps']);
 for(const [kind,n,mode] of cases)for(const [label,path] of versions){
  const output=execFileSync(process.execPath,['--expose-gc','benchmarks/stream-grid.mjs',kind,String(n),mode,path],{cwd:root,encoding:'utf8',timeout:120000});
  console.log('PLOTJS_UNIFIED '+label+' '+output.trim());
 }
}finally{
 if(added)execFileSync('git',['worktree','remove','--force',cwd],{stdio:'inherit'});
 rmSync(work,{recursive:true,force:true});
}
