import {performance} from 'node:perf_hooks';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import * as current from '../dist/index.js';

// Optional path to another compiled version's index.js, e.g. alpha.14.
const baseline=process.argv[2]?await import(pathToFileURL(resolve(process.argv[2])).href):undefined;
const cases=[{n:100_000,hitTesting:false},{n:100_000,hitTesting:true},{n:1_000_000,hitTesting:false}];
function measure(lib,{n,hitTesting},cached){
  const x=new Float64Array(n),y=new Float64Array(n);
  for(let i=0;i<n;i++){x[i]=i;y[i]=Math.sin(i/50);}
  const data=new lib.ColumnarData({x,y});
  const stable={id:'signal',kind:'line',data};
  const configs=Array.from({length:25},(_,j)=>({width:1000,height:500,xAxis:{domain:[0,n]},yAxis:{domain:[-2,2]},hitTesting,series:[stable,{id:'cursor',kind:'scatter',data:[{x:100+j,y:.5}]}]}));
  let scene,chart;
  if(cached)chart=lib.createChartEngine(configs[0],{render(s){scene=s;},destroy(){}});
  const update=s=>{if(chart)chart.update(s);else scene=lib.buildScene(s);};
  for(let j=0;j<5;j++)update(configs[j]);
  const times=[];
  for(let j=5;j<configs.length;j++){const t=performance.now();update(configs[j]);times.push(performance.now()-t);}
  const vertices=scene.marks.reduce((sum,m)=>sum+m.coordinates.length/2,0),hits=scene.hitTargets?.length??0;
  chart?.destroy();times.sort((a,b)=>a-b);
  return {p50:+((times[9]+times[10])/2).toFixed(3),p95:+times[Math.ceil(times.length*.95)-1].toFixed(3),vertices,hits};
}
for(const c of cases){
  const old=baseline?measure(baseline,c,true):measure(current,c,false);
  const next=measure(current,c,true);
  if(old.vertices!==next.vertices||old.hits!==next.hits)throw Error('Different workloads');
  console.log(JSON.stringify({...c,baseline:old,current:next,source:baseline?'previous engine':'fresh standalone build'}));
}
