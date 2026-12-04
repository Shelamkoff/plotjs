import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {DIRECTORY_BLOCK,buildBucketDirectory,refreshBucketDirectory,visitExpiredBuckets} from '../dist/hit-directory.js';
let seed=0x5337;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed;};
const n=128*128,base=1000,iterations=1000;
const cases=[];
for(const count of [1,32,512,4096,n]){
 const bins=Array.from({length:n},(_,i)=>Uint32Array.of(i+base,100000+i));
 const ids=new Set();while(ids.size<count)ids.add(rand()%n);
 for(const id of ids)bins[id]=Uint32Array.of(id%base,100000+id);
 const directory=buildBucketDirectory(bins),expected=[];
 for(let i=0;i<n;i++)if(bins[i][0]<base)expected.push(i);
 const found=[];visitExpiredBuckets(bins,directory,base,id=>found.push(id));assert.deepEqual(found,expected);
 const time=fn=>{let total=0;const start=performance.now();for(let i=0;i<iterations;i++)fn(id=>{total+=id;});return {ms:performance.now()-start,total};};
 const scan=visit=>{for(let i=0;i<n;i++)if(bins[i][0]<base)visit(i);};
 const full=time(scan),blocked=time(visit=>visitExpiredBuckets(bins,directory,base,visit));assert.equal(full.total,blocked.total);
 const dirty=new Set([...ids].map(id=>Math.floor(id/DIRECTORY_BLOCK)));
 const changed=bins.slice();for(const id of ids)changed[id]=Uint32Array.of(100000+id);
 const updated=refreshBucketDirectory(directory,changed,dirty);assert.deepEqual(updated,buildBucketDirectory(changed));
 cases.push({expiredBuckets:count,dirtyBlocks:dirty.size,directoryBytes:directory.byteLength,fullMs:+full.ms.toFixed(3),blockedMs:+blocked.ms.toFixed(3)});
}
console.log(JSON.stringify({buckets:n,iterations,cases,exactParity:true}));
