import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
const [kind='line',arg='1000000',mode='gaps',modulePath]=process.argv.slice(2),n=Number(arg);
if(!Number.isInteger(n)||n<128||n>1000000||!['line','step-line','area','scatter','bubble'].includes(kind)||!['continuous','gaps','dense'].includes(mode))throw Error('Usage: stream-grid.mjs <kind> <128..1000000> <continuous|gaps|dense> [compiled index.js path]');
const path=modulePath?resolve(modulePath):fileURLToPath(new URL('../dist/index.js',import.meta.url));
const {RingBuffer,ColumnarData,createRegistry,buildScene,createHitIndex}=await import(pathToFileURL(path).href);
const {buildCachedScene}=await import(pathToFileURL(join(dirname(path),'scene.js')).href);
const {createCachedHitIndex,carryStreamGrids}=await import(pathToFileURL(join(dirname(path),'hit.js')).href);
const ring=new RingBuffer(n),row=i=>({x:mode==='dense'?.5:kind==='area'?i/(n+10000):(i%1009)/1009,y:mode==='dense'?.5:mode==='gaps'&&i%1001===0?null:(i*17%1013)/1013,size:mode==='dense'?30:i%31});
ring.appendMany(new ColumnarData({x:Float64Array.from({length:n},(_,i)=>row(i).x),y:Float64Array.from({length:n},(_,i)=>row(i).y??NaN),size:Float64Array.from({length:n},(_,i)=>row(i).size)}));
const spec=data=>({width:1000,height:500,xAxis:{domain:[0,1]},yAxis:{domain:[0,1]},hitTesting:true,series:[{id:'a',kind,data,...(kind==='bubble'?{sizeDomainMax:30}:{}),...(kind==='step-line'?{step:'middle'}:{})}]});
const registry=createRegistry(),cache=new WeakMap();let data=ring.snapshot(),build=buildCachedScene(spec(data),registry),index;
const plot=build.scene.plot,last=build.hits.geometryAt(build.hits.length-1),q=mode==='dense'?[last.x,last.y,0]:[plot.x+plot.width*.42,plot.y+plot.height*.64,6];
const cold=performance.now();index=createCachedHitIndex(build,cache);index.hitTest(...q);const initialQueryMs=performance.now()-cold;
const warmup=n>=1000000?3:5,iterations=n>=1000000?5:15,snapshot=[],update=[],first=[],warm=[];
function stats(values){values.sort((a,b)=>a-b);return {p50:+values[Math.floor(values.length*.5)].toFixed(4),p95:+values[Math.ceil(values.length*.95)-1].toFixed(4)};}
for(let t=0;t<warmup+iterations;t++){
 ring.appendMany(Array.from({length:100},(_,j)=>row(n+t*100+j)));
 const s=performance.now();data=ring.snapshot();const u=performance.now();
 const next=buildCachedScene(spec(data),registry,build);carryStreamGrids(build,next,cache);build=next;const v=performance.now();
 index=createCachedHitIndex(build,cache);index.hitTest(...q);const w=performance.now();
 if(t>=warmup){snapshot.push(u-s);update.push(v-u);first.push(w-v);}
 for(let j=0;j<(mode==='dense'?3:20);j++){
  const query=mode==='dense'?q:[plot.x+plot.width*((t*17+j*31)%100)/100,plot.y+plot.height*((t*29+j*11)%100)/100,6];
  const start=performance.now();index.hitTest(...query);if(t>=warmup)warm.push(performance.now()-start);
 }
}
for(let i=0;i<5;i++){await new Promise(resolve=>setImmediate(resolve));globalThis.gc?.();}
await new Promise(resolve=>setImmediate(resolve));const memory=process.memoryUsage();
const grid=cache.get(build.geometry.get('a').key).stream;
let memberships=0,typedBytes=0,jsSlots=0;
for(const bucket of [...grid.bins,grid.spill])if(bucket){memberships+=bucket.length;if(bucket instanceof Uint32Array)typedBytes+=bucket.byteLength;else jsSlots+=bucket.length;}
// Independent scalar nearest-distance oracle over current compact hit geometry.
let nearest=q[2],best=-1;
for(let i=0;i<build.hits.length;i++){
 const g=build.hits.geometryAt(i),r=g.kind==='circle'?g.radius:0;
 if(g.x+r<plot.x||g.x-r>plot.x+plot.width||g.y+r<plot.y||g.y-r>plot.y+plot.height)continue;
 const d=Math.max(0,Math.hypot(q[0]-g.x,q[1]-g.y)-r);
 if(d<=nearest){nearest=d;best=i;}
}
const actual=index.hitTest(...q);
assert.deepEqual(actual,best<0?undefined:{...build.hits.at(best),distance:nearest});
const fresh=buildScene({...spec(data),hitTesting:false});assert.deepEqual(build.scene.marks,fresh.marks);
if(n<=100000){const eager=buildScene(spec(data));assert.deepEqual(build.scene.hitTargets,eager.hitTargets);assert.deepEqual(actual,createHitIndex(eager).hitTest(...q));}
console.log(JSON.stringify({kind,n,mode,samples:iterations,batch:100,initialQueryMs:+initialQueryMs.toFixed(4),snapshotMs:stats(snapshot),updateMs:stats(update),firstQueryMs:stats(first),warmQueryMs:stats(warm),memberships,typedBytes,jsSlots,...(globalThis.gc?{heapMiB:+(memory.heapUsed/2**20).toFixed(2),arrayBufferMiB:+(memory.arrayBuffers/2**20).toFixed(2)}:{}),geometryParity:true,queryOracle:true}));
