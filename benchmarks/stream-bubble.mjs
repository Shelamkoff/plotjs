import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [arg='100000',mode='gaps',hits='hits',modulePath]=process.argv.slice(2),n=Number(arg),hitTesting=hits==='hits';
if(!Number.isInteger(n)||n<100||n>1000000||!['gaps','continuous','dense'].includes(mode)||!['hits','no-hits'].includes(hits))throw Error('Usage: stream-bubble.mjs <100..1000000> <gaps|continuous|dense> <hits|no-hits> [compiled index.js path]');
const {RingBuffer,ColumnarData,createChartEngine,buildScene}=await import(modulePath?pathToFileURL(resolve(modulePath)).href:new URL('../dist/index.js',import.meta.url).href);
const ring=new RingBuffer(n),row=i=>mode==='dense'?{x:.5,y:.5,size:30}:{x:(i%1009)/1009,y:mode==='gaps'&&i%1001===0?null:(i*17%1013)/1013,size:mode==='gaps'&&i%1001===0?-1:i%31};
ring.appendMany(new ColumnarData({x:Float64Array.from({length:n},(_,i)=>row(i).x),y:Float64Array.from({length:n},(_,i)=>row(i).y??NaN),size:Float64Array.from({length:n},(_,i)=>row(i).size)}));
let committed;const spec=data=>({width:1000,height:500,xAxis:{domain:[0,1]},yAxis:{domain:[0,1]},hitTesting,series:[{id:'a',kind:'bubble',data,sizeDomainMax:30}]});
const chart=createChartEngine(spec(ring.snapshot()),{render(scene){committed=scene;},destroy(){}});
const p=chart.getFrame().plot,q=[p.x+p.width*(mode==='dense'?.5:.42),p.y+p.height*(mode==='dense'?.5:.64),6],updates=[],queries=[],warm=[],snapshots=[];
let initialQueryMs;
if(hitTesting){const t=performance.now();chart.hitTest(...q);initialQueryMs=performance.now()-t;}
const warmup=n>=1000000?3:5,iterations=n>=1000000?5:15;let data;
function stats(values){values.sort((a,b)=>a-b);return {p50:+values[Math.floor(values.length*.5)].toFixed(4),p95:+values[Math.ceil(values.length*.95)-1].toFixed(4)};}
for(let t=0;t<warmup+iterations;t++){
 ring.appendMany(Array.from({length:100},(_,j)=>row(n+t*100+j)));
 const s=performance.now();data=ring.snapshot();const u=performance.now();chart.update(spec(data));const v=performance.now();
 if(hitTesting)chart.hitTest(...q);const w=performance.now();
 if(t>=warmup){snapshots.push(u-s);updates.push(v-u);if(hitTesting)queries.push(w-v);}
 if(hitTesting)for(let j=0;j<20;j++){
  const query=mode==='dense'?q:[p.x+p.width*((t*17+j*31)%100)/100,p.y+p.height*((t*29+j*11)%100)/100,6];
  const start=performance.now();chart.hitTest(...query);if(t>=warmup)warm.push(performance.now()-start);
 }
}
// Let frame-local variables and pending ArrayBuffer reclamation settle
// across task boundaries. This is retained process memory, not peak RSS.
for(let i=0;i<5;i++){await new Promise(resolve=>setImmediate(resolve));globalThis.gc?.();}
await new Promise(resolve=>setImmediate(resolve));
const memory=process.memoryUsage();
const fresh=buildScene({...spec(data),hitTesting:false});assert.deepEqual(committed.marks,fresh.marks);
if(hitTesting){
 const mark=fresh.marks[0],c=mark.coordinates;let nearest=q[2],best=-1,out=0;
 for(let i=0;i<data.length;i++){
  if(data.yAt(i)===null||data.sizeAt(i)===0)continue;
  const x=c[out++],y=c[out++],r=c[out++];
  if(x+r<p.x||x-r>p.x+p.width||y+r<p.y||y-r>p.y+p.height)continue;
  const d=Math.max(0,Math.hypot(q[0]-x,q[1]-y)-r);
  if(d<=nearest){nearest=d;best=i;}
 }
 const actual=chart.hitTest(...q);
 if(best<0)assert.equal(actual,undefined);else{assert.equal(actual.source.pointIndex,best);assert.deepEqual(actual.source.point,data.at(best));assert.equal(actual.distance,nearest);}
}
chart.destroy();
console.log(JSON.stringify({n,mode,hitTesting,batch:100,samples:iterations,snapshotMs:stats(snapshots),updateMs:stats(updates),...(hitTesting?{initialQueryMs:+initialQueryMs.toFixed(4),firstQueryMs:stats(queries),warmQueryMs:stats(warm)}:{}),...(globalThis.gc?{heapMiB:+(memory.heapUsed/2**20).toFixed(2),arrayBufferMiB:+(memory.arrayBuffers/2**20).toFixed(2)}:{}),geometryParity:true,queryOracle:hitTesting}));
