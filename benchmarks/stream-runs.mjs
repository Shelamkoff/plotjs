import {performance} from 'node:perf_hooks';
import assert from 'node:assert/strict';
import {RingBuffer,ColumnarData,buildScene,createChartEngine} from '../dist/index.js';

// Isolate model building. Fixed scales, prepublished snapshots, no actual
// drawing or hit index queries. Alternate measurement order; verify equality
// outside the timed interval. No extrapolation to browser frame times.
function percentiles(times){times.sort((a,b)=>a-b);return {p50:times[Math.floor(times.length*.5)],p95:times[Math.ceil(times.length*.95)-1]};}
for(const [capacity,hitTesting] of [[100_000,false],[1_000_000,false],[10_000,true],[100_000,true]]){
  const initial=new ColumnarData({x:Float64Array.from({length:capacity},(_,i)=>i),y:Float64Array.from({length:capacity},(_,i)=>i%1001===1000?NaN:i%100)});
  const ring=new RingBuffer(capacity);ring.appendMany(initial);
  const spec=data=>({width:800,height:400,hitTesting,xAxis:{domain:[0,capacity+10000]},yAxis:{domain:[0,100]},series:[{id:'a',kind:'line',data}]});
  let committed;const chart=createChartEngine(spec(ring.snapshot()),{render(scene){committed=scene;},destroy(){}});
  const fresh=[],incremental=[];let cursor=capacity;
  for(let trial=0;trial<20;trial++){
    const batch=Array.from({length:100},()=>{const x=cursor++;return {x,y:x%1001===1000?null:x%100};});ring.appendMany(batch);
    const next=spec(ring.snapshot());let expected;
    function full(){const start=performance.now();expected=buildScene(next);if(trial>=5)fresh.push(performance.now()-start);}
    function reuse(){const start=performance.now();chart.update(next);if(trial>=5)incremental.push(performance.now()-start);}
    if(trial%2){reuse();full();}else{full();reuse();}
    assert.deepEqual(committed.marks,expected.marks);assert.deepEqual(committed.hitTargets,expected.hitTargets);
  }
  console.log(JSON.stringify({capacity,hitTesting,batch:100,fresh:percentiles(fresh),incremental:percentiles(incremental)}));chart.destroy();
}
