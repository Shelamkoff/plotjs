import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {DuplicateRunBuilder,resumeDuplicateRuns,MIN_DUPLICATE_RUN} from '../dist/hit-runs.js';

// The scalar loop is the pre-optimization implementation, sharing
// the unchanged builder and publication logic with the current path.
function referenceResume(old,base,retained,firstChanged,lastChanged,last){
 const end=base+retained,lo=base+(firstChanged?1:0);
 const start=lastChanged||(firstChanged&&retained===1)?end-1:Math.max(lo,old.tailStart);
 const ranges=[];
 for(let i=0;i<old.ranges.length;i+=2){
  const from=Math.max(lo,old.ranges[i]),to=Math.min(start,old.ranges[i+1]);
  if(to-from>=MIN_DUPLICATE_RUN)ranges.push(from,to);
 }
 return new DuplicateRunBuilder(ranges,start,last);
}

const median=values=>[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];
const results=[];
let sink=0;
for(const groups of [1,16,128,1000,10000,30000]){
 const total=groups*40,repeat=Math.max(100,Math.min(100000,Math.floor(2000000/groups)));
 const old=Object.freeze({ranges:Object.freeze(Array.from({length:groups*2},(_,i)=>i%2===0?Math.floor(i/2)*40:(Math.floor(i/2)+1)*40)),tailStart:total-40});
 const last={kind:'point',x:groups-1,y:groups-1};
 for(const fraction of [0,.01,.45]){
  const removed=Math.floor(total*fraction),args=[old,removed,total-removed,false,false,last];
  assert.deepEqual(resumeDuplicateRuns(...args).finish(total),referenceResume(...args).finish(total));
  const run=fn=>{const start=performance.now();for(let i=0;i<repeat;i++){const value=fn(...args).finish(total);sink+=value.ranges.length+value.tailStart;}return performance.now()-start;};
  const before=[],after=[],ratios=[];
  for(let i=0;i<9;i++){
   let a,b;
   if(i%2){b=run(resumeDuplicateRuns);a=run(referenceResume);}else{a=run(referenceResume);b=run(resumeDuplicateRuns);}
   if(i>=2){before.push(a);after.push(b);ratios.push(b/a);}
  }
  results.push({groups,removedFraction:fraction,repeat,previousMs:median(before),currentMs:median(after),pairedRatio:median(ratios),exactParity:true});
 }
}
console.log('PLOTJS_DUPLICATE_RESUME_BENCH '+JSON.stringify({node:process.version,warmup:2,samples:7,results,sink}));
