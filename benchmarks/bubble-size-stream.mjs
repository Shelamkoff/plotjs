import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [arg='1000000',mode='gaps',modulePath]=process.argv.slice(2),n=Number(arg);
if(!Number.isInteger(n)||n<100||n>1000000||!['gaps','continuous','auto'].includes(mode))throw Error('Usage: bubble-size-stream.mjs <100..1000000> <gaps|continuous|auto> [compiled index.js path]');
const {RingBuffer,ColumnarData,createChartEngine,buildScene}=await import(modulePath?pathToFileURL(resolve(modulePath)).href:new URL('../dist/index.js',import.meta.url).href);
const ring=new RingBuffer(n),row=i=>({x:(i%1009)/1009,y:mode==='gaps'&&i%1001===0?null:(i*17%1013)/1013,size:mode==='gaps'&&i%1001===0?-1:i%31});
ring.appendMany(new ColumnarData({x:Float64Array.from({length:n},(_,i)=>row(i).x),y:Float64Array.from({length:n},(_,i)=>row(i).y??NaN),size:Float64Array.from({length:n},(_,i)=>row(i).size)}));
const spec=data=>({width:1000,height:500,xAxis:{domain:[0,1]},yAxis:{domain:[0,1]},hitTesting:true,series:[{id:'a',kind:'bubble',data,...(mode==='auto'?{}:{sizeDomainMax:30})}]});
let recorded,data=ring.snapshot();
const chart=createChartEngine(spec(data),{render(scene){recorded=scene;},destroy(){}});
const p=chart.getFrame().plot,q=[p.x+p.width*.42,p.y+p.height*.64,6];chart.hitTest(...q);
const warmup=n>=1000000?3:5,iterations=n>=1000000?7:15,updates=[],queries=[],snapshots=[];
function stats(values){values.sort((a,b)=>a-b);return {p50:+values[Math.floor(values.length*.5)].toFixed(4),p95:+values[Math.ceil(values.length*.95)-1].toFixed(4)};}
for(let t=0;t<warmup+iterations;t++){
 ring.appendMany(Array.from({length:100},(_,i)=>row(n+t*100+i)));
 const s=performance.now();data=ring.snapshot();const u=performance.now();chart.update(spec(data));const v=performance.now();chart.hitTest(...q);const w=performance.now();
 if(t>=warmup){snapshots.push(u-s);updates.push(v-u);queries.push(w-v);}
}
// Separate untimed access-count probe, to avoid measuring monkeypatched methods.
ring.appendMany(Array.from({length:100},(_,i)=>row(n+(warmup+iterations)*100+i)));data=ring.snapshot();
const original=ColumnarData.prototype.sizeAt;let sizeReads=0;ColumnarData.prototype.sizeAt=function(i){sizeReads++;return original.call(this,i);};
try{chart.update(spec(data));}finally{ColumnarData.prototype.sizeAt=original;}
const actual=chart.hitTest(...q);
for(let i=0;i<5;i++){await new Promise(resolve=>setImmediate(resolve));globalThis.gc?.();}
await new Promise(resolve=>setImmediate(resolve));const memory=process.memoryUsage();
const fresh=buildScene({...spec(data),hitTesting:false});assert.deepEqual(recorded.marks,fresh.marks);
const c=fresh.marks[0].coordinates;let nearest=q[2],best=-1,out=0;
for(let i=0;i<data.length;i++){
 if(data.yAt(i)===null||data.sizeAt(i)===0)continue;
 const x=c[out++],y=c[out++],r=c[out++];
 if(x+r<p.x||x-r>p.x+p.width||y+r<p.y||y-r>p.y+p.height)continue;
 const d=Math.max(0,Math.hypot(q[0]-x,q[1]-y)-r);if(d<=nearest){nearest=d;best=i;}
}
if(best<0)assert.equal(actual,undefined);else{assert.equal(actual.source.pointIndex,best);assert.deepEqual(actual.source.point,data.at(best));assert.equal(actual.distance,nearest);}
chart.destroy();
console.log(JSON.stringify({n,mode,batch:100,samples:iterations,sizeReads,snapshotMs:stats(snapshots),updateMs:stats(updates),firstQueryMs:stats(queries),...(globalThis.gc?{heapMiB:+(memory.heapUsed/2**20).toFixed(2),arrayBufferMiB:+(memory.arrayBuffers/2**20).toFixed(2)}:{}),geometryParity:true,queryOracle:true}));
