import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {indexTargets} from '../dist/hit.js';

if(typeof globalThis.gc!=='function')throw Error('Use node --expose-gc');
const mode=process.argv[2]??'broad';
if(!['broad','point'].includes(mode))throw Error('Usage: hit-grid-budget.mjs [broad|point]');
const n=300000,plot={x:0,y:0,width:128,height:128};
function geometry(i){
 const x=8+(i*17%112)+.125,y=8+(i*31%112)+.125;
 return mode==='broad'?{kind:'rect',x,y,width:7.5,height:7.5}:{kind:'point',x,y};
}
const source=i=>({kind:'cartesian',seriesId:'a',pointIndex:i,point:{x:i,y:0}});
let reads=0;
const range={length:n,geometryAt(i){reads++;return geometry(i);},rowAt:i=>i,at:i=>({source:source(i),geometry:geometry(i)})};
const ctor=globalThis.Uint32Array,allocations=[];
globalThis.gc();
const before=process.memoryUsage().arrayBuffers;
let index;
const start=performance.now();
try{
 globalThis.Uint32Array=new Proxy(ctor,{construct(target,args){if(typeof args[0]==='number')allocations.push(args[0]);return Reflect.construct(target,args);}});
 index=indexTargets(range,plot);
}finally{globalThis.Uint32Array=ctor;}
const constructionMs=performance.now()-start,constructionReads=reads;
globalThis.gc();
const retainedArrayBufferBytes=process.memoryUsage().arrayBuffers-before;
function oracle(x,y,tolerance){
 if(x<0||x>128||y<0||y>128)return undefined;
 let best=-1,nearest=tolerance;
 for(let i=0;i<n;i++){
  const g=geometry(i),r=g.kind==='rect'?g.x+g.width:g.x,b=g.kind==='rect'?g.y+g.height:g.y;
  if(r<0||b<0||g.x>128||g.y>128)continue;
  const dx=x-Math.max(g.x,Math.min(x,r)),dy=y-Math.max(g.y,Math.min(y,b));
  const d=Math.hypot(dx,dy);
  if(d<=nearest){best=i;nearest=d;}
 }
 return best<0?undefined:{source:source(best),geometry:geometry(best),distance:nearest};
}
const qs=[[0,0,Number.MAX_VALUE],[128,128,100],[50,50,0],[-1,0,100],[0,0,0],...Array.from({length:15},(_,i)=>[i*17%129,i*31%129,[0,1,6,32,Number.MAX_VALUE][i%5]])];
let queryMs=0;
for(const q of qs){
 const start=performance.now(),actual=index.hitTest(...q);
 queryMs+=performance.now()-start;assert.deepEqual(actual,oracle(...q));
}
console.log(JSON.stringify({mode,n,constructionMs:+constructionMs.toFixed(3),constructionReads,retainedArrayBufferBytes,largestUint32Allocation:Math.max(0,...allocations),totalAllocatedUint32Scalars:allocations.reduce((a,b)=>a+b,0),queries:qs.length,queryMs:+queryMs.toFixed(3),exact:true}));
