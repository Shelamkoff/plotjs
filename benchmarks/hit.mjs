import { performance } from 'node:perf_hooks';
import { buildScene,createHitIndex } from '../dist/index.js';
const median=values=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)];
for(const count of [1000,10000,100000]){
  const data=Array.from({length:count},(_,x)=>({x,y:Math.sin(x/100)}));
  const spec={width:1000,height:500,series:[{id:'signal',kind:'line',data}],hitTesting:true};
  const build=[],indexBuild=[],queries=[];
  for(let i=0;i<15;i++){
    const begin=performance.now(),scene=buildScene(spec),prepared=performance.now(),index=createHitIndex(scene),indexed=performance.now();
    if(i>=5){build.push(prepared-begin);indexBuild.push(indexed-prepared);}
    if(i===14){
      let seed=123456;
      const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
      const p=scene.plot;
      for(let j=0;j<6000;j++){
        const x=p.x+p.width*rand(),y=p.y+p.height*rand(),start=performance.now();
        index.hitTest(x,y,6);const elapsed=performance.now()-start;
        if(j>=1000)queries.push(elapsed);
      }
    }
  }
  queries.sort((a,b)=>a-b);
  console.log(`${count}: scene p50 ${median(build).toFixed(2)} ms; index p50 ${median(indexBuild).toFixed(2)} ms; query p95 ${queries[Math.ceil(queries.length*.95)-1].toFixed(4)} ms`);
}
