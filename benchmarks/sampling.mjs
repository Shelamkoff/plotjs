import {performance} from 'node:perf_hooks';
import {ColumnarData,buildScene} from '../dist/index.js';
for(const n of [100_000,1_000_000]){
  const x=Float64Array.from({length:n},(_,i)=>i),y=Float64Array.from(x,i=>Math.sin(i/50)+(i%7919===0?10:0));
  const data=new ColumnarData({x,y});
  for(const algorithm of [undefined,'min-max','lttb']){
    const spec={width:1000,height:500,series:[{id:'a',kind:'line',data,...(algorithm?{sampling:{algorithm,maxPointsPerSegment:1000}}:{})}]};
    const run=()=>buildScene(spec);
    for(let i=0;i<5;i++)run();
    const samples=[];let scene;
    for(let i=0;i<20;i++){const start=performance.now();scene=run();samples.push(performance.now()-start);}
    samples.sort((a,b)=>a-b);
    const vertices=scene.marks.reduce((sum,m)=>sum+m.coordinates.length/2,0),bytes=scene.marks.reduce((sum,m)=>sum+m.coordinates.byteLength,0);
    console.log(JSON.stringify({n,algorithm:algorithm??'none',vertices,coordinateBytes:bytes,p50:(samples[9]+samples[10])/2,p95:samples[18]}));
  }
}
