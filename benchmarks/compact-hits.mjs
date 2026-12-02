import {performance} from 'node:perf_hooks';
import assert from 'node:assert/strict';
import {RingBuffer,createChartEngine,buildScene,createHitIndex} from '../dist/index.js';
function percentiles(values){values.sort((a,b)=>a-b);return {p50:+values[Math.floor(values.length*.5)].toFixed(4),p95:+values[Math.floor(values.length*.95)].toFixed(4)};}
const size=process.argv[2]===undefined?undefined:Number(process.argv[2]),gapMode=process.argv[3];
for(const n of [10000,100000])for(const gaps of [false,true]){
 if((size!==undefined&&n!==size)||(gapMode!==undefined&&gaps!==(gapMode==='gaps')))continue;
 const ring=new RingBuffer(n),row=i=>({x:(i%1009)/1009,y:gaps&&i%1001===0?null:(i*17%1013)/1013});
 ring.appendMany(Array.from({length:n},(_,i)=>row(i)));
 const spec=()=>({width:1000,height:500,hitTesting:true,xAxis:{domain:[0,1]},yAxis:{domain:[0,1]},series:[{id:'a',kind:'line',data:ring.snapshot()}]});
 globalThis.gc?.();globalThis.gc?.();
 const chart=createChartEngine(spec(),{render(){},destroy(){}});const p=chart.getFrame().plot;
 chart.hitTest(p.x+p.width*.42,p.y+p.height*.64,6);
 const update=[],first=[],combined=[],warm=[];
 for(let t=0;t<45;t++){
  ring.appendMany(Array.from({length:100},(_,j)=>row(n+t*100+j)));const next=spec();
  const start=performance.now();chart.update(next);const rendered=performance.now();
  chart.hitTest(p.x+p.width*.42,p.y+p.height*.64,6);const queried=performance.now();
  if(t>=10){update.push(rendered-start);first.push(queried-rendered);combined.push(queried-start);}
  for(let j=0;j<20;j++){
   const x=p.x+p.width*((t*17+j*31)%100)/100,y=p.y+p.height*((t*29+j*11)%100)/100,start=performance.now();chart.hitTest(x,y,6);if(t>=10)warm.push(performance.now()-start);
  }
 }
 globalThis.gc?.();globalThis.gc?.();const after=process.memoryUsage();
 const expected=buildScene(spec()),fresh=createHitIndex(expected);
 for(const q of [[p.x,p.y,0],[p.x+p.width*.42,p.y+p.height*.64,6],[p.x+p.width,p.y+p.height,Number.MAX_VALUE]])assert.deepEqual(chart.hitTest(...q),fresh.hitTest(...q));
 assert.deepEqual(chart.getScene(),expected);chart.destroy();
 console.log(JSON.stringify({n,gaps,update:percentiles(update),first:percentiles(first),combined:percentiles(combined),warm:percentiles(warm),...(globalThis.gc?{heapMiB:+(after.heapUsed/2**20).toFixed(2),arrayBufferMiB:+(after.arrayBuffers/2**20).toFixed(2)}:{})}));
}
