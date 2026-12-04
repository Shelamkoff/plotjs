import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [arg='100000',layout='grouped',mode='fragmented',hits='hits',modulePath]=process.argv.slice(2),n=Number(arg),hitTesting=hits==='hits';
if(!Number.isInteger(n)||n<100||n>1000000||!['overlay','grouped'].includes(layout)||!['fragmented','continuous'].includes(mode)||!['hits','no-hits'].includes(hits))throw Error('Usage: fragmented-bar.mjs <100..1000000> <overlay|grouped> <fragmented|continuous> <hits|no-hits> [compiled index.js path]');
const {RingBuffer,ColumnarData,LinearScale,createChartEngine,buildScene}=await import(modulePath?pathToFileURL(resolve(modulePath)).href:new URL('../dist/index.js',import.meta.url).href);
const members=layout==='grouped'?2:1;
const row=(i,j)=>({x:i/(n+5000),y:mode==='fragmented'&&(i+j)%2?null:((i*17%1013)/1013-.5)*.4,size:i});
const rings=Array.from({length:members},(_,j)=>{const r=new RingBuffer(n);r.appendMany(new ColumnarData({x:Float64Array.from({length:n},(_,i)=>row(i,j).x),y:Float64Array.from({length:n},(_,i)=>row(i,j).y??NaN),size:Float64Array.from({length:n},(_,i)=>i)}));return r;});
let committed;
const spec=data=>({width:1000,height:500,xAxis:{domain:[0,1]},yAxis:{domain:[-1,1]},barLayout:layout,hitTesting,series:data.map((d,j)=>({id:String(j),kind:'bar',data:d,baseline:j*.1,style:{barWidth:j+1}}))});
const chart=createChartEngine(spec(rings.map(r=>r.snapshot())),{render(scene){committed=scene;},destroy(){}});
const p=chart.getFrame().plot,q=[p.x+p.width*.42,p.y+p.height*.54,6],updates=[],queries=[],snapshots=[];
let initialQueryMs,projections=0,projectionCount=0;
if(hitTesting){const t=performance.now();chart.hitTest(...q);initialQueryMs=performance.now()-t;}
const warmup=8,iterations=15;let data;
function stats(values){values.sort((a,b)=>a-b);return {p50:+values[Math.floor(values.length*.5)].toFixed(4),p95:+values[Math.ceil(values.length*.95)-1].toFixed(4)};}
for(let t=0;t<warmup+iterations;t++){
 for(let j=0;j<members;j++)rings[j].appendMany(Array.from({length:100},(_,i)=>row(n+t*100+i,j)));
 const s=performance.now();data=rings.map(r=>r.snapshot());const u=performance.now();chart.update(spec(data));const v=performance.now();
 if(hitTesting)chart.hitTest(...q);const w=performance.now();
 if(t>=warmup){snapshots.push(u-s);updates.push(v-u);if(hitTesting)queries.push(w-v);}
}
// Count projections in a separate frame so the measurement itself does not
// change the timed update workload.
for(let j=0;j<members;j++)rings[j].appendMany(Array.from({length:100},(_,i)=>row(n+(warmup+iterations)*100+i,j)));
data=rings.map(r=>r.snapshot());const original=LinearScale.prototype.map;LinearScale.prototype.map=function(value){projectionCount++;return original.call(this,value);};
try{chart.update(spec(data));projections=projectionCount;}finally{LinearScale.prototype.map=original;}
if(hitTesting)chart.hitTest(...q);
for(let i=0;i<5;i++){await new Promise(resolve=>setImmediate(resolve));globalThis.gc?.();}
await new Promise(resolve=>setImmediate(resolve));const memory=process.memoryUsage();
const fresh=buildScene({...spec(data),hitTesting:false});assert.deepEqual(committed.marks,fresh.marks);
if(hitTesting){
 let nearest=q[2],best;
 for(let j=0;j<members;j++){
  const c=fresh.marks[j].coordinates;let out=0;
  for(let i=0;i<data[j].length;i++){
   if(data[j].yAt(i)===null)continue;
   const x=c[out++],y=c[out++],w=c[out++],h=c[out++];
   if(x+w<p.x||x>p.x+p.width||y+h<p.y||y>p.y+p.height)continue;
   const d=Math.hypot(Math.max(0,x-q[0],q[0]-(x+w)),Math.max(0,y-q[1],q[1]-(y+h)));
   if(d<=nearest){nearest=d;best={j,i};}
  }
 }
 const actual=chart.hitTest(...q);
 if(!best)assert.equal(actual,undefined);else{assert.equal(actual.source.seriesId,String(best.j));assert.equal(actual.source.pointIndex,best.i);assert.deepEqual(actual.source.point,data[best.j].at(best.i));assert.equal(actual.distance,nearest);}
}
chart.destroy();
console.log(JSON.stringify({n,members,layout,mode,hitTesting,batch:100,samples:iterations,projections,snapshotMs:stats(snapshots),updateMs:stats(updates),...(hitTesting?{initialQueryMs:+initialQueryMs.toFixed(4),firstQueryMs:stats(queries)}:{}),...(globalThis.gc?{heapMiB:+(memory.heapUsed/2**20).toFixed(2),arrayBufferMiB:+(memory.arrayBuffers/2**20).toFixed(2)}:{}),geometryParity:true,queryOracle:hitTesting}));
