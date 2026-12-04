import assert from 'node:assert/strict';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
const [kind='line',arg='1000000',mode='lazy',shape='continuous',modulePath]=process.argv.slice(2),n=Number(arg);
if(!Number.isInteger(n)||n<256||n>1000000||!['line','step-line','area'].includes(kind)||!['each','lazy','never'].includes(mode)||!['continuous','gaps'].includes(shape))throw Error('Usage: contour-memory.mjs <line|step-line|area> <256..1000000> <each|lazy|never> <continuous|gaps> [compiled index.js path]');
if(!globalThis.gc)throw Error('Run with --expose-gc');
const path=modulePath?resolve(modulePath):fileURLToPath(new URL('../dist/index.js',import.meta.url));
const {RingBuffer,ColumnarData,createChartEngine,buildScene,createRegistry}=await import(pathToFileURL(path).href);
const {buildCachedScene}=await import(pathToFileURL(join(dirname(path),'scene.js')).href);
let ring=new RingBuffer(n),data,recorded,chart;
const row=i=>({x:i/(n+10000),y:shape==='gaps'&&i%1001===0?null:(i*17%1013)/1013,size:i});
ring.appendMany(new ColumnarData({x:Float64Array.from({length:n},(_,i)=>row(i).x),y:Float64Array.from({length:n},(_,i)=>row(i).y??NaN),size:Float64Array.from({length:n},(_,i)=>i)}));
const spec=(data,hits=true)=>({width:1000,height:500,xAxis:{domain:[0,1]},yAxis:{domain:[0,1]},hitTesting:hits,series:[{id:'a',kind,data,...(kind==='step-line'?{step:'middle'}:{})}]});
data=ring.snapshot();
chart=createChartEngine(spec(data),{render(scene){recorded=scene;},destroy(){recorded=undefined;}});
const plot=chart.getFrame().plot,q=[plot.x+plot.width*.42,plot.y+plot.height*.64,6];
if(mode!=='never')chart.hitTest(...q);
const refs=[];
async function collect(){for(let i=0;i<5;i++){await new Promise(r=>setImmediate(r));globalThis.gc();}await new Promise(r=>setImmediate(r));}
function memory(){const m=process.memoryUsage(),mib=n=>+(n/2**20).toFixed(2);return {heapMiB:mib(m.heapUsed),arrayBufferMiB:mib(m.arrayBuffers),rssMiB:mib(m.rss)};}
function record(){
 const current=recorded;
 refs.push({source:new WeakRef(data),scene:new WeakRef(current),coordinates:current.marks.filter(m=>m.type!=='polygon').map(m=>new WeakRef(m.coordinates))});
}
function checkpoint(frame){
 // Shared unchanged contours are legitimate; count only obsolete live buffers.
 const current=new Set(recorded?.marks.map(m=>m.coordinates)??[]),obsolete=new Set();
 const sources=[],scenes=[];
 for(const [i,r] of refs.entries()){
  if(r.source.deref()!==undefined)sources.push(i);
  if(r.scene.deref()!==undefined)scenes.push(i);
  for(const ref of r.coordinates){const c=ref.deref();if(c&&!current.has(c))obsolete.add(c.buffer);}
 }
 return {frame,...memory(),sources,scenes,obsoleteBuffers:obsolete.size,obsoleteBytes:[...obsolete].reduce((n,b)=>n+b.byteLength,0)};
}
const checkpoints=[];
await collect();checkpoints.push(checkpoint(0));
for(let t=0;t<20;t++){
 record();ring.appendMany(Array.from({length:100},(_,j)=>row(n+t*100+j)));data=ring.snapshot();chart.update(spec(data));
 if(mode==='each'||mode==='lazy'&&(t+1)%5===1)chart.hitTest(...q);
 if((t+1)%5===0){await collect();checkpoints.push(checkpoint(t+1));}
}
function verify(){
 const fresh=buildScene(spec(data,false));assert.deepEqual(recorded.marks,fresh.marks);
 if(mode==='never')return;
 const build=buildCachedScene(spec(data),createRegistry()),hits=build.hits;
 let best=-1,nearest=q[2];
 for(let i=0;i<hits.length;i++){
  const g=hits.geometryAt(i),r=g.kind==='circle'?g.radius:0;
  if(g.x+r<plot.x||g.x-r>plot.x+plot.width||g.y+r<plot.y||g.y-r>plot.y+plot.height)continue;
  const d=Math.max(0,Math.hypot(q[0]-g.x,q[1]-g.y)-r);
  if(d<=nearest){nearest=d;best=i;}
 }
 assert.deepEqual(chart.hitTest(...q),best<0?undefined:{...hits.at(best),distance:nearest});
}
verify();record();chart.destroy();data=undefined;
await collect();const afterDestroy=checkpoint(20);
chart=undefined;ring.clear();ring=undefined;
await collect();const afterRelease=checkpoint(20);
console.log(JSON.stringify({kind,n,mode,shape,checkpoints,afterDestroy,afterRelease,geometryParity:true,queryOracle:mode!=='never'}));
