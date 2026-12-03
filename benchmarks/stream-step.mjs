import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [arg='100000',gapMode='gaps',step='middle',hits='hits',modulePath]=process.argv.slice(2),n=Number(arg),hitTesting=hits==='hits';
if(!Number.isInteger(n)||n<100||n>1000000||!['gaps','continuous'].includes(gapMode)||!['before','after','middle'].includes(step)||!['hits','no-hits'].includes(hits))throw Error('Usage: stream-step.mjs <100..1000000> <gaps|continuous> <before|after|middle> <hits|no-hits> [compiled index.js path]');
const {RingBuffer,ColumnarData,createChartEngine,buildScene}=await import(modulePath?pathToFileURL(resolve(modulePath)).href:new URL('../dist/index.js',import.meta.url).href);
const ring=new RingBuffer(n),row=i=>({x:(i%1009)/1009,y:gapMode==='gaps'&&i%1001===0?null:(i*17%1013)/1013});
ring.appendMany(new ColumnarData({x:Float64Array.from({length:n},(_,i)=>row(i).x),y:Float64Array.from({length:n},(_,i)=>row(i).y??NaN)}));
let committed;const spec=data=>({width:1000,height:500,xAxis:{domain:[0,1]},yAxis:{domain:[0,1]},hitTesting,series:[{id:'a',kind:'step-line',step,data}]});
const chart=createChartEngine(spec(ring.snapshot()),{render(scene){committed=scene;},destroy(){}});
const p=chart.getFrame().plot,q=[p.x+p.width*.42,p.y+p.height*.64,6],updates=[],queries=[],snapshots=[];
if(hitTesting)chart.hitTest(...q);
const warmup=n>=1000000?3:5,iterations=n>=1000000?5:15;let data;
function stats(values){values.sort((a,b)=>a-b);return {p50:+values[Math.floor(values.length*.5)].toFixed(4),p95:+values[Math.ceil(values.length*.95)-1].toFixed(4)};}
for(let t=0;t<warmup+iterations;t++){
 ring.appendMany(Array.from({length:100},(_,j)=>row(n+t*100+j)));
 const s=performance.now();data=ring.snapshot();const u=performance.now();chart.update(spec(data));const v=performance.now();
 if(hitTesting)chart.hitTest(...q);const w=performance.now();
 if(t>=warmup){snapshots.push(u-s);updates.push(v-u);if(hitTesting)queries.push(w-v);}
}
globalThis.gc?.();globalThis.gc?.();const memory=process.memoryUsage();
const fresh=buildScene({...spec(data),hitTesting:false});assert.deepEqual(committed.marks,fresh.marks);
if(hitTesting){
 // Independent scalar oracle: pick only real source vertices from fresh marks.
 const stride=step==='middle'?6:4;let nearest=q[2],best=-1,rowIndex=0;
 for(const mark of fresh.marks){
  const c=mark.coordinates,r=mark.type==='dots'?mark.radius:0;
  for(let j=0;j<c.length;j+=stride){
   while(data.yAt(rowIndex)===null)rowIndex++;
   const x=c[j],y=c[j+1],i=rowIndex++;
   if(x+r<p.x||x-r>p.x+p.width||y+r<p.y||y-r>p.y+p.height)continue;
   const d=Math.max(0,Math.hypot(q[0]-x,q[1]-y)-r);
   if(d<=nearest){nearest=d;best=i;}
  }
 }
 const actual=chart.hitTest(...q);
 if(best<0)assert.equal(actual,undefined);else{assert.equal(actual.source.pointIndex,best);assert.deepEqual(actual.source.point,data.at(best));assert.equal(actual.distance,nearest);}
}
chart.destroy();
console.log(JSON.stringify({n,gapMode,step,hitTesting,batch:100,samples:iterations,snapshotMs:stats(snapshots),updateMs:stats(updates),...(hitTesting?{firstQueryMs:stats(queries)}:{}),...(globalThis.gc?{heapMiB:+(memory.heapUsed/2**20).toFixed(2),arrayBufferMiB:+(memory.arrayBuffers/2**20).toFixed(2)}:{}),geometryParity:true,queryOracle:hitTesting}));
