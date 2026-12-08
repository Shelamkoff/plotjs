import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createExactTriangleRank as current} from '../dist/affine-fallback.js';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const base='2efc05a14a3d5f19393e861958512b73d31872d9';
const temp=mkdtempSync(join(tmpdir(),'plotjs-lttb-axis-reference-'));
const n=4096,repeat=25;
const candidates=Array.from({length:n},(_,i)=>[i*.125+.125,i*.125+.125]);
const workloads=[
 ['integer',[0,0],Array.from({length:n},(_,i)=>[i%1024,i%511])],
 ['mixed',[.25,.25],Array.from({length:n},(_,i)=>[i%1024,(i%511)*.125+.25])],
 ['fractional',[.25,.25],Array.from({length:n},(_,i)=>[i*.125+.25,(i%511)*.125+.375])],
 ['collinear',[.125,.125],Array.from({length:n},(_,i)=>[i*.125+.125,i*.125+.125])],
 ['vertical',[.25,.25],Array.from({length:n},(_,i)=>[.25,i*.125+.375])],
 ['horizontal',[.25,.25],Array.from({length:n},(_,i)=>[i*.125+.375,.25])],
 ['zero',[.25,.25],Array.from({length:n},()=>[.25,.25])]
];
const median=values=>[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];
try{
 const original=execFileSync('git',['show',base+':src/affine-fallback.ts'],{cwd:root,encoding:'utf8'});
 writeFileSync(join(temp,'affine-fallback.ts'),original);
 writeFileSync(join(temp,'package.json'),JSON.stringify({type:'module'}));
 execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'--strict','--target','ES2022','--module','ES2022','--outDir',join(temp,'dist'),join(temp,'affine-fallback.ts')],{cwd:temp,stdio:'inherit'});
 const {createExactTriangleRank:prior}=await import(pathToFileURL(join(temp,'dist','affine-fallback.js')).href);
 const results=[];
 for(const [kind,anchor,rows] of workloads)for(const phase of ['centroid','ranking']){
  const next=phase==='centroid'?rows:rows.slice(0,8),points=phase==='centroid'?[[1,1]]:candidates;
  const decisions=f=>{const rank=f(...anchor,next);return points.map(p=>rank(...p));};
  assert.deepEqual(decisions(current),decisions(prior),kind+' '+phase);
  function run(f){
   let count=0;const start=performance.now();
   for(let j=0;j<repeat;j++){
    const rank=f(...anchor,next);
    for(const [x,y] of points)count+=Number(rank(x,y));
   }
   return {ms:performance.now()-start,count};
  }
  const before=[],after=[],ratios=[];
  for(let t=0;t<9;t++){
   let a,b;
   if(t%2===0){a=run(prior);b=run(current);}else{b=run(current);a=run(prior);}
   assert.equal(a.count,b.count);
   if(t>=2){before.push(a.ms);after.push(b.ms);ratios.push(b.ms/a.ms);}
  }
  results.push({kind,phase,exactParity:true,previousMs:median(before),currentMs:median(after),pairedRatio:median(ratios)});
 }
 console.log('PLOTJS_LTTB_AXIS_BENCH '+JSON.stringify({node:process.version,base,n,repeat,warmup:2,samples:7,results}));
}finally{rmSync(temp,{recursive:true,force:true});}
