import {performance} from 'node:perf_hooks';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

const [kind='scatter',arg='100000',modulePath,hitMode='hits']=process.argv.slice(2);
const n=Number(arg),valid=['line','area','step-line','scatter','bar','bubble','grouped','stacked'];
if(!valid.includes(kind)||!Number.isInteger(n)||n<1||n>1000000||!['hits','no-hits'].includes(hitMode))throw Error('Usage: native-columns.mjs <kind> <count up to 1000000> [compiled index.js path] [hits|no-hits]');
const {ColumnarData,createChartEngine,buildScene,createHitIndex}=await import(modulePath?pathToFileURL(resolve(modulePath)).href:new URL('../dist/index.js',import.meta.url).href);
const x=Float64Array.from({length:n},(_,i)=>i/n);
const y=Float64Array.from({length:n},(_,i)=>i%97===96?NaN:((i*17%1009)/504)-1);
const size=Float64Array.from({length:n},(_,i)=>i%17);
const data=new ColumnarData({x,y,size});
const hitTesting=hitMode==='hits',barLayout=kind==='grouped'||kind==='stacked'?kind:'overlay',nativeKind=barLayout==='overlay'?kind:'bar';
const first={id:'a',kind:nativeKind,data,style:{barWidth:1}};
const series=barLayout==='overlay'?[first]:[first,{...first,id:'b'}];
const config=width=>({width,height:500,xAxis:{domain:[0,1]},yAxis:{domain:[-2.1,2.1]},hitTesting,barLayout,series});
const renderer={render(){},destroy(){}};
function gc(){globalThis.gc?.();globalThis.gc?.();}
function stats(samples){samples.sort((a,b)=>a-b);return {p50:+samples[Math.floor(samples.length*.5)].toFixed(3),p95:+samples[Math.floor(samples.length*.95)].toFixed(3)};}
function memory(){const m=process.memoryUsage();return {heapMiB:+(m.heapUsed/2**20).toFixed(2),arrayBufferMiB:+(m.arrayBuffers/2**20).toFixed(2)};}
gc();const before=memory();
const start=performance.now(),chart=createChartEngine(config(1000),renderer),cold=performance.now()-start;
const query=[420,235,6],updates=[],queries=[];let width=1000;
const warmup=n>=1000000?1:3,iterations=n>=1000000?3:7;
for(let i=0;i<warmup+iterations;i++){
 width=width===1000?1001:1000;
 const t=performance.now();chart.update(config(width));const u=performance.now();
 if(hitTesting)chart.hitTest(...query);
 const q=performance.now();
 if(i>=warmup){updates.push(u-t);if(hitTesting)queries.push(q-u);}
}
gc();const retained=memory();
// Full parity after measurement for bounded cases; larger cases avoid eagerly
// materializing all public hits merely to obtain a retained-memory number.
if(n<=100000){
 const expected=buildScene(config(width));assert.deepEqual(chart.getScene(),expected);
 if(hitTesting)assert.deepEqual(chart.hitTest(...query),createHitIndex(expected).hitTest(...query));
}else if(hitTesting){
 const hit=chart.hitTest(...query);
 if(hit){assert.equal(hit.source.kind,'cartesian');assert.deepEqual(hit.source.point,data.at(hit.source.pointIndex));assert.ok(hit.distance<=query[2]);}
}
chart.destroy();
console.log(JSON.stringify({kind,n,series:series.length,hitTesting,coldMs:+cold.toFixed(3),updateMs:stats(updates),...(hitTesting?{firstQueryMs:stats(queries)}:{}),...(globalThis.gc?{before,retained}:{}),samples:iterations,fullParity:n<=100000}));
