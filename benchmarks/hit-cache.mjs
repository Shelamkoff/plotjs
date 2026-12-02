import {performance} from 'node:perf_hooks';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import * as current from '../dist/index.js';
const baseline=process.argv[2]?await import(pathToFileURL(resolve(process.argv[2])).href):undefined;
const stats=values=>{
  const a=values.slice().sort((x,y)=>x-y),mid=Math.floor(a.length/2);
  return {p50:+((a.length%2?a[mid]:(a[mid-1]+a[mid])/2)).toFixed(4),p95:+a[Math.ceil(a.length*.95)-1].toFixed(4)};
};
function measure(lib,n,partitions){
  const x=Float64Array.from({length:n},(_,i)=>i),y=Float64Array.from({length:n},(_,i)=>Math.sin(i/50));
  const data=new lib.ColumnarData({x,y});
  const series=Array.from({length:partitions},(_,i)=>({id:'signal'+i,kind:'line',data,style:{stroke:'blue',fill:'blue'}}));
  const spec=j=>({width:1000,height:500,xAxis:{domain:[0,n]},yAxis:{domain:[-2,2]},hitTesting:true,series:[...series,{id:'cursor',kind:'scatter',data:[{x:100+j,y:.5}]}]});
  let scene;const chart=lib.createChartEngine(spec(0),{render(s){scene=s;},destroy(){}});
  const px=scene.xScale.map(n/2),py=scene.yScale.map(0);
  let t=performance.now();chart.hitTest(px,py,6);const cold=performance.now()-t;
  const update=[],query=[],total=[];
  for(let j=1;j<=25;j++){
    const begin=performance.now();chart.update(spec(j));const after=performance.now();chart.hitTest(px,py,6);const done=performance.now();
    if(j>5){update.push(after-begin);query.push(done-after);total.push(done-begin);}
  }
  let seed=123456;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
  const warm=[];for(let j=0;j<6000;j++){
    const {x,y,width,height}=scene.plot,a=x+width*random(),b=y+height*random();
    t=performance.now();chart.hitTest(a,b,6);if(j>=1000)warm.push(performance.now()-t);
  }
  const hits=scene.hitTargets.length;chart.destroy();
  return {hits,coldQuery:+cold.toFixed(3),update:stats(update),firstQuery:stats(query),updateAndQuery:stats(total),warmQuery:stats(warm)};
}
for(const [points,partitions] of [[10_000,1],[100_000,1],[10_000,8]]){
  const old=baseline?measure(baseline,points,partitions):undefined,next=measure(current,points,partitions);
  if(old&&old.hits!==next.hits)throw Error('Different hit counts');
  console.log(JSON.stringify({pointsPerSeries:points,partitions,baseline:old,current:next}));
}
