import { performance } from 'node:perf_hooks';
import { buildScene } from '../dist/index.js';
const counts=[1000,10000,100000];
for(const count of counts){
  const series=[{id:'signal',kind:'line',data:Array.from({length:count},(_,x)=>({x,y:Math.sin(x/100)}))}];
  const spec={width:1000,height:500,series};
  for(let i=0;i<5;i++)buildScene(spec);
  const samples=[];
  for(let i=0;i<25;i++){const start=performance.now();const scene=buildScene(spec);samples.push(performance.now()-start);if(scene.marks[0].coordinates.length!==count*2)throw new Error('Incomplete geometry');}
  samples.sort((a,b)=>a-b);
  console.log(`${count.toLocaleString('en-US')} points: p50 ${samples[12].toFixed(2)} ms, p95 ${samples[23].toFixed(2)} ms (scene only)`);
}
