import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [arg='100000',mode='reuse',modulePath]=process.argv.slice(2),n=Number(arg);
if(!Number.isInteger(n)||n<100||n>1000000||!['reuse','resize','new-source'].includes(mode))throw Error('Usage: bubble-cache.mjs <100..1000000> <reuse|resize|new-source> [compiled index.js path]');
const {ColumnarData,createChartEngine,buildScene}=await import(modulePath?pathToFileURL(resolve(modulePath)).href:new URL('../dist/index.js',import.meta.url).href);
const x=Float64Array.from({length:n},(_,i)=>i/n),y=Float64Array.from({length:n},(_,i)=>i%97===96?NaN:((i*17%1009)/1009)),size=Float64Array.from({length:n},(_,i)=>i%97===96?-1:i%31);
const makeData=()=>new ColumnarData({x,y,size});
let data=makeData(),last;
const spec=(data,width,label)=>({width,height:500,xAxis:{domain:[0,1]},yAxis:{domain:[0,1]},hitTesting:true,series:[{id:'a',kind:'bubble',data,label,style:{radius:4},sizeDomainMax:30}]});
let recorded;
const renderer={render(scene){recorded=scene;},destroy(){}};
const start=performance.now(),chart=createChartEngine(spec(data,1000,'initial'),renderer),coldMs=performance.now()-start;
const p=chart.getFrame().plot,q=[p.x+p.width*.42,p.y+p.height*.64,6];
chart.hitTest(...q);
const warmup=n>=1000000?3:5,iterations=n>=1000000?5:15,updates=[],queries=[],sources=[];
function stats(values){values.sort((a,b)=>a-b);return {p50:+values[Math.floor(values.length*.5)].toFixed(4),p95:+values[Math.ceil(values.length*.95)-1].toFixed(4)};}
for(let t=0;t<warmup+iterations;t++){
 const s=performance.now();if(mode==='new-source')data=makeData();const u=performance.now();
 last=spec(data,mode==='resize'?1000+t%2:1000,'frame '+t);
 chart.update(last);const v=performance.now();chart.hitTest(...q);const w=performance.now();
 if(t>=warmup){sources.push(u-s);updates.push(v-u);queries.push(w-v);}
}
globalThis.gc?.();globalThis.gc?.();const memory=process.memoryUsage();
const fresh=buildScene({...last,hitTesting:false});assert.deepEqual(recorded.marks,fresh.marks);
const mark=fresh.marks[0],c=mark.coordinates;let nearest=q[2],best=-1,out=0;
for(let i=0;i<data.length;i++){
 if(data.yAt(i)===null||data.sizeAt(i)===0)continue;
 const x=c[out++],y=c[out++],r=c[out++];
 const plot=fresh.plot;if(x+r<plot.x||x-r>plot.x+plot.width||y+r<plot.y||y-r>plot.y+plot.height)continue;
 const d=Math.max(0,Math.hypot(q[0]-x,q[1]-y)-r);
 if(d<=nearest){nearest=d;best=i;}
}
const actual=chart.hitTest(...q);
 if(best<0)assert.equal(actual,undefined);else{assert.equal(actual.source.pointIndex,best);assert.deepEqual(actual.source.point,data.at(best));assert.equal(actual.distance,nearest);}
chart.destroy();
console.log(JSON.stringify({n,mode,samples:iterations,coldMs:+coldMs.toFixed(4),sourceMs:stats(sources),updateMs:stats(updates),queryMs:stats(queries),...(globalThis.gc?{heapMiB:+(memory.heapUsed/2**20).toFixed(2),arrayBufferMiB:+(memory.arrayBuffers/2**20).toFixed(2)}:{}),geometryParity:true,queryOracle:true}));
