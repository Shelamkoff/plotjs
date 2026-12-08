import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {ColumnarData} from '../dist/index.js';
import {indexTargets,indexStream} from '../dist/hit.js';
import {arrayHits} from '../dist/hit-storage.js';

const median=a=>[...a].sort((a,b)=>a-b)[Math.floor(a.length/2)];
const results=[];
for(const side of [64,256,512]){
  const count=side*side,plot={x:0,y:0,width:side,height:side};
  const items=Array.from({length:count},(_,i)=>({geometry:{kind:'point',x:i%side+.5,y:Math.floor(i/side)+.5},source:{kind:'cartesian',seriesId:'a',pointIndex:i,point:{x:i,y:0}}}));
  const source=new ColumnarData({x:Float64Array.from({length:count},(_,i)=>i),y:new Float64Array(count)});
  const base=arrayHits(items);let reads=0;
  const range={...base,geometryAt(i){reads++;return base.geometryAt(i);}};
  const indexes=[['scan',indexTargets(range,plot,0)],['grid',indexTargets(range,plot)],['stream',indexStream('scatter',source,range,plot).index]];
  const q=[side/2+.25,side/2+.25,Number.MAX_VALUE],expected=indexes[0][1].hitTest(...q);
  for(const [kind,index] of indexes){
    reads=0;assert.deepEqual(index.hitTest(...q),expected);
    const candidates=reads,repeat=kind==='scan'?10:1000,samples=[];
    for(let i=0;i<9;i++){
      const start=performance.now();
      for(let j=0;j<repeat;j++)index.hitTest(...q);
      if(i>=2)samples.push((performance.now()-start)/repeat);
    }
    results.push({kind,count,candidates,repeat,medianMsPerQuery:median(samples),exactParity:true});
  }
}
console.log('PLOTJS_INCUMBENT_WINDOW_BENCH '+JSON.stringify({node:process.version,warmup:2,samples:7,results}));
