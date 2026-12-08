import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {createDuplicateSkipper,duplicateSkip} from '../dist/hit-runs.js';

let seed=0x5ca83f,sink=0;
const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
const median=values=>values.toSorted((a,b)=>a-b)[Math.floor(values.length/2)];
const results=[];
for(const groups of [1,16,1000])for(const mode of ['descending','random','bucketed']){
 const ranges=Object.freeze(Array.from({length:groups*2},(_,i)=>Math.floor(i/2)*128+(i%2?32:0)));
 const total=groups*128,repeat=20;
 const ids=Uint32Array.from({length:65536},(_,i)=>mode==='descending'?total-1-i%total:mode==='random'?Math.floor(rand()*total):Math.max(0,Math.floor(i/64*97)%total-i%64));
 const check=createDuplicateSkipper(ranges);
 for(const id of ids)assert.equal(check(id),duplicateSkip(ranges,id));
 function run(current){
  let sum=0;const start=performance.now();
  for(let i=0;i<repeat;i++){
   const skip=current?createDuplicateSkipper(ranges):id=>duplicateSkip(ranges,id);
   for(const id of ids)sum+=skip(id);
  }
  sink+=sum;return performance.now()-start;
 }
 const before=[],after=[],ratios=[];
 for(let i=0;i<9;i++){
  let a,b;
  if(i%2){b=run(true);a=run(false);}else{a=run(false);b=run(true);}
  if(i>=2){before.push(a);after.push(b);ratios.push(b/a);}
 }
 results.push({groups,mode,repeat,ordinals:ids.length,previousMs:median(before),currentMs:median(after),pairedRatio:median(ratios),exactParity:true});
}
console.log('PLOTJS_DUPLICATE_SKIP_BENCH '+JSON.stringify({node:process.version,warmup:2,samples:7,results,sink}));
