import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {buildRadialScene,createHitIndex} from '../dist/index.js';
import {indexRadialTargets,indexTargets} from '../dist/hit.js';
import {arrayHits} from '../dist/hit-storage.js';

const tau=2*Math.PI,results=[];
const median=a=>{const b=[...a].sort((x,y)=>x-y);return (b[(b.length-1)>>1]+b[b.length>>1])/2;};
function measure(queries,oldIndex,newIndex){
  for(const q of queries)assert.deepEqual(newIndex.hitTest(...q),oldIndex.hitTest(...q));
  function run(index){
    let score=0;const start=performance.now();
    for(const q of queries){
      const h=index.hitTest(...q);score+=h===undefined?-1:h.source.datumIndex+h.distance;
    }
    return {ms:performance.now()-start,score};
  }
  const rows=[];
  for(let i=0;i<6;i++){
    let old,current;
    if(i%2===0){old=run(oldIndex);current=run(newIndex);}
    else{current=run(newIndex);old=run(oldIndex);}
    assert.equal(current.score,old.score);
    if(i>=2)rows.push({old:old.ms,current:current.ms,ratio:current.ms/old.ms});
  }
  return {queries:queries.length,gridMs:median(rows.map(r=>r.old)),radialMs:median(rows.map(r=>r.current)),pairedRatio:median(rows.map(r=>r.ratio)),exactParity:true};
}
for(const n of [512,8192,32768]){
  const scene=buildRadialScene({kind:'donut',width:1024,height:1024,startAngle:.37,hitTesting:true,data:Array.from({length:n},(_,i)=>({id:String(i),value:1+i%13}))});
  const range=arrayHits(scene.hitTargets);
  assert.ok(indexRadialTargets(range,scene.plot));
  const builds=[];
  for(let i=0;i<4;i++){
    const old=()=>indexTargets(range,scene.plot),current=()=>createHitIndex(scene);
    let a,b;
    if(i%2===0){let s=performance.now();old();a=performance.now()-s;s=performance.now();current();b=performance.now()-s;}
    else{let s=performance.now();current();b=performance.now()-s;s=performance.now();old();a=performance.now()-s;}
    builds.push({gridMs:a,radialMs:b});
  }
  const old=indexTargets(range,scene.plot),current=createHitIndex(scene);
  const g=scene.hitTargets[0].geometry,r=(g.innerRadius+g.outerRadius)/2;
  const hits=Array.from({length:96},(_,i)=>{const a=tau*((i*73%97)/97);return [g.x+r*Math.cos(a),g.y+r*Math.sin(a),i%2?6:0];});
  const misses=Array.from({length:48},(_,i)=>{const a=tau*((i*17%49)/49),r=g.innerRadius*.5;return [g.x+r*Math.cos(a),g.y+r*Math.sin(a),0];});
  const nonzero=Array.from({length:12},(_,i)=>{const a=tau*i/12,r=g.innerRadius*.75;return [g.x+r*Math.cos(a),g.y+r*Math.sin(a),Number.MAX_VALUE];});
  results.push({sectors:n,construction:{gridMs:median(builds.map(r=>r.gridMs)),radialMs:median(builds.map(r=>r.radialMs))},interior:measure(hits,old,current),zeroMiss:measure(misses,old,current),nonzeroFallback:measure(nonzero,old,current)});
}
console.log('PLOTJS_RADIAL_HIT_BENCH '+JSON.stringify({node:process.version,baseline:'unchanged general uniform grid (indexTargets)',warmup:2,samples:4,results}));
