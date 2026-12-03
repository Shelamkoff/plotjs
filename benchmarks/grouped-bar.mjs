import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [arg='100000',mode='reuse',hits='hits',modulePath]=process.argv.slice(2),n=Number(arg),hitTesting=hits==='hits';
if(!Number.isInteger(n)||n<256||n>1000000||!['reuse','resize','replace','fifo'].includes(mode)||!['hits','no-hits'].includes(hits))throw Error('Usage: grouped-bar.mjs <256..1000000> <reuse|resize|replace|fifo> <hits|no-hits> [compiled index.js path]');
const {RingBuffer,ColumnarData,createChartEngine,buildScene}=await import(modulePath?pathToFileURL(resolve(modulePath)).href:new URL('../dist/index.js',import.meta.url).href);
const row=i=>({x:i/(n+10000),y:i%97===96?null:((i*17%1009)/1009-.5)*.4});
const make=offset=>new ColumnarData({x:Float64Array.from({length:n},(_,i)=>row(i+offset).x),y:Float64Array.from({length:n},(_,i)=>row(i+offset).y??NaN)});
const ring=mode==='fifo'?new RingBuffer(n):undefined;ring?.appendMany(make(0));
let a=ring?ring.snapshot():make(0),b=make(0),recorded;
const spec=(width,label)=>({width,height:500,xAxis:{domain:[0,1]},yAxis:{domain:[-1,1]},barLayout:'grouped',hitTesting,series:[{id:'a',kind:'bar',data:a,label,style:{barWidth:1}},{id:'b',kind:'bar',data:b,style:{barWidth:2},baseline:.1}]});
const start=performance.now(),chart=createChartEngine(spec(1000,'initial'),{render(scene){recorded=scene;},destroy(){}}),coldMs=performance.now()-start;
const p=chart.getFrame().plot,q=[p.x+p.width*.42,p.y+p.height*.49,6];
if(hitTesting)chart.hitTest(...q);
const warmup=n>=1000000?2:4,samples=n>=1000000?3:9,updates=[],queries=[],sources=[];let last;
function stats(values){values.sort((a,b)=>a-b);return {p50:+values[Math.floor(values.length*.5)].toFixed(4),p95:+values[Math.ceil(values.length*.95)-1].toFixed(4)};}
for(let t=0;t<warmup+samples;t++){
 const s=performance.now();if(mode==='replace')a=make(t+1);if(ring){ring.appendMany(Array.from({length:100},(_,j)=>row(n+t*100+j)));a=ring.snapshot();}
 const u=performance.now();last=spec(mode==='resize'?1000+(t+1)%2:1000,'frame '+t);chart.update(last);const v=performance.now();
 if(hitTesting)chart.hitTest(...q);const w=performance.now();
 if(t>=warmup){sources.push(u-s);updates.push(v-u);if(hitTesting)queries.push(w-v);}
}
for(let i=0;i<5;i++){await new Promise(resolve=>setImmediate(resolve));globalThis.gc?.();}
await new Promise(resolve=>setImmediate(resolve));const memory=process.memoryUsage();
const fresh=buildScene({...last,hitTesting:false});assert.deepEqual(recorded.marks,fresh.marks);
let nearest=q[2],best,ordinal=0;
if(hitTesting)for(const [i,source] of [a,b].entries()){
 const c=fresh.marks[i].coordinates;let out=0;
 for(let j=0;j<source.length;j++){
  if(source.yAt(j)===null)continue;
  const x=c[out++],y=c[out++],w=c[out++],h=c[out++];ordinal++;
  if(x+w<p.x||x>p.x+p.width||y+h<p.y||y>p.y+p.height)continue;
  const d=Math.hypot(Math.max(0,x-q[0],q[0]-(x+w)),Math.max(0,y-q[1],q[1]-(y+h)));
  if(d<=nearest){nearest=d;best={source:{kind:'cartesian',seriesId:i===0?'a':'b',pointIndex:j,point:source.at(j)},geometry:{kind:'rect',x,y,width:w,height:h},distance:d};}
 }
}
if(hitTesting)assert.deepEqual(chart.hitTest(...q),best);
chart.destroy();
console.log(JSON.stringify({n,series:2,mode,hitTesting,samples,coldMs:+coldMs.toFixed(4),sourceMs:stats(sources),updateMs:stats(updates),...(hitTesting?{firstQueryMs:stats(queries)}:{}),heapMiB:+(memory.heapUsed/2**20).toFixed(2),arrayBufferMiB:+(memory.arrayBuffers/2**20).toFixed(2),geometryParity:true,queryOracle:hitTesting}));
