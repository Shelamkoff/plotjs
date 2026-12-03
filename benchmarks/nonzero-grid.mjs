import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
const [kind='line',arg='1000000',mode='dense',strategy='stream',modulePath]=process.argv.slice(2),n=Number(arg);
if(!Number.isInteger(n)||n<256||n>1000000||!['line','scatter','bubble'].includes(kind)||!['dense','grouped','spread','alternating'].includes(mode)||!['stream','ordinary'].includes(strategy))throw Error('Usage: nonzero-grid.mjs <line|scatter|bubble> <256..1000000> <dense|grouped|spread|alternating> <stream|ordinary> [compiled index.js path]');
const path=modulePath?resolve(modulePath):fileURLToPath(new URL('../dist/index.js',import.meta.url));
const {RingBuffer,ColumnarData,createRegistry}=await import(pathToFileURL(path).href);
const {buildCachedScene}=await import(pathToFileURL(join(dirname(path),'scene.js')).href);
const {createCachedHitIndex,carryStreamGrids,indexTargets}=await import(pathToFileURL(join(dirname(path),'hit.js')).href);
const row=i=>({x:mode==='dense'?.5:mode==='alternating'?(i%2?.501:.499):mode==='grouped'?(Math.floor(i/256)%997)/997:(i%1009)/1009,y:mode==='dense'||mode==='alternating'?.5:mode==='grouped'?(Math.floor(i/256)*17%991)/991:(i*17%1013)/1013,size:30});
const ring=new RingBuffer(n);ring.appendMany(new ColumnarData({x:Float64Array.from({length:n},(_,i)=>row(i).x),y:Float64Array.from({length:n},(_,i)=>row(i).y),size:Float64Array.from({length:n},()=>30)}));
const spec=data=>({width:1000,height:500,xAxis:{domain:[0,1]},yAxis:{domain:[0,1]},hitTesting:true,series:[{id:'a',kind,data,style:{radius:3},...(kind==='bubble'?{sizeDomainMax:30}:{})}]});
const registry=createRegistry(),cache=new WeakMap();let data=ring.snapshot(),build=buildCachedScene(spec(data),registry),index;
const plot=build.scene.plot;
function query(build){
 const g=build.hits.geometryAt(build.hits.length-1);
 return [Math.min(plot.x+plot.width,g.x+(g.kind==='circle'?g.radius:0)+1),g.y,6];
}
function makeIndex(){return strategy==='stream'?createCachedHitIndex(build,cache):indexTargets(build.hits,plot);}
function check(index,q){
 let nearest=q[2],best=-1;
 for(let i=0;i<build.hits.length;i++){
  const g=build.hits.geometryAt(i),r=g.kind==='circle'?g.radius:0;
  if(g.x+r<plot.x||g.x-r>plot.x+plot.width||g.y+r<plot.y||g.y-r>plot.y+plot.height)continue;
  const d=Math.max(0,Math.hypot(q[0]-g.x,q[1]-g.y)-r);
  if(d<=nearest){nearest=d;best=i;}
 }
 const actual=index.hitTest(...q);
 assert.deepEqual(actual,best<0?undefined:{...build.hits.at(best),distance:nearest});
 return actual?.distance;
}
let q=query(build);
const start=performance.now();index=makeIndex();const built=performance.now();index.hitTest(...q);const initial=performance.now();
const samples=n>=1000000?5:12,warm=[],first=[],model=[],snapshot=[];
function stats(values){values.sort((a,b)=>a-b);return {p50:+values[Math.floor(values.length*.5)].toFixed(4),p95:+values[Math.ceil(values.length*.95)-1].toFixed(4)};}
for(let t=0;t<3+samples;t++){
 ring.appendMany(Array.from({length:100},(_,j)=>row(n+t*100+j)));
 const s=performance.now();data=ring.snapshot();const u=performance.now();
 const next=buildCachedScene(spec(data),registry,build);if(strategy==='stream')carryStreamGrids(build,next,cache);build=next;const v=performance.now();
 q=query(build);const a=performance.now();index=makeIndex();index.hitTest(...q);const b=performance.now();
 if(t>=3){snapshot.push(u-s);model.push(v-u);first.push(b-a);}
 for(let j=0;j<4;j++){
  const query=mode==='spread'?[plot.x+plot.width*((t*17+j*31)%100)/100,plot.y+plot.height*((t*29+j*11)%100)/100,6]:q;
  const begin=performance.now();index.hitTest(...query);if(t>=3)warm.push(performance.now()-begin);
 }
}
const distance=check(index,q),miss=check(index,[q[0],q[1],.25]);
const range=strategy==='stream'?cache.get(build.geometry.get('a').key).stream.targets:build.hits,original=range.geometryAt;
let reads=0;range.geometryAt=function(i){reads++;return original.call(this,i);};
try{index.hitTest(...q);}finally{range.geometryAt=original;}
for(let i=0;i<5;i++){await new Promise(resolve=>setImmediate(resolve));globalThis.gc?.();}
await new Promise(resolve=>setImmediate(resolve));const memory=process.memoryUsage();
console.log(JSON.stringify({kind,n,mode,strategy,samples,coldBuildMs:+(built-start).toFixed(4),coldQueryMs:+(initial-built).toFixed(4),snapshotMs:stats(snapshot),modelMs:stats(model),firstQueryMs:stats(first),warmMs:stats(warm),distance,miss:miss??null,geometryReads:reads,heapMiB:+(memory.heapUsed/2**20).toFixed(2),arrayBufferMiB:+(memory.arrayBuffers/2**20).toFixed(2),oracle:true}));
