import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {ColumnarData} from '../dist/index.js';
import {indexTargets,indexStream} from '../dist/hit.js';
import {arrayHits} from '../dist/hit-storage.js';
const M=Number.MAX_VALUE,plot={x:0,y:0,width:256,height:256};
const queries=[[199.9,200.1,1],[190,190,M],[200,200,.000001],[200.005,200.005,1],[.25,.25,M],[201,201,M]];
const median=a=>a.toSorted((x,y)=>x-y)[Math.floor(a.length/2)];
for(const count of [4096,16384,65536,262144]){
 const items=Array.from({length:count},(_,i)=>({source:{kind:'cartesian',seriesId:'a',pointIndex:i,point:{x:i,y:0}},geometry:{kind:'point',x:200+(i%997)/100000,y:200+(i%991)/100000}}));
 const raw=arrayHits(items),source=new ColumnarData({x:new Float64Array(count),y:new Float64Array(count)});
 const expected=queries.map(q=>indexTargets(raw,plot,0).hitTest(...q));
 for(const mode of ['packed','stream']){
  let reads=0;const range={...raw,geometryAt(i){reads++;return raw.geometryAt(i);}};
  const make=()=>mode==='packed'?indexTargets(range,plot):indexStream('scatter',source,range,plot).index;
  const cold=[],refine=[],warm=[],warmReads=[];
  for(let i=0;i<5;i++){
   const index=make(),q=queries[1];
   reads=0;let start=performance.now();assert.deepEqual(index.hitTest(...q),expected[1]);cold.push(performance.now()-start);
   start=performance.now();assert.deepEqual(index.hitTest(...q),expected[1]);refine.push(performance.now()-start);
   reads=0;start=performance.now();for(let j=0;j<queries.length;j++)assert.deepEqual(index.hitTest(...queries[j]),expected[j]);warm.push(performance.now()-start);warmReads.push(reads);
  }
  console.log('PLOTJS_DENSE_POINT '+JSON.stringify({node:process.version,count,mode,queries:queries.length,coldMs:median(cold),refineMs:median(refine),warmBatchMs:median(warm),warmReads:median(warmReads),parity:true}));
 }
}
