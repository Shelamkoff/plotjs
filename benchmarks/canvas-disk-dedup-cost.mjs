import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {selectUniqueDisks} from './canvas-disk-dedup.mjs';
for(const type of ['dots','circles'])for(const count of [16384,100000,1000000])for(const distinct of new Set([1,256,16384,count])){
 if(distinct>count)continue;
 const stride=type==='dots'?2:3,coordinates=new Float64Array(count*stride);
 for(let i=0;i<count;i++){
  const k=i%distinct,j=i*stride;
  coordinates[j]=k*.125;coordinates[j+1]=(k*37%1009)*.125;
  if(stride===3)coordinates[j+2]=.25+(k%7)*.125;
 }
 const mark={type,coordinates,radius:2.5},samples=[];
 for(let i=0;i<9;i++){
  const start=performance.now(),ids=selectUniqueDisks(mark),elapsed=performance.now()-start;
  if(distinct<count&&distinct<=16384){assert.equal(ids.length,distinct);for(let j=0;j<ids.length;j++)assert.equal(ids[j],j);}
  else assert.equal(ids,undefined);
  if(i>=3)samples.push(elapsed);
 }
 samples.sort((a,b)=>a-b);
 console.log('PLOTJS_DEDUP_COST '+JSON.stringify({node:process.version,type,count,distinct,p50Ms:samples[samples.length>>1],samples:samples.length,exactSelection:true}));
}
