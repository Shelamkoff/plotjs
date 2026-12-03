import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
if(!process.versions.node.startsWith('22.'))process.exit(0);
const root=process.cwd(),work=mkdtempSync(join(tmpdir(),'plotjs-composed-summary-')),cwd=join(work,'baseline');
const sha='a96538fc2021bd4d320e57f10cbe2c0a65de96ee';let added=false;
try{
 execFileSync('git',['fetch','--depth=1','origin',sha],{stdio:'inherit'});
 execFileSync('git',['worktree','add','--detach',cwd,sha],{stdio:'inherit'});added=true;
 execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p','tsconfig.json'],{cwd,stdio:'inherit'});
 const versions=[['alpha.44',join(cwd,'dist/index.js')],['alpha.45',resolve('dist/index.js')]];
 const cases=[];
 for(const n of [100000,1000000]){
  for(const mode of ['ascending','descending','fragmented','unordered'])cases.push([n,mode,'grouped']);
  cases.push([n,'ascending','stacked'],[n,'fragmented','stacked']);
 }
 for(const [n,mode,layout] of cases)for(const [label,path] of versions){
  const output=execFileSync(process.execPath,['--expose-gc','benchmarks/composed-summary.mjs',String(n),mode,layout,path],{cwd:root,encoding:'utf8',timeout:120000});
  console.log('PLOTJS_COMPOSED '+label+' '+output.trim());
 }
}finally{
 if(added)execFileSync('git',['worktree','remove','--force',cwd],{stdio:'inherit'});
 rmSync(work,{recursive:true,force:true});
}
