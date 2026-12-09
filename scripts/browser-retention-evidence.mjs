import assert from 'node:assert/strict';

// Validate the scheduled workload and coverage of the WeakRef probes,
// not just the final survivor counts. Active SVG nodes can legitimately
// be reused. Heap and process-memory measurements remain diagnostic.
export function assertBrowserRetention(checkpoints,{backend,frames,interval,churn}){
 assert.ok(['canvas','svg'].includes(backend),'Invalid retention backend');
 for(const n of [frames,interval,churn])assert.ok(Number.isSafeInteger(n)&&n>0,'Invalid retention workload');
 assert.equal(frames%interval,0,'Incomplete frame batch');
 assert.equal(churn%8,0,'Incomplete churn batch');
 const schedule=[{stage:'empty',completed:0,oracleChecks:0,disposed:0,churned:0}];
 for(let completed=interval;completed<=frames;completed+=interval)
  schedule.push({stage:'frame-'+completed,completed,oracleChecks:1+completed/interval,disposed:0,churned:0});
 const finished={completed:frames,oracleChecks:1+frames/interval,disposed:1};
 schedule.push({stage:'destroyed',...finished,churned:0});
 for(let churned=8;churned<=churn;churned+=8)schedule.push({stage:'churn-'+churned,...finished,churned});
 assert.ok(Array.isArray(checkpoints),'Missing retention evidence');
 assert.equal(checkpoints.length,schedule.length,'Incomplete retention checkpoint schedule');
 const alivePairs=[['oldSourcesAlive','oldSourceRefs'],['oldNodesAlive','oldNodeRefs'],['destroyedSourcesAlive','destroyedSourceRefs'],['destroyedTargetsAlive','destroyedTargetRefs']];
 let activeDomNodes;
 for(const [i,expected] of schedule.entries()){
  const row=checkpoints[i],{stage,completed,oracleChecks,disposed,churned}=expected;
  assert.equal(row?.stage,stage,'Unexpected retention checkpoint at '+i);
  const tracked=Math.ceil(completed/19),ownershipChecks=disposed+churned;
  // Long-lived chart retains chart+navigator+highlight. Each churn
  // instance retains those three plus the overlay and legend handles.
  const counts={completed,oracleChecks,ownershipChecks,oldSourceRefs:tracked,
   oldNodeRefs:backend==='svg'?tracked:0,destroyedSourceRefs:ownershipChecks,
   destroyedTargetRefs:2*ownershipChecks,retainedDestroyedHandles:3*disposed+5*churned};
  for(const [key,value] of Object.entries(counts))assert.equal(row[key],value,stage+' '+key);
  for(const [alive,refs] of alivePairs){
   assert.ok(Number.isSafeInteger(row[alive])&&row[alive]>=0&&row[alive]<=row[refs],stage+' '+alive+' invalid survivor count');
  }
  assert.ok(Number.isSafeInteger(row.liveDomNodes)&&row.liveDomNodes>=0,stage+' invalid DOM count');
  if(stage.startsWith('frame-')){
   assert.ok(row.liveDomNodes>0,stage+' missing live DOM');
   activeDomNodes??=row.liveDomNodes;
   assert.equal(row.liveDomNodes,activeDomNodes,stage+' live DOM count changed');
   assert.equal(row.oldSourcesAlive,0,stage+' previous immutable sources retained');
  }else assert.equal(row.liveDomNodes,0,stage+' unexpected live DOM');
 }
 const last=checkpoints.at(-1);
 for(const [alive] of alivePairs)assert.equal(last[alive],0,last.stage+' '+alive);
}
