import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [arg='1000000',mode='each',modulePath,traceMode]=process.argv.slice(2),n=Number(arg),trace=traceMode==='trace';
if(!Number.isInteger(n)||n<256||n>1000000||!['each','lazy','never','off'].includes(mode)||(traceMode!==undefined&&!trace))throw Error('Usage: grouped-memory.mjs <256..1000000> <each|lazy|never|off> [compiled index.js path] [trace]');
if(!globalThis.gc)throw Error('Run with --expose-gc');
const {RingBuffer,ColumnarData,createChartEngine,buildScene}=await import(modulePath?pathToFileURL(resolve(modulePath)).href:new URL('../dist/index.js',import.meta.url).href);
const refs={sources:[],scenes:[],coordinates:[]},buffers=[],known=new WeakSet();
let stage='setup',frame=0;
const original={Float64Array:globalThis.Float64Array,Uint32Array:globalThis.Uint32Array};
function track(array,type){
 const buffer=array.buffer;
 if(!known.has(buffer)){known.add(buffer);buffers.push({ref:new WeakRef(buffer),bytes:buffer.byteLength,stage,type,frame});}
}
if(trace)for(const type of Object.keys(original)){
 globalThis[type]=new Proxy(original[type],{construct(target,args){const a=Reflect.construct(target,args,target);track(a,type);return a;}});
}
async function collect(){for(let i=0;i<5;i++){await new Promise(resolve=>setImmediate(resolve));globalThis.gc();}await new Promise(resolve=>setImmediate(resolve));}
function memory(){const m=process.memoryUsage(),mib=n=>+(n/2**20).toFixed(2);return {heapMiB:mib(m.heapUsed),arrayBufferMiB:mib(m.arrayBuffers),externalMiB:mib(m.external),rssMiB:mib(m.rss)};}
function survivors(){return Object.fromEntries(Object.entries(refs).map(([k,v])=>[k,v.flatMap((r,i)=>r.deref()===undefined?[]:[i])]));}
function ledger(){
 const result={};let bytes=0,count=0;
 for(const {ref,bytes:n,stage,type,frame} of buffers){
  if(ref.deref()===undefined)continue;
  const key=stage+':'+type,entry=result[key]??={bytes:0,count:0,oldest:frame,newest:frame};
  entry.bytes+=n;entry.count++;entry.oldest=Math.min(entry.oldest,frame);entry.newest=Math.max(entry.newest,frame);
  bytes+=n;count++;
 }
 return {bytes,count,byStage:result};
}
async function checkpoint(label){
 await collect();
 return {label,frame,...memory(),previous:survivors(),...(trace?{ledger:ledger()}:{}),initialSourceLive:initialSource?.deref()!==undefined,staticGeometryLive:staticGeometry?.deref()!==undefined,currentSourceLive:currentSource?.deref()!==undefined,currentSceneLive:currentScene?.deref()!==undefined,currentCoordinatesLive:currentCoordinates?.deref()!==undefined};
}
let ring,b,a,chart,recorded,initialSource,staticGeometry,currentSource,currentScene,currentCoordinates,plot;
const row=i=>({x:i/(n+10000),y:i%97===96?null:((i*17%1009)/1009-.5)*.4});
const make=()=>new ColumnarData({x:Float64Array.from({length:n},(_,i)=>row(i).x),y:Float64Array.from({length:n},(_,i)=>row(i).y??NaN)});
const spec=(data=a,hitTesting=mode!=='off')=>({width:1000,height:500,xAxis:{domain:[0,1]},yAxis:{domain:[-1,1]},barLayout:'grouped',hitTesting,series:[{id:'a',kind:'bar',data,style:{barWidth:1}},{id:'b',kind:'bar',data:b,style:{barWidth:2},baseline:.1}]});
function initialize(){
 stage='ring';ring=new RingBuffer(n);
 stage='ingest';ring.appendMany(make());
 stage='static';b=make();
 stage='snapshot';a=ring.snapshot();initialSource=new WeakRef(a);
 stage='model';chart=createChartEngine(spec(),{render(scene){recorded=scene;},destroy(){recorded=undefined;}});
 staticGeometry=new WeakRef(recorded.marks[1].coordinates);
 plot=chart.getFrame().plot;
 stage='query';if(mode==='each'||mode==='lazy')chart.hitTest(...query());
}
function query(){return [plot.x+plot.width*.42,plot.y+plot.height*.49,6];}
function update(i){
 refs.sources.push(new WeakRef(a));refs.scenes.push(new WeakRef(recorded));refs.coordinates.push(new WeakRef(recorded.marks[0].coordinates));
 frame=i+1;stage='ingest';ring.appendMany(Array.from({length:100},(_,j)=>row(n+i*100+j)));
 stage='snapshot';a=ring.snapshot();
 stage='model';chart.update(spec());
 stage='query';if(mode==='each'||mode==='lazy'&&frame%5===1)chart.hitTest(...query());
}
function verify(){
 const fresh=buildScene(spec(a,false));
 assert.deepEqual(recorded.marks,fresh.marks);
 if(mode==='off'||mode==='never')return;
 const [qx,qy,tolerance]=query();let nearest=tolerance,best;
 for(const [series,source] of [a,b].entries()){
  const c=fresh.marks[series].coordinates;let out=0;
  for(let i=0;i<source.length;i++){
   if(source.yAt(i)===null)continue;
   const x=c[out++],y=c[out++],width=c[out++],height=c[out++];
   if(x+width<plot.x||x>plot.x+plot.width||y+height<plot.y||y>plot.y+plot.height)continue;
   const d=Math.hypot(Math.max(0,x-qx,qx-(x+width)),Math.max(0,y-qy,qy-(y+height)));
   if(d<=nearest){nearest=d;best={source:{kind:'cartesian',seriesId:series===0?'a':'b',pointIndex:i,point:source.at(i)},geometry:{kind:'rect',x,y,width,height},distance:d};}
  }
 }
 assert.deepEqual(chart.hitTest(...query()),best);
}
try{
 const checkpoints=[await checkpoint('baseline')];initialize();checkpoints.push(await checkpoint('initial'));
 for(let i=0;i<20;i++){update(i);if(frame%5===0)checkpoints.push(await checkpoint('active'));}
 stage='verification';verify();
 currentSource=new WeakRef(a);currentScene=new WeakRef(recorded);currentCoordinates=new WeakRef(recorded.marks[0].coordinates);
 chart.destroy();a=undefined;
 checkpoints.push(await checkpoint('destroyed-chart-retained'));
 chart=undefined;checkpoints.push(await checkpoint('chart-released'));
 ring.clear();ring=undefined;b=undefined;checkpoints.push(await checkpoint('all-inputs-released'));
 console.log(JSON.stringify({n,mode,trace,checkpoints,geometryParity:true,queryOracle:mode==='each'||mode==='lazy'}));
}finally{
 for(const type of Object.keys(original))globalThis[type]=original[type];
 chart?.destroy();
}
