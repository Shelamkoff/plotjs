import {performance} from 'node:perf_hooks';
import * as current from '../dist/index.js';
// Optional independent checkout's compiled index (file URL or absolute path).
const baseline=process.argv[2]?await import(process.argv[2]):undefined;
const n=1_000_000,x=Float64Array.from({length:n},(_,i)=>i),y=Float64Array.from(x,i=>Math.sin(i/50)+(i%7919===0?10:0));
function summarize(times){times.sort((a,b)=>a-b);return {p50:times[Math.floor(times.length/2)],p95:times[Math.ceil(times.length*.95)-1]};}
for(const [version,api] of [...(baseline?[['baseline',baseline]]:[]),['current',current]])for(const algorithm of [undefined,'min-max','lttb']){
 const makeData=()=>new api.ColumnarData({x,y});
 const config=(data,offset)=>({width:1000,height:500,xAxis:{domain:[0,n-1],viewport:[400_000+offset,410_000+offset]},series:[{id:'signal',kind:'line',data,viewportCulling:true,...(algorithm?{sampling:{algorithm,maxPointsPerSegment:1000}}:{})}]});
 const data=makeData();let scene;const cold=[],warm=[];
 for(let i=0;i<5;i++){api.buildScene(config(data,i*10));}
 for(let i=0;i<20;i++){
  const t=performance.now();scene=api.buildScene(config(data,i*100));warm.push(performance.now()-t);
 }
 for(let i=0;i<5;i++){
  const fresh=makeData(),t=performance.now();api.buildScene(config(fresh,i*100));cold.push(performance.now()-t);
 }
 console.log(JSON.stringify({version,n,algorithm:algorithm??'none',vertices:scene.marks.reduce((sum,m)=>sum+m.coordinates.length/2,0),warm:summarize(warm),cold:summarize(cold)}));
}
