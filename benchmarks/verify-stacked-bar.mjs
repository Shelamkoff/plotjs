import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
if(!process.versions.node.startsWith('22.'))process.exit(0);
const root=process.cwd(),work=mkdtempSync(join(tmpdir(),'plotjs-stacked-compare-')),cwd=join(work,'baseline');
const sha='1ab1f71b7a0c49ad9c0eef12986c30a13444322a';let added=false;
try{
 execFileSync('git',['fetch','--depth=1','origin',sha],{stdio:'inherit'});
 execFileSync('git',['worktree','add','--detach',cwd,sha],{stdio:'inherit'});added=true;
 execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p','tsconfig.json'],{cwd,stdio:'inherit'});
 const versions=[['alpha.42',join(cwd,'dist/index.js')],['alpha.43',resolve('dist/index.js')]];
 const cases=[];
 for(const n of [100000,1000000]){
  for(const alignment of ['aligned','disjoint','mixed'])cases.push([n,'resize',alignment,'hits']);
  cases.push([n,'reuse','aligned','hits'],[n,'replace','aligned','hits'],[n,'resize','aligned','no-hits']);
 }
 for(const [n,mode,alignment,hits] of cases)for(const [label,path] of versions){
  const output=execFileSync(process.execPath,['--expose-gc','benchmarks/stacked-bar.mjs',String(n),mode,alignment,hits,path],{cwd:root,encoding:'utf8',timeout:120000});
  console.log('PLOTJS_STACKED '+label+' '+output.trim());
 }
}finally{
 if(added)execFileSync('git',['worktree','remove','--force',cwd],{stdio:'inherit'});
 rmSync(work,{recursive:true,force:true});
}
