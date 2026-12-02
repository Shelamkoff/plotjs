import {performance} from 'node:perf_hooks';
import assert from 'node:assert/strict';
import {RingBuffer,ColumnarData,buildScene,createChartEngine} from '../dist/index.js';

// Fresh snapshots for each measurement, fixed axes, no hit testing or renderer.
function percentiles(times){times.sort((a,b)=>a-b);return {p50:times[Math.floor(times.length*.5)],p95:times[Math.ceil(times.length*.95)-1]};}
for(const capacity of [100_000,1_000_000]){
  const initial=new ColumnarData({x:Float64Array.from({length:capacity},(_,i)=>i),y:Float64Array.from({length:capacity},(_,i)=>i%100)});
  const a=new RingBuffer(capacity),b=new RingBuffer(capacity);a.appendMany(initial);b.appendMany(initial);
  const spec=data=>({width:800,height:400,xAxis:{domain:[0,capacity+10000]},yAxis:{domain:[0,100]},series:[{id:'a',kind:'line',data}]});
  let committed;const chart=createChartEngine(spec(a.snapshot()),{render(scene){committed=scene;},destroy(){}});
  const fresh=[],incremental=[];let cursor=capacity;
  for(let trial=0;trial<20;trial++){
    const batch=Array.from({length:100},()=>({x:cursor,y:cursor++%100}));a.appendMany(batch);b.appendMany(batch);
    const sa=spec(a.snapshot()),sb=spec(b.snapshot());let expected;
    function full(){const start=performance.now();expected=buildScene(sb);if(trial>=5)fresh.push(performance.now()-start);}
    function reuse(){const start=performance.now();chart.update(sa);if(trial>=5)incremental.push(performance.now()-start);}
    if(trial%2){reuse();full();}else{full();reuse();}
    assert.deepEqual(committed.marks,expected.marks);
  }
  console.log(JSON.stringify({capacity,batch:100,fresh:percentiles(fresh),incremental:percentiles(incremental)}));chart.destroy();
}
