import assert from 'node:assert/strict';
import {assertStackPreparation} from '../scripts/stack-preparation-evidence.mjs';
import {performance} from 'node:perf_hooks';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
const [arg='1000000',mode='gaps',hits='hits',modulePath]=process.argv.slice(2),n=Number(arg),hitTesting=hits==='hits';
if(!Number.isInteger(n)||n<256||n>1000000||!['continuous','gaps','fragmented','async','shared'].includes(mode)||!['hits','no-hits'].includes(hits))throw Error('Usage: stack-fifo.mjs <256..1000000> <continuous|gaps|fragmented|async|shared> <hits|no-hits> [compiled index.js path]');
const path=modulePath?resolve(modulePath):fileURLToPath(new URL('../dist/index.js',import.meta.url));
const {ColumnarData,RingBuffer,createChartEngine,buildScene,createRegistry}=await import(pathToFileURL(path).href);
const {prepareBars}=await import(pathToFileURL(join(dirname(path),'bar-layout.js')).href);
const {StackTotals}=await import(pathToFileURL(join(dirname(path),'stack-totals.js')).href);
const {resolveTheme,resolveStyle}=await import(pathToFileURL(join(dirname(path),'theme.js')).href);
const row=(i,j)=>({x:i/(n+10000),y:mode==='fragmented'&&(i+j)%2===0||mode==='gaps'&&(i+j*7)%97===96?null:((i*17+j*11)%1009/1009-.5)*.4});
const rings=Array.from({length:mode==='shared'?1:3},(_,j)=>{
 const ring=new RingBuffer(n);
 ring.appendMany(new ColumnarData({x:Float64Array.from({length:n},(_,i)=>row(i,j).x),y:Float64Array.from({length:n},(_,i)=>row(i,j).y??NaN)}));return ring;
});
const positions=rings.map(()=>n);
const sources=()=>Array.from({length:3},(_,j)=>rings[mode==='shared'?0:j].snapshot());
function advance(){
 for(let j=0;j<rings.length;j++){
  const count=mode==='async'&&j===1?101:100;
  rings[j].appendMany(Array.from({length:count},(_,i)=>row(positions[j]+i,j)));positions[j]+=count;
 }
}
let data=sources(),recorded;
const series=()=>data.map((d,i)=>({id:String(i),kind:'bar',data:d,style:{barWidth:1}}));
const spec=()=>({width:1000,height:500,xAxis:{domain:[0,1]},yAxis:{domain:[-1,1]},barLayout:'stacked',hitTesting,series:series()});
const chart=createChartEngine(spec(),{render(scene){recorded=scene;},destroy(){}});
const plot=chart.getFrame().plot,q=[plot.x+plot.width*.42,plot.y+plot.height*.49,6];
if(hitTesting)chart.hitTest(...q);
const warmup=n>=1000000?2:4,samples=n>=1000000?3:7,updates=[],queries=[],snapshots=[],preparations=[];
function stats(values){values.sort((a,b)=>a-b);return {p50:+values[Math.floor(values.length*.5)].toFixed(4),p95:+values[Math.ceil(values.length*.95)-1].toFixed(4)};}
for(let t=0;t<warmup+samples;t++){
 advance();const s=performance.now();data=sources();const u=performance.now();chart.update(spec());const v=performance.now();
 if(hitTesting)chart.hitTest(...q);const w=performance.now();
 if(t>=warmup){snapshots.push(u-s);updates.push(v-u);if(hitTesting)queries.push(w-v);}
}
advance();data=sources();
const append=StackTotals.prototype.append;let additions=0;
StackTotals.prototype.append=function(...args){additions++;return append.apply(this,args);};
try{chart.update(spec());}finally{StackTotals.prototype.append=append;}
if(hitTesting)chart.hitTest(...q);
for(let i=0;i<5;i++){await new Promise(r=>setImmediate(r));globalThis.gc?.();}
await new Promise(r=>setImmediate(r));const memory=process.memoryUsage();
const fresh=buildScene({...spec(),hitTesting:false});assert.deepEqual(recorded.marks,fresh.marks);
// Independent legacy scalar Kahan reference and rectangular distance oracle.
const totals=new Map();let nearest=q[2],best;
for(const [i,source] of data.entries()){
 const c=fresh.marks[i].coordinates;let out=0;
 for(let j=0;j<source.length;j++){
  const value=source.yAt(j);if(value===null)continue;const logicalX=source.xAt(j);
  let t=totals.get(logicalX);if(!t)totals.set(logicalX,t=[0,0,0,0]);const lane=value<0?2:0,previous=t[lane];let next=previous;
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
if(hitTesting)assert.deepEqual(chart.hitTest(...q),best);chart.destroy();
// Measure only preparation in a separate sequence, without priming the
// candidate's composed metadata or alignment before the timed call.
const theme=resolveTheme(),registry=createRegistry();
function prepare(previous){
 return prepareBars(series().map((s,i)=>({series:s,definition:registry.get('bar'),style:resolveStyle(theme,i,s.style)})),'stacked',theme.barGap,()=> 'linear',previous?.stacks??new Map(),previous?.composedSources??new Map());
}
function verifyPreparation(plan){
 const windows=data.map((source,j)=>{
  const index=mode==='shared'?0:j;
  return {id:String(j),data:source,start:positions[index]-n,rowAt:i=>row(i,index)};
 });
 return assertStackPreparation(plan,windows,n);
}
let prior=prepare(),preparationChecks=1,preparationEndpointPairs=verifyPreparation(prior);
for(let t=0;t<warmup+samples;t++){
 advance();data=sources();const start=performance.now();prior=prepare(prior);const elapsed=performance.now()-start;
 // Verify the exact timed result, after stopping the clock. Do not
 // rebuild a second plan as a substitute for validating this sample.
 preparationEndpointPairs+=verifyPreparation(prior);preparationChecks++;
 if(t>=warmup)preparations.push(elapsed);
}
console.log(JSON.stringify({n,series:3,mode,hitTesting,samples,additions,snapshotMs:stats(snapshots),prepareMs:stats(preparations),updateMs:stats(updates),...(hitTesting?{firstQueryMs:stats(queries)}:{}),heapMiB:+(memory.heapUsed/2**20).toFixed(2),arrayBufferMiB:+(memory.arrayBuffers/2**20).toFixed(2),geometryParity:true,endpointOracle:true,queryOracle:hitTesting,preparationOracle:true,preparationChecks,preparationEndpointPairs}));
