import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
const [arg='1000000',mode='ascending',layout='grouped',modulePath]=process.argv.slice(2),n=Number(arg);
if(!Number.isInteger(n)||n<256||n>1000000||!['ascending','descending','fragmented','unordered'].includes(mode)||!['grouped','stacked'].includes(layout))throw Error('Usage: composed-summary.mjs <256..1000000> <ascending|descending|fragmented|unordered> <grouped|stacked> [compiled index.js path]');
const path=modulePath?resolve(modulePath):fileURLToPath(new URL('../dist/index.js',import.meta.url));
const {RingBuffer,ColumnarData,createRegistry,buildScene,createChartEngine}=await import(pathToFileURL(path).href);
const {prepareBars}=await import(pathToFileURL(join(dirname(path),'bar-layout.js')).href);
const {resolveTheme,resolveStyle}=await import(pathToFileURL(join(dirname(path),'theme.js')).href);
const row=i=>({x:(mode==='descending'?-i:mode==='unordered'?(i%2===0?i+1:i-1):i)/(n+10000),y:mode==='fragmented'?(i%2?null:.1):i%97===96?null:((i*17%1009)/1009-.5)*.4});
const ring=new RingBuffer(n);ring.appendMany(new ColumnarData({x:Float64Array.from({length:n},(_,i)=>row(i).x),y:Float64Array.from({length:n},(_,i)=>row(i).y??NaN)}));
const registry=createRegistry(),theme=resolveTheme(),def=registry.get('bar'),style=resolveStyle(theme,0,{barWidth:1});
let data=ring.snapshot(),oldPlan,recorded;
const series=data=>({id:'a',kind:'bar',data,style:{barWidth:1}});
const spec=data=>({width:1000,height:500,xAxis:{domain:[-1,1]},yAxis:{domain:[-1,1]},barLayout:layout,hitTesting:false,series:[series(data)]});
function plan(data,previous){return prepareBars([{series:series(data),definition:def,style}],layout,theme.barGap,()=> 'linear',new Map(),previous??new Map());}
oldPlan=plan(data);
const chart=createChartEngine(spec(data),{render(scene){recorded=scene;},destroy(){}});
const samples=n>=1000000?5:12,warmup=3,preparation=[],update=[],snapshot=[];
function stats(values){values.sort((a,b)=>a-b);return {p50:+values[Math.floor(values.length*.5)].toFixed(4),p95:+values[Math.ceil(values.length*.95)-1].toFixed(4)};}
for(let t=0;t<warmup+samples;t++){
 ring.appendMany(Array.from({length:100},(_,i)=>row(n+t*100+i)));
 const s=performance.now();data=ring.snapshot();const u=performance.now();
 // Prepare after the chart's actual update on a separate fresh ring source
 // below; here measure the end-to-end candidate update without priming it.
 chart.update(spec(data));const v=performance.now();
 if(t>=warmup){snapshot.push(u-s);update.push(v-u);}
}
// Separate untimed read probe and independent preparation timing. Use the
// last committed prepared source, not a pre-validated current snapshot.
let previous=oldPlan.composedSources??new Map([['a',ring.snapshot()]]);
oldPlan=plan(data,previous);previous=oldPlan.composedSources??new Map([['a',data]]);
const offset=n+(warmup+samples)*100;
for(let t=0;t<warmup+samples;t++){
 ring.appendMany(Array.from({length:100},(_,i)=>row(offset+t*100+i)));data=ring.snapshot();
 const start=performance.now();oldPlan=plan(data,previous);const elapsed=performance.now()-start;
 previous=oldPlan.composedSources??new Map([['a',data]]);
 if(t>=warmup)preparation.push(elapsed);
}
ring.appendMany(Array.from({length:100},(_,i)=>row(offset+(warmup+samples)*100+i)));data=ring.snapshot();
const px=ColumnarData.prototype.xAt,py=ColumnarData.prototype.yAt;let xReads=0,yReads=0;
ColumnarData.prototype.xAt=function(i){xReads++;return px.call(this,i);};
ColumnarData.prototype.yAt=function(i){yReads++;return py.call(this,i);};
try{oldPlan=plan(data,previous);}finally{ColumnarData.prototype.xAt=px;ColumnarData.prototype.yAt=py;}
const visible=Array.from(data).filter(p=>p.y!==null).length;
const p=oldPlan.bars.get('a');assert.equal(p.count??p.endpoints.length/2,visible);
chart.update(spec(data));assert.deepEqual(recorded.marks,buildScene(spec(data)).marks);
const seen=new Set();for(const point of data){assert.ok(!seen.has(point.x));seen.add(point.x);}
chart.destroy();
console.log(JSON.stringify({n,mode,layout,batch:100,samples,xReads,yReads,snapshotMs:stats(snapshot),prepareMs:stats(preparation),updateMs:stats(update),geometryParity:true,uniquenessOracle:true}));
