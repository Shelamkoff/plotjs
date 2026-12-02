import {performance} from 'node:perf_hooks';
import {ColumnarData,buildScene} from '../dist/index.js';
const n=1_000_000,x=Float64Array.from({length:n},(_,i)=>i),y=Float64Array.from(x,i=>Math.sin(i/50)+(i%7919===0?10:0));
const data=new ColumnarData({x,y});
for(const viewportCulling of [false,true])for(const algorithm of [undefined,'min-max','lttb']){
 const spec={width:1000,height:500,xAxis:{domain:[0,n-1],viewport:[400_000,410_000]},series:[{id:'signal',kind:'line',data,viewportCulling,...(algorithm?{sampling:{algorithm,maxPointsPerSegment:1000}}:{})}]};
 for(let i=0;i<5;i++)buildScene(spec);
 const times=[];let scene;
 for(let i=0;i<15;i++){const t=performance.now();scene=buildScene(spec);times.push(performance.now()-t);}
 times.sort((a,b)=>a-b);
 console.log(JSON.stringify({n,viewportCulling,algorithm:algorithm??'none',vertices:scene.marks.reduce((sum,m)=>sum+m.coordinates.length/2,0),p50:times[7],p95:times[14]}));
}
