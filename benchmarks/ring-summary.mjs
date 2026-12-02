import {performance} from 'node:perf_hooks';
import assert from 'node:assert/strict';
import * as current from '../dist/index.js';
import {columnarSummary} from '../dist/data.js';
const baseline=process.argv[2]?await import(process.argv[2]):undefined;
const baselineSummary=baseline?(await import(new URL('./data.js',new URL(process.argv[2],'file://'+process.cwd()+'/')))).columnarSummary:undefined;
const variants=[...(baseline?[['baseline',baseline,baselineSummary]]:[]),['current',current,columnarSummary]];
function stats(values){values.sort((a,b)=>a-b);return {p50:values[Math.floor(values.length/2)],p95:values[Math.ceil(values.length*.95)-1]};}
for(const capacity of [100_000,1_000_000]){
  const columns={x:Float64Array.from({length:capacity},(_,i)=>i),y:Float64Array.from({length:capacity},(_,i)=>i%1001===0?NaN:i%101-50)};
  const entries=variants.map(([name,api,summary])=>{
    const ring=new api.RingBuffer(capacity);ring.appendMany(new api.ColumnarData(columns));
    const t=performance.now(),cold=summary(ring.snapshot()),elapsed=performance.now()-t;
    return {name,ring,summary,cold,coldMs:elapsed,publish:[],ingest:[],metadata:[],total:[]};
  });
  for(const entry of entries)assert.deepEqual(entry.cold,entries[0].cold);
  for(let trial=0;trial<30;trial++){
    const batch=Array.from({length:100},(_,i)=>{const x=capacity+trial*100+i;return {x,y:x%1001===0?null:x%101-50};});
    const order=trial%2?[...entries].reverse():entries;
    let oracle;
    for(const entry of order){
      const a=performance.now();entry.ring.appendMany(batch);const b=performance.now(),snapshot=entry.ring.snapshot(),c=performance.now(),summary=entry.summary(snapshot),d=performance.now();
      if(oracle)assert.deepEqual(summary,oracle);else oracle=summary;
      if(trial>=10){entry.ingest.push(b-a);entry.publish.push(c-b);entry.metadata.push(d-c);entry.total.push(d-a);}
    }
  }
  for(const {name,coldMs,publish,ingest,metadata,total} of entries)console.log(JSON.stringify({name,capacity,coldMs,ingest:stats(ingest),publish:stats(publish),metadata:stats(metadata),total:stats(total)}));
}
