import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
const [arg='100000',mode='resize',alignment='aligned',hits='hits',modulePath]=process.argv.slice(2),n=Number(arg),hitTesting=hits==='hits';
if(!Number.isInteger(n)||n<256||n>1000000||!['reuse','resize','replace'].includes(mode)||!['aligned','disjoint','mixed'].includes(alignment)||!['hits','no-hits'].includes(hits))throw Error('Usage: stacked-bar.mjs <256..1000000> <reuse|resize|replace> <aligned|disjoint|mixed> <hits|no-hits> [compiled index.js path]');
const path=modulePath?resolve(modulePath):fileURLToPath(new URL('../dist/index.js',import.meta.url));
const {ColumnarData,createChartEngine,buildScene,createRegistry}=await import(pathToFileURL(path).href);
const {prepareBars}=await import(pathToFileURL(join(dirname(path),'bar-layout.js')).href);
const {resolveTheme,resolveStyle}=await import(pathToFileURL(join(dirname(path),'theme.js')).href);
const make=(series,shift=0)=>new ColumnarData({x:Float64Array.from({length:n},(_,i)=>(i+(alignment==='disjoint'?series*n:alignment==='mixed'?series*Math.floor(n/3):0))/(4*n)),y:Float64Array.from({length:n},(_,i)=>i%97===96?NaN:((i*17+series*11+shift)%1009/1009-.5)*.4)});
let data=[make(0),make(1),make(2)],recorded;
const spec=(width,label)=>({width,height:500,xAxis:{domain:[0,1]},yAxis:{domain:[-1,1]},barLayout:'stacked',hitTesting,series:data.map((d,i)=>({id:String(i),kind:'bar',data:d,label,style:{barWidth:1}}))});
const start=performance.now(),chart=createChartEngine(spec(1000,'initial'),{render(scene){recorded=scene;},destroy(){}}),coldMs=performance.now()-start;
const p=chart.getFrame().plot,q=[p.x+p.width*.16,p.y+p.height*.49,6];
if(hitTesting)chart.hitTest(...q);
const warmup=n>=1000000?1:3,samples=n>=1000000?3:7,updates=[],queries=[],sources=[];let last;
function stats(values){values.sort((a,b)=>a-b);return {p50:+values[Math.floor(values.length*.5)].toFixed(4),p95:+values[Math.ceil(values.length*.95)-1].toFixed(4)};}
for(let t=0;t<warmup+samples;t++){
 const s=performance.now();if(mode==='replace')data[0]=make(0,t+1);
 const u=performance.now();last=spec(mode==='resize'?1000+(t+1)%2:1000,'frame '+t);chart.update(last);const v=performance.now();
 if(hitTesting)chart.hitTest(...q);const w=performance.now();
 if(t>=warmup){sources.push(u-s);updates.push(v-u);if(hitTesting)queries.push(w-v);}
}
for(let i=0;i<5;i++){await new Promise(resolve=>setImmediate(resolve));globalThis.gc?.();}
await new Promise(resolve=>setImmediate(resolve));const memory=process.memoryUsage();
const theme=resolveTheme(),registry=createRegistry(),definitions=last.series.map((s,i)=>({series:s,definition:registry.get('bar'),style:resolveStyle(theme,i,s.style)}));
const begin=performance.now(),plan=prepareBars(definitions,'stacked',theme.barGap,()=> 'linear'),prepareMs=performance.now()-begin;
let preparedBytes=0;
for(const prepared of plan.bars.values())preparedBytes+=(prepared.endpoints??prepared.segments).byteLength;
const fresh=buildScene({...last,hitTesting:false});assert.deepEqual(recorded.marks,fresh.marks);
// Independent legacy Kahan reference and exact rectangular geometry oracle.
const totals=new Map();let nearest=q[2],best;
for(const [i,source] of data.entries()){
 const c=fresh.marks[i].coordinates;let out=0;
 for(let j=0;j<source.length;j++){
  const value=source.yAt(j);if(value===null)continue;
  const logicalX=source.xAt(j);
  let t=totals.get(logicalX);if(!t)totals.set(logicalX,t=[0,0,0,0]);
  const lane=value<0?2:0,previous=t[lane];let next=previous;
  if(value!==0){const adjusted=Math.abs(value)-t[lane+1];next=previous+adjusted;t[lane+1]=(next-previous)-adjusted;t[lane]=next;}
  const from=value<0&&previous!==0?-previous:previous,to=value<0&&next!==0?-next:next;
  const x=c[out++],y=c[out++],w=c[out++],h=c[out++],a=fresh.yScale.map(from),b=fresh.yScale.map(to);
  assert.equal(y,Math.min(a,b));assert.equal(h,Math.abs(a-b));assert.equal(w,1);
  if(!hitTesting||x+w<p.x||x>p.x+p.width||y+h<p.y||y>p.y+p.height)continue;
  const d=Math.hypot(Math.max(0,x-q[0],q[0]-(x+w)),Math.max(0,y-q[1],q[1]-(y+h)));
  if(d<=nearest){nearest=d;best={source:{kind:'cartesian',seriesId:String(i),pointIndex:j,point:source.at(j)},geometry:{kind:'rect',x,y,width:w,height:h},distance:d};}
 }
 assert.equal(out,c.length);
}
if(hitTesting)assert.deepEqual(chart.hitTest(...q),best);
chart.destroy();
console.log(JSON.stringify({n,series:3,mode,alignment,hitTesting,samples,coldMs:+coldMs.toFixed(4),prepareMs:+prepareMs.toFixed(4),preparedBytes,sourceMs:stats(sources),updateMs:stats(updates),...(hitTesting?{firstQueryMs:stats(queries)}:{}),heapMiB:+(memory.heapUsed/2**20).toFixed(2),arrayBufferMiB:+(memory.arrayBuffers/2**20).toFixed(2),geometryParity:true,endpointOracle:true,queryOracle:hitTesting}));
