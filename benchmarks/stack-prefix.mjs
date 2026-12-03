import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
const [arg='100000',mode='small-tail',hits='hits',modulePath]=process.argv.slice(2),n=Number(arg),hitTesting=hits==='hits';
if(!Number.isInteger(n)||n<256||n>1000000||!['small-tail','tail','unordered-tail','head','truncate'].includes(mode)||!['hits','no-hits'].includes(hits))throw Error('Usage: stack-prefix.mjs <256..1000000> <small-tail|tail|unordered-tail|head|truncate> <hits|no-hits> [compiled index.js path]');
const path=modulePath?resolve(modulePath):fileURLToPath(new URL('../dist/index.js',import.meta.url));
const {ColumnarData,createChartEngine,buildScene}=await import(pathToFileURL(path).href);
const {StackTotals}=await import(pathToFileURL(join(dirname(path),'stack-totals.js')).href);
const tailSize=mode==='small-tail'||mode==='unordered-tail'?100:n;
const make=(series,shift=0)=>{
 const count=series===2?tailSize:n;
 return new ColumnarData({x:Float64Array.from({length:count},(_,i)=>{
  let row=series===2&&count<n?Math.floor(i*(n-1)/(count-1)):i;
  if(mode==='unordered-tail'&&series===0)row=i%2===0&&i+1<count?i+1:i%2?i-1:i;
  return row/n;
 }),y:Float64Array.from({length:count},(_,i)=>i%97===96?NaN:((i*17+series*11+shift)%1009/1009-.5)*.4)});
};
const data=[make(0),make(1),make(2)];let recorded;
const spec=(truncate=false)=>({width:1000,height:500,xAxis:{domain:[0,1]},yAxis:{domain:[-1,1]},barLayout:'stacked',hitTesting,series:data.slice(0,truncate?2:3).map((d,i)=>({id:String(i),kind:'bar',data:d,style:{barWidth:1}}))});
const chart=createChartEngine(spec(),{render(scene){recorded=scene;},destroy(){}});
const plot=chart.getFrame().plot,q=[plot.x+plot.width*.42,plot.y+plot.height*.49,6];
if(hitTesting)chart.hitTest(...q);
const warmup=n>=1000000?1:3,samples=n>=1000000?3:7,updates=[],queries=[],sources=[];let last;
function stats(values){values.sort((a,b)=>a-b);return {p50:+values[Math.floor(values.length*.5)].toFixed(4),p95:+values[Math.ceil(values.length*.95)-1].toFixed(4)};}
for(let t=0;t<warmup+samples;t++){
 if(mode==='truncate'){chart.update(spec());if(hitTesting)chart.hitTest(...q);}
 const s=performance.now();if(mode!=='truncate'){const i=mode==='head'?0:2;data[i]=make(i,t+1);}
 const u=performance.now();last=spec(mode==='truncate');chart.update(last);const v=performance.now();
 if(hitTesting)chart.hitTest(...q);const w=performance.now();
 if(t>=warmup){sources.push(u-s);updates.push(v-u);if(hitTesting)queries.push(w-v);}
}
if(mode==='truncate')chart.update(spec());
else{const i=mode==='head'?0:2;data[i]=make(i,warmup+samples+1);}
last=spec(mode==='truncate');
const append=StackTotals.prototype.append;let additions=0;StackTotals.prototype.append=function(...args){additions++;return append.apply(this,args);};
try{chart.update(last);}finally{StackTotals.prototype.append=append;}
if(hitTesting)chart.hitTest(...q);
for(let i=0;i<5;i++){await new Promise(resolve=>setImmediate(resolve));globalThis.gc?.();}
await new Promise(resolve=>setImmediate(resolve));const memory=process.memoryUsage();
const fresh=buildScene({...last,hitTesting:false});assert.deepEqual(recorded.marks,fresh.marks);
// Independent legacy scalar Kahan reference and rectangular hit oracle.
const totals=new Map();let nearest=q[2],best;
for(const [i,s] of last.series.entries()){
 const source=s.data,c=fresh.marks[i].coordinates;let out=0;
 for(let j=0;j<source.length;j++){
  const value=source.yAt(j);if(value===null)continue;
  const logicalX=source.xAt(j);
  let t=totals.get(logicalX);if(!t)totals.set(logicalX,t=[0,0,0,0]);
  const lane=value<0?2:0,previous=t[lane];let next=previous;
  if(value!==0){const adjusted=Math.abs(value)-t[lane+1];next=previous+adjusted;t[lane+1]=(next-previous)-adjusted;t[lane]=next;}
  const from=value<0?(previous===0?0:-previous):previous,to=value<0?(next===0?0:-next):next;
  const x=c[out++],y=c[out++],w=c[out++],h=c[out++],a=fresh.yScale.map(from),b=fresh.yScale.map(to);
  assert.equal(y,Math.min(a,b));assert.equal(h,Math.abs(a-b));assert.equal(w,1);
  if(!hitTesting||x+w<plot.x||x>plot.x+plot.width||y+h<plot.y||y>plot.y+plot.height)continue;
  const d=Math.hypot(Math.max(0,x-q[0],q[0]-(x+w)),Math.max(0,y-q[1],q[1]-(y+h)));
  if(d<=nearest){nearest=d;best={source:{kind:'cartesian',seriesId:String(i),pointIndex:j,point:source.at(j)},geometry:{kind:'rect',x,y,width:w,height:h},distance:d};}
 }
 assert.equal(out,c.length);
}
if(hitTesting)assert.deepEqual(chart.hitTest(...q),best);
chart.destroy();
console.log(JSON.stringify({n,tailSize,mode,hitTesting,samples,additions,sourceMs:stats(sources),updateMs:stats(updates),...(hitTesting?{firstQueryMs:stats(queries)}:{}),heapMiB:+(memory.heapUsed/2**20).toFixed(2),arrayBufferMiB:+(memory.arrayBuffers/2**20).toFixed(2),geometryParity:true,endpointOracle:true,queryOracle:hitTesting}));
