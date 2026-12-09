import assert from 'node:assert/strict';

// A successful page status is necessary but does not establish that the
// requested workload, samples and required contract comparisons ran.
export function assertBrowserLoadEvidence(request,report){
 assert.ok(report&&typeof report==='object','Missing browser load report');
 const {backend,kind,count,frames}=request,members=['grouped','stacked'].includes(kind)?3:1;
 const hitTesting=request.hits!==0,batch=Math.min(100,Math.floor(count/8));
 const expected={backend,kind,count,frames,members,batch,cached:request.cached!==0,hitTesting,
  orientation:request.orientation??'vertical',gaps:request.gaps!==0,viewport:request.viewport===1,
  geometryParity:true,geometryMode:hitTesting&&count*members>300000?'large-hit-disabled':'as-rendered',
  queryOracle:hitTesting,outputParity:backend==='model'?undefined:true,ownershipReleased:true};
 for(const [key,value] of Object.entries(expected))assert.equal(report[key],value,'Browser workload '+key);
 for(const flag of ['growth','mixed','stable'])assert.equal(report[flag],request[flag]===1?true:undefined,'Browser workload '+flag);
 if(request.growth===1){
  const warmup=request.pathProbe||request.svgProbe?4:2;
  const probe=request.probe&&backend!=='model'?1:0;
  assert.equal(report.finalRows,count+(frames+warmup+probe)*batch,'Browser workload finalRows');
 }else assert.equal(report.finalRows,undefined,'Unexpected finalRows');
 const mixed=request.mixed===1,phases=request.phases===1;
 const samples={snapshots:frames,updates:frames,queries:hitTesting?frames:0,
  changed:mixed?Math.ceil(frames/2):0,unchanged:mixed?Math.floor(frames/2):0,phases:phases?frames:0};
 assert.ok(report.samples&&typeof report.samples==='object','Missing samples');
 for(const [key,value] of Object.entries(samples))assert.equal(report.samples[key],value,'Browser samples '+key);
 assert.ok(Number.isFinite(report.initialMs)&&report.initialMs>=0,'Invalid initialMs');
 function timing(name,value){assert.ok(value&&Number.isFinite(value.p50)&&Number.isFinite(value.p95)&&value.p50>=0&&value.p95>=value.p50,'Invalid '+name);}
 timing('snapshotMs',report.snapshotMs);timing('updateAndFlushMs',report.updateAndFlushMs);
 if(hitTesting)timing('queryMs',report.queryMs);else assert.equal(report.queryMs,undefined,'Unexpected queryMs');
 if(mixed){timing('changedMs',report.changedMs);timing('unchangedMs',report.unchangedMs);}
 else{assert.equal(report.changedMs,undefined,'Unexpected changedMs');assert.equal(report.unchangedMs,undefined,'Unexpected unchangedMs');}
 if(phases){for(const key of ['serialize','model','nativeD','prepare','commit','layout','total'])timing('phases.'+key,report.phases?.[key]);}
 else assert.equal(report.phases,undefined,'Unexpected phases');
 if(backend==='svg')assert.ok(Number.isSafeInteger(report.domNodes)&&report.domNodes>0,'Missing SVG domNodes');
 else assert.equal(report.domNodes,undefined,'Unexpected domNodes');
 if(request.probe&&backend!=='model'){
  const ops=report.operations;
  assert.ok(ops&&typeof ops==='object','Missing operations');
  for(const key of backend==='svg'?['addedNodes','removedNodes']:['fillRects'])assert.ok(Number.isSafeInteger(ops[key])&&ops[key]>=0,'Invalid operations.'+key);
  for(const [key,value] of Object.entries(ops))assert.ok(Number.isSafeInteger(value)&&value>=0,'Invalid operations.'+key);
 }else assert.equal(report.operations,undefined,'Unexpected operations');
}
