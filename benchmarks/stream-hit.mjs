import {performance} from 'node:perf_hooks';
import assert from 'node:assert/strict';
import {RingBuffer,createRegistry} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {createCachedHitIndex,carryStreamGrids} from '../dist/hit.js';
function percentiles(values){values.sort((a,b)=>a-b);return {p50:+values[Math.floor(values.length*.5)].toFixed(4),p95:+values[Math.floor(values.length*.95)].toFixed(4)};}
for(const n of [10000,100000])for(const gaps of [false,true]){
 const ring=new RingBuffer(n),registry=createRegistry(),cache=new WeakMap();
 const row=i=>({x:(i%1009)/1009,y:gaps&&i%1001===0?null:(i*17%1013)/1013});
 ring.appendMany(Array.from({length:n},(_,i)=>row(i)));
 const spec=()=>({width:1000,height:500,hitTesting:true,xAxis:{domain:[0,1]},yAxis:{domain:[0,1]},series:[{id:'a',kind:'line',data:ring.snapshot()}]});
 let build=buildCachedScene(spec(),registry);createCachedHitIndex(build,cache);
 const fresh=[],incremental=[],warmFresh=[],warmIncremental=[];
 for(let t=0;t<35;t++){
  ring.appendMany(Array.from({length:100},(_,j)=>row(n+t*100+j)));
  const next=buildCachedScene(spec(),registry,build);carryStreamGrids(build,next,cache);build=next;
  const p=build.scene.plot,q=[p.x+p.width*.42,p.y+p.height*.64,6];
  // Emulate alpha.23's independent grid: same range, no stream eligibility,
  // fresh weak cache, including its slice allocation and ordinary visited array.
  const ordinary={scene:build.scene,geometry:new Map([...build.geometry].map(([id,{streamSource,...entry}])=>[id,entry]))};
  let normal,cached,a,b,elapsed,elapsedCached;
  function measureFresh(){const start=performance.now();normal=createCachedHitIndex(ordinary,new WeakMap());a=normal.hitTest(...q);elapsed=performance.now()-start;}
  function measureCached(){const start=performance.now();cached=createCachedHitIndex(build,cache);b=cached.hitTest(...q);elapsedCached=performance.now()-start;}
  if(t%2){measureCached();measureFresh();}else{measureFresh();measureCached();}
  assert.deepEqual(a,b);if(t>=5){fresh.push(elapsed);incremental.push(elapsedCached);}
  for(let j=0;j<20;j++){
   const query=[p.x+p.width*((t*17+j*31)%100)/100,p.y+p.height*((t*29+j*11)%100)/100,6];
   let start=performance.now();const v=normal.hitTest(...query),e=performance.now()-start;
   start=performance.now();const w=cached.hitTest(...query),f=performance.now()-start;assert.deepEqual(v,w);
   if(t>=5){warmFresh.push(e);warmIncremental.push(f);}
  }
 }
 console.log(JSON.stringify({n,gaps,fresh:percentiles(fresh),incremental:percentiles(incremental),warmFresh:percentiles(warmFresh),warmIncremental:percentiles(warmIncremental)}));
}
