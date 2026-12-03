import {performance} from 'node:perf_hooks';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,createChartEngine} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {createRegistry} from '../dist/index.js';
import {carryStreamGrids,createCachedHitIndex} from '../dist/hit.js';
if(!process.versions.node.startsWith('22.'))process.exit(0);
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function collect(){for(let i=0;i<5;i++){await tick();globalThis.gc();}await tick();}
function mem(){const m=process.memoryUsage();return {heap:+(m.heapUsed/2**20).toFixed(2),buffers:+(m.arrayBuffers/2**20).toFixed(2),external:+(m.external/2**20).toFixed(2),rss:+(m.rss/2**20).toFixed(2)};}
const n=1000000,row=i=>({x:(i%1009)/1009,y:i%1001===0?null:(i*17%1013)/1013,size:i%1001===0?-1:i%31});
for(const mode of ['engine-hits','engine-no-hits','internal-hits']){
 const ring=new RingBuffer(n);
 ring.appendMany(new ColumnarData({x:Float64Array.from({length:n},(_,i)=>row(i).x),y:Float64Array.from({length:n},(_,i)=>row(i).y??NaN),size:Float64Array.from({length:n},(_,i)=>row(i).size)}));
 const spec=data=>({width:1000,height:500,xAxis:{domain:[0,1]},yAxis:{domain:[0,1]},hitTesting:mode!=='engine-no-hits',series:[{id:'a',kind:'bubble',sizeDomainMax:30,data}]});
 let recorded,build,index,chart,registry=createRegistry(),cache=new WeakMap(),data=ring.snapshot();
 if(mode==='internal-hits'){
  build=buildCachedScene(spec(data),registry);index=createCachedHitIndex(build,cache);index.hitTest(420,250,6);
 }else{
  chart=createChartEngine(spec(data),{render(scene){recorded=scene},destroy(){recorded=undefined}});
  if(mode==='engine-hits')chart.hitTest(420,250,6);
 }
 const snapshots=[],scenes=[],coords=[],keys=[],grids=[];
 for(let i=0;i<20;i++){
  const scene=build?.scene??recorded;
  snapshots.push(new WeakRef(data));scenes.push(new WeakRef(scene));coords.push(new WeakRef(scene.marks[0].coordinates));
  if(build){const key=build.geometry.get('a').key;keys.push(new WeakRef(key));grids.push(new WeakRef(cache.get(key).stream));}
  ring.appendMany(Array.from({length:100},(_,j)=>row(n+i*100+j)));data=ring.snapshot();
  if(build){const next=buildCachedScene(spec(data),registry,build);carryStreamGrids(build,next,cache);build=next;index=createCachedHitIndex(build,cache);index.hitTest(420,250,6);}
  else{chart.update(spec(data));if(mode==='engine-hits')chart.hitTest(420,250,6);}
  if(i%5===4){
   globalThis.gc();globalThis.gc();const synchronous=mem();await collect();
   const counts=refs=>refs.map((r,j)=>r.deref()===undefined?null:j).filter(i=>i!==null);
   console.log('PLOTJS_MEMORY '+JSON.stringify({mode,i,synchronous,afterTurns:mem(),snapshots:counts(snapshots),scenes:counts(scenes),coords:counts(coords),keys:counts(keys),grids:counts(grids)}));
  }
 }
 chart?.destroy();chart=undefined;recorded=undefined;index=undefined;build=undefined;data=undefined;cache=undefined;await collect();
 console.log('PLOTJS_MEMORY_DESTROY '+JSON.stringify({mode,memory:mem(),snapshots:snapshots.map((r,j)=>r.deref()===undefined?null:j).filter(i=>i!==null)}));
}
