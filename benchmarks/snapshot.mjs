import {performance} from 'node:perf_hooks';
import assert from 'node:assert/strict';
import * as current from '../dist/index.js';
const baseline=process.argv[2]?await import(process.argv[2]):undefined;
const variants=[...(baseline?[['baseline',baseline]]:[]),['current',current]];
function stats(times){times.sort((a,b)=>a-b);return {p50:times[Math.floor(times.length/2)],p95:times[Math.ceil(times.length*.95)-1]};}
const batch=Array.from({length:100},(_,i)=>({x:i,y:i%19===0?null:i,size:i%3===0?i:undefined}));
function makeRing(api,capacity){
 const ring=new api.RingBuffer(capacity);
 ring.appendMany(new api.ColumnarData({x:Float64Array.from({length:capacity},(_,i)=>i),y:Float64Array.from({length:capacity},(_,i)=>-i)}));
 return ring;
}
function verify(snapshot,capacity){assert.equal(snapshot.length,capacity);assert.deepEqual(snapshot.at(capacity-1),{x:99,y:99,size:99});}
for(const capacity of [100_000,1_000_000]){
 const rings=variants.map(([name,api])=>({name,ring:makeRing(api,capacity),times:[]}));
 // Alternate comparison order to reduce systematic warmup bias. Append outside
 // the timed region: measure only fresh immutable snapshot publication.
 for(let trial=0;trial<20;trial++){
  const order=trial%2?[...rings].reverse():rings;
  for(const entry of order){
   entry.ring.appendMany(batch);const t=performance.now(),snapshot=entry.ring.snapshot(),elapsed=performance.now()-t;
   verify(snapshot,capacity);if(trial>=5)entry.times.push(elapsed);
  }
 }
 for(const entry of rings)console.log(JSON.stringify({scenario:'publication',version:entry.name,capacity,...stats(entry.times)}));
}
// Fake frame clock and update sink: isolate snapshot/coalescing costs from
// scene building, browser drawing and actual requestAnimationFrame timing.
for(const lazy of [false,true]){
 const capacity=100_000,ring=makeRing(current,capacity);let queued,published,publications=0;
 const chart={getFrame(){return {};},on(){return ()=>{};},update(snapshot){published=snapshot;}};
 const updater=current.createFrameUpdater(chart,{request(fn){queued=fn;return 0;},cancel(){queued=undefined;}});
 const snapshot=()=>{publications++;return ring.snapshot();};const times=[];
 for(let trial=0;trial<20;trial++){
  const start=performance.now();
  for(let i=0;i<8;i++){ring.appendMany(batch);if(lazy)updater.scheduleLazy(snapshot);else updater.schedule(snapshot());}
  const commit=queued;queued=undefined;commit();const elapsed=performance.now()-start;
  verify(published,capacity);if(trial>=5)times.push(elapsed);
 }
 assert.equal(publications,lazy?20:160);updater.destroy();
 console.log(JSON.stringify({scenario:'8-batches-per-frame',mode:lazy?'lazy':'eager',capacity,publications,...stats(times)}));
}
