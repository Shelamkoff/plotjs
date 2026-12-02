import {performance} from 'node:perf_hooks';
import {RingBuffer,ColumnarData,appendSeriesData} from '../dist/index.js';

// Compare ingestion separately from immutable publication. Both windows retain
// the same newest points; only the ring can defer publication.
const batch=Array.from({length:100},(_,i)=>({x:i,y:i%19===0?null:i,size:i%3===0?i:undefined}));
function measure(run,check){
  for(let i=0;i<5;i++)check(run());
  const times=[];
  for(let i=0;i<25;i++){
    const start=performance.now(),result=run();times.push(performance.now()-start);check(result);
  }
  times.sort((a,b)=>a-b);return {p50:times[12],p95:times[23]};
}
for(const capacity of [10_000,100_000,1_000_000]){
  const x=Float64Array.from({length:capacity},(_,i)=>i),y=Float64Array.from({length:capacity},(_,i)=>i%100);
  const initial=new ColumnarData({x,y});
  const ring=new RingBuffer(capacity);ring.appendMany(initial);
  let spec={width:800,height:400,series:[{id:'a',kind:'line',data:initial}]};
  const assertLast=last=>{if(last.x!==99||last.y!==99||last.size!==99)throw Error('Incorrect newest row');};
  // Warm the short ingestion path separately from allocation-heavy publication.
  for(let i=0;i<1000;i++)ring.appendMany(batch);
  const ingest=measure(()=>ring.appendMany(batch),()=>assertLast(ring.at(capacity-1)));
  const publish=measure(()=>{ring.appendMany(batch);return ring.snapshot();},data=>{if(data.length!==capacity)throw Error('Incorrect snapshot length');assertLast(data.at(capacity-1));});
  const copy=measure(()=>{spec=appendSeriesData(spec,'a',batch,{maxPoints:capacity});return spec.series[0].data;},data=>{if(data.length!==capacity)throw Error('Incorrect window length');assertLast(data.at(capacity-1));});
  console.log(JSON.stringify({capacity,batch:batch.length,ingest,publish,copy}));
}
