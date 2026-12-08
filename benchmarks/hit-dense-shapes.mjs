import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {ColumnarData} from '../dist/index.js';
import {indexTargets,indexStream} from '../dist/hit.js';
import {arrayHits} from '../dist/hit-storage.js';
const M=Number.MAX_VALUE,plot={x:0,y:0,width:256,height:256};
const queries=[[199.9,200.1,1],[190,190,M],[200,200,.000001],[200.005,200.005,1],[.25,.25,M],[201,201,M]];
const median=a=>a.toSorted((x,y)=>x-y)[Math.floor(a.length/2)];
for(const count of [16384,65536])for(const [kind,large] of [['rect',false],['circle',false],['mixed',false],['circle',true]]){
 const items=Array.from({length:count},(_,i)=>{
  const x=200+(i%997)/100000,y=200+(i%991)/100000,w=(large?1:.00001)*(1+i%7),h=(large?1:.00001)*(1+i%13),k=kind==='mixed'?['point','rect','circle'][i%3]:kind;
  const geometry=k==='point'?{kind:k,x,y}:k==='circle'?{kind:k,x,y,radius:w}:{kind:k,x,y,width:w,height:h};
  return {source:{kind:'cartesian',seriesId:'a',pointIndex:i,point:{x:i,y:0}},geometry};
 });
 const raw=arrayHits(items),source=new ColumnarData({x:new Float64Array(count),y:new Float64Array(count)});
 const scan=indexTargets(raw,plot,0),expected=queries.map(q=>scan.hitTest(...q));
 for(const mode of ['packed','stream']){
  let reads=0;const range={...raw,geometryAt(i){reads++;return raw.geometryAt(i);}};
  const make=()=>mode==='packed'?indexTargets(range,plot):indexStream('scatter',source,range,plot).index;
  const cold=[],refine=[],warm=[],warmReads=[],scalar=[],scalarReads=[];
  const scalarIndex=indexTargets(range,plot,0),q=queries[1];
  for(let i=0;i<5;i++){
   const index=make();
   reads=0;let start=performance.now();assert.deepEqual(index.hitTest(...q),expected[1]);cold.push(performance.now()-start);
   start=performance.now();assert.deepEqual(index.hitTest(...q),expected[1]);refine.push(performance.now()-start);
   const run=index=>{reads=0;const t=performance.now();for(let j=0;j<queries.length;j++)assert.deepEqual(index.hitTest(...queries[j]),expected[j]);return [performance.now()-t,reads];};
   let a,b;if(i%2){b=run(index);a=run(scalarIndex);}else{a=run(scalarIndex);b=run(index);}
   scalar.push(a[0]);scalarReads.push(a[1]);warm.push(b[0]);warmReads.push(b[1]);
  }
  console.log('PLOTJS_DENSE_SHAPE '+JSON.stringify({node:process.version,count,kind,large,mode,queries:queries.length,coldMs:median(cold),refineMs:median(refine),scalarBatchMs:median(scalar),warmBatchMs:median(warm),scalarReads:median(scalarReads),warmReads:median(warmReads),parity:true}));
 }
}
