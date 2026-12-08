import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createExactTriangleRank as current} from '../dist/affine-fallback.js';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const base='ea66a30130325f7e7cb5c9778ad41c2fd1c23437';
const temp=mkdtempSync(join(tmpdir(),'plotjs-lttb-product-reference-'));
const n=4096,repeat=20;
const cases=[
 ['same-binade',[.125,.125],[[.625,.875]],i=>[1+i/8192,1.25+i/8192]],
 ['fractional-collinear',[.125,.125],[[.625,.625]],i=>[i*.125+.125,i*.125+.125]],
 ['mixed-collinear',[0,.5],[[4096,512.5]],i=>[i+1,(i+1)*.125+.5]],
 ['different-exponent',[.5,.25],[[3.75,4.375]],i=>[i*.125+.125,(i%511)*.125+.375]],
 ['extreme',[Number.MIN_VALUE,1],[[Number.MAX_VALUE,-Number.MAX_VALUE]],i=>[2**((i%2098)-1074),-(2**(((i*97)%2098)-1074))]],
 ['integer',[1,1],[[3,4],[5,7]],i=>[i,i%511]]
];
const median=values=>[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];
try{
 const original=execFileSync('git',['show',base+':src/affine-fallback.ts'],{cwd:root,encoding:'utf8'});
 writeFileSync(join(temp,'affine-fallback.ts'),original);
 writeFileSync(join(temp,'package.json'),JSON.stringify({type:'module'}));
 execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'--strict','--target','ES2022','--module','ES2022','--outDir',join(temp,'dist'),join(temp,'affine-fallback.ts')],{cwd:temp,stdio:'inherit'});
 const {createExactTriangleRank:prior}=await import(pathToFileURL(join(temp,'dist','affine-fallback.js')).href);
 const results=[];
 for(const [kind,anchor,rows,point] of cases){
  const candidates=Array.from({length:n},(_,i)=>point(i));
  const decisions=f=>{const rank=f(...anchor,rows);return candidates.map(p=>rank(...p));};
  assert.deepEqual(decisions(current),decisions(prior),kind);
  function run(f){
   let count=0;const start=performance.now();
   for(let j=0;j<repeat;j++){
    const rank=f(...anchor,rows);
    for(const [x,y] of candidates)count+=Number(rank(x,y));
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
  results.push({kind,exactParity:true,previousMs:median(before),currentMs:median(after),pairedRatio:median(ratios)});
 }
 console.log('PLOTJS_LTTB_PRODUCT_BENCH '+JSON.stringify({node:process.version,base,n,repeat,warmup:2,samples:7,results}));
}finally{rmSync(temp,{recursive:true,force:true});}
