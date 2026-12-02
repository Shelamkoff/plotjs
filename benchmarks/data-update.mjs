import {performance} from 'node:perf_hooks';
import {appendSeriesData} from '../dist/index.js';
const old=Array.from({length:1_000_000},(_,x)=>({x,y:x%100}));
const added=Array.from({length:100},(_,i)=>({x:old.length+i,y:i}));
const spec={width:800,height:400,series:[{id:'a',kind:'line',data:old}]};
for(const maxPoints of [1_000,10_000,100_000,undefined]){
  const run=()=>appendSeriesData(spec,'a',added,maxPoints===undefined?{}:{maxPoints});
  for(let i=0;i<5;i++)run();
  const times=[];
  for(let i=0;i<25;i++){
    const start=performance.now();const result=run();times.push(performance.now()-start);
    if(result.series[0].data.length!==(maxPoints??old.length+added.length))throw Error('Incorrect length');
  }
  times.sort((a,b)=>a-b);
  console.log(JSON.stringify({retained:maxPoints??old.length+added.length,p50:times[12],p95:times[23]}));
}
