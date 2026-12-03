import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
if(!process.versions.node.startsWith('22.'))process.exit(0);
const root=process.cwd(),work=mkdtempSync(join(tmpdir(),'plotjs-nonzero-compare-')),cwd=join(work,'baseline');
const sha='195cfe539e6ce94a8dd254fe83b5f2b410abf0f8';let added=false;
try{
 execFileSync('git',['fetch','--depth=1','origin',sha],{stdio:'inherit'});
 execFileSync('git',['worktree','add','--detach',cwd,sha],{stdio:'inherit'});added=true;
 execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p','tsconfig.json'],{cwd,stdio:'inherit'});
 const versions=[['alpha.39',join(cwd,'dist/index.js')],['alpha.40',resolve('dist/index.js')]];
 const cases=[];
 for(const n of [100000,1000000]){
  for(const kind of ['line','scatter','bubble'])cases.push([kind,n,'dense','stream']);
  cases.push(['line',n,'dense','ordinary'],['line',n,'grouped','stream'],['line',n,'spread','stream'],['line',n,'alternating','stream']);
 }
 cases.push(['line',256,'dense','ordinary'],['line',100000,'spread','ordinary']);
 for(const [kind,n,mode,strategy] of cases)for(const [label,path] of versions){
  const output=execFileSync(process.execPath,['--expose-gc','benchmarks/nonzero-grid.mjs',kind,String(n),mode,strategy,path],{cwd:root,encoding:'utf8',timeout:120000});
  console.log('PLOTJS_NONZERO '+label+' '+output.trim());
 }
}finally{
 if(added)execFileSync('git',['worktree','remove','--force',cwd],{stdio:'inherit'});
 rmSync(work,{recursive:true,force:true});
}
