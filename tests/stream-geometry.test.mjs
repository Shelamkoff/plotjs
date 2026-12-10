import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RingBuffer,ColumnarData,LinearScale,buildScene,createChartEngine,createRegistry,createHitIndex} from '../dist/index.js';
const row=i=>({x:i%100,y:(i*7)%100});
const cfg=(data,extra={},series={})=>({width:640,height:360,xAxis:{domain:[0,100]},yAxis:{domain:[0,100]},series:[{id:'a',kind:'line',data,...series}],...extra});
function recorder(){return {scene:undefined,fail:false,render(scene){if(this.fail)throw Error('failed render');this.scene=scene;},destroy(){}};}
function countMaps(fn){let count=0;const original=LinearScale.prototype.map;LinearScale.prototype.map=function(value){count++;return original.call(this,value);};try{fn();return count;}finally{LinearScale.prototype.map=original;}}
test('ring-backed line projects only the new tail and preserves previous buffers',()=>{
 const ring=new RingBuffer(1000);ring.appendMany(Array.from({length:1000},(_,i)=>row(i)));const initial=cfg(ring.snapshot()),r=recorder(),chart=createChartEngine(initial,r);
 const old=r.scene.marks[0],previous=old.coordinates.slice();ring.appendMany([row(1000),row(1001)]);const next=cfg(ring.snapshot());
 const incremental=countMaps(()=>chart.update(next)),full=countMaps(()=>buildScene(next));
 assert.ok(incremental<full/10,`expected tail-only projection: ${incremental} vs ${full}`);
 assert.deepEqual(chart.getScene(),buildScene(next));assert.deepEqual(old.coordinates,previous);assert.notEqual(r.scene.marks[0].coordinates,old.coordinates);chart.destroy();
});
test('append without eviction, both orientations, nonmonotone and duplicate X',()=>{
 for(const orientation of ['vertical','horizontal']){
  const ring=new RingBuffer(32);ring.appendMany([row(2),row(1),row(2)]);const r=recorder(),chart=createChartEngine(cfg(ring.snapshot(),{orientation}),r);
  for(const rows of [[row(4)],[row(2),row(0)],Array.from({length:31},(_,i)=>row(i))]){
   ring.appendMany(rows);const next=cfg(ring.snapshot(),{orientation});chart.update(next);assert.deepEqual(chart.getScene(),buildScene(next));
  }chart.destroy();
 }
});
test('mixed modes remain equivalent for gaps, sampling, culling, hits, clear, foreign and reverse snapshots',()=>{
 const a=new RingBuffer(6),b=new RingBuffer(6);a.appendMany([row(1),row(2),row(3)]);b.appendMany([row(5),row(6),row(7)]);const first=a.snapshot(),r=recorder(),chart=createChartEngine(cfg(first),r);
 const check=(data,extra={},series={})=>{const next=cfg(data,extra,series);chart.update(next);assert.deepEqual(chart.getScene(),buildScene(next));};
 a.append(row(4));const second=a.snapshot();check(second);check(first);check(second);check(b.snapshot());check(second);
 a.append({x:9,y:null});check(a.snapshot());a.append(row(5));check(a.snapshot());a.clear();check(a.snapshot());a.append(row(8));check(a.snapshot());a.append(row(9));check(a.snapshot());
 a.appendMany([row(1),row(2),row(3),row(4),row(5),row(6)]);check(a.snapshot());a.append(row(7));check(a.snapshot(),{hitTesting:true});a.append(row(8));check(a.snapshot(),{hitTesting:true});
 a.append(row(9));check(a.snapshot(),{},{sampling:{algorithm:'lttb',maxPointsPerSegment:3}});a.append(row(10));check(a.snapshot(),{},{sampling:{algorithm:'lttb',maxPointsPerSegment:3}});
 a.append(row(11));check(a.snapshot(),{},{viewportCulling:true});a.append(row(12));check(a.snapshot(),{},{viewportCulling:true});
 check(new ColumnarData({x:Float64Array.of(1,2),y:Float64Array.of(3,4)}));chart.destroy();
});
test('failed renders retain last committed overlapping snapshot; changed options invalidate',()=>{
 const ring=new RingBuffer(8);ring.appendMany([row(0),row(1),row(2),row(3)]);const initial=cfg(ring.snapshot()),r=recorder(),chart=createChartEngine(initial,r),old=chart.getScene();
 ring.append(row(4));r.fail=true;assert.throws(()=>chart.update(cfg(ring.snapshot())),/failed render/);assert.deepEqual(chart.getScene(),old);r.fail=false;
 ring.append(row(5));const next=cfg(ring.snapshot());chart.update(next);assert.deepEqual(chart.getScene(),buildScene(next));
 ring.append(row(6));const changed=cfg(ring.snapshot(),{xAxis:{domain:[0,200]},orientation:'horizontal'},{style:{lineWidth:4}});chart.update(changed);assert.deepEqual(chart.getScene(),buildScene(changed));
 ring.append({x:300,y:20});assert.throws(()=>chart.update(cfg(ring.snapshot())),/outside fixed domain/);assert.deepEqual(chart.getScene(),buildScene(changed));chart.destroy();
});
test('seeded FIFO updates match fresh projection across clears, snapshots and configuration changes',()=>{
 let state=33219;const rng=()=>((state=Math.imul(state,1664525)+1013904223>>>0)/2**32);
 for(const capacity of [1,2,7,32]){
  const ring=new RingBuffer(capacity),r=recorder(),chart=createChartEngine(cfg(ring.snapshot()),r);let saved=ring.snapshot();
  for(let trial=0;trial<150;trial++){
   if(rng()<.04)ring.clear();else ring.appendMany(Array.from({length:Math.floor(rng()*capacity*2)},()=>({x:Math.floor(rng()*100),y:rng()<.1?null:Math.floor(rng()*100)})));
   const next=cfg(rng()<.06?saved:ring.snapshot(),{orientation:rng()<.3?'horizontal':'vertical',hitTesting:rng()<.15});chart.update(next);assert.deepEqual(chart.getScene(),buildScene(next));if(rng()<.1)saved=ring.snapshot();
  }chart.destroy();
 }
});
test('ring provenance tracks complete batches, epochs and chronological overlap',async()=>{
 const {snapshotOverlap}=await import('../dist/ring-buffer.js');
 const a=new RingBuffer(5),b=new RingBuffer(5),empty=a.snapshot();a.appendMany([row(0),row(1),row(2)]);const first=a.snapshot();
 a.appendMany([row(3),row(4),row(5)]);const second=a.snapshot();assert.deepEqual(snapshotOverlap(first,second),{offset:1,count:2});
 assert.equal(snapshotOverlap(second,first),undefined);assert.equal(snapshotOverlap(first,first),undefined);assert.equal(snapshotOverlap(empty,first),undefined);assert.equal(snapshotOverlap(second,b.snapshot()),undefined);
 a.appendMany(Array.from({length:8},(_,i)=>row(6+i)));const third=a.snapshot();assert.equal(snapshotOverlap(second,third),undefined);
 a.append(row(14));const fourth=a.snapshot();assert.deepEqual(snapshotOverlap(third,fourth),{offset:1,count:4});
 a.clear();a.appendMany([row(14),row(15)]);assert.equal(snapshotOverlap(fourth,a.snapshot()),undefined);
});
test('native logarithmic and time axes project identical retained vertices',()=>{
 const ring=new RingBuffer(10);ring.appendMany([{x:1,y:1},{x:2,y:10},{x:3,y:100}]);
 for(const orientation of ['vertical','horizontal']){
  const axes={orientation,xAxis:{scale:'time',domain:[0,100]},yAxis:{scale:'log',domain:[1,1000]}};
  const chart=createChartEngine(cfg(ring.snapshot(),axes),recorder());ring.append({x:4,y:50});const next=cfg(ring.snapshot(),axes);chart.update(next);assert.deepEqual(chart.getScene(),buildScene(next));chart.destroy();
 }
});
test('an unrepresentable new viewport projection fails identically and preserves the committed scene',()=>{
 const ring=new RingBuffer(4);ring.appendMany([{x:0,y:1},{x:1e-300,y:2}]);const extra={xAxis:{domain:[0,Number.MAX_VALUE],viewport:[0,1e-300]}};
 const chart=createChartEngine(cfg(ring.snapshot(),extra),recorder()),before=chart.getScene();ring.append({x:Number.MAX_VALUE,y:3});const next=cfg(ring.snapshot(),extra);
 assert.throws(()=>buildScene(next),/Unrepresentable viewport projection/);assert.throws(()=>chart.update(next),/Unrepresentable viewport projection/);assert.deepEqual(chart.getScene(),before);chart.destroy();
});

test('gapped streams reuse whole untouched runs and project only appended rows',()=>{
 const ring=new RingBuffer(1000),rows=Array.from({length:1000},(_,i)=>({x:i%100,y:i%50===49?null:i%100}));
 ring.appendMany(rows);const r=recorder(),chart=createChartEngine(cfg(ring.snapshot()),r),old=r.scene;
 ring.appendMany([{x:1,y:3},{x:2,y:null},{x:3,y:7}]);const next=cfg(ring.snapshot());
 const incremental=countMaps(()=>chart.update(next)),full=countMaps(()=>buildScene(next));
 assert.ok(incremental<full/10,`${incremental} vs ${full}`);
 assert.equal(r.scene.marks[1],old.marks[1]);
 assert.deepEqual(chart.getScene(),buildScene(next));chart.destroy();
});
test('streamed hit targets retain exact data and current local indices after eviction',()=>{
 const ring=new RingBuffer(1000);ring.appendMany(Array.from({length:1000},(_,i)=>({x:i%100,y:i%50===49?null:i%100,size:i})));
 const r=recorder(),chart=createChartEngine(cfg(ring.snapshot(),{hitTesting:true}),r),old=r.scene;
 ring.appendMany([{x:1,y:2,size:1000},{x:2,y:null},{x:3,y:4}]);const next=cfg(ring.snapshot(),{hitTesting:true});
 const incremental=countMaps(()=>chart.update(next)),full=countMaps(()=>buildScene(next));
 assert.ok(incremental<full/10,`${incremental} vs ${full}`);
 const before=old.hitTargets.find(t=>t.source.pointIndex===20),after=r.scene.hitTargets.find(t=>t.source.pointIndex===17);
 assert.deepEqual(after.source.point,before.source.point);assert.deepEqual(after.geometry,before.geometry);
 assert.equal(after.source.pointIndex,17);assert.equal(before.source.pointIndex,20);
 assert.deepEqual(chart.getScene(),buildScene(next));chart.destroy();
});
test('streamed hit shape changes between singleton dot and polyline, and indices remain exact',()=>{
 // Explicit FIFO run membership, independent of both native builders.
 const stages=[
  {ids:[1,2,3,4],runs:[[1,2],[4]]},
  {ids:[1,2,3,4,5],runs:[[1,2],[4,5]]},
  {ids:[2,3,4,5,6],runs:[[2],[4,5,6]]},
  {ids:[3,4,5,6,7],runs:[[4,5,6]]},
  {ids:[4,5,6,7,8],runs:[[4,5,6],[8]]},
  {ids:[5,6,7,8,9],runs:[[5,6],[8]]},
  {ids:[6,7,8,9,10],runs:[[6],[8]]},
  {ids:[7,8,9,10,11],runs:[[8]]},
  {ids:[8,9,10,11,12],runs:[[8]]},
  {ids:[9,10,11,12,13],runs:[]},
  {ids:[10,11,12,13,14],runs:[[14]]}
 ];
 const missing=new Set([3,7,9,10,11,12,13]);
 const point=i=>({x:i,y:missing.has(i)?null:i});
 let checked=0;
 for(const snapshotStorage of ['contiguous','segmented'])for(const orientation of ['vertical','horizontal']){
  const ring=new RingBuffer(5,{snapshotStorage});
  const position=i=>orientation==='horizontal'?[32+8*i,32+8*i]:[32+8*i,160-8*i];
  const options={width:192,height:192,insets:{top:32,right:32,bottom:32,left:32},
   xAxis:{domain:[0,16],viewport:[0,16]},yAxis:{domain:[0,16],viewport:[0,16]},hitTesting:true,orientation};
  const style={fill:'red',stroke:'blue',radius:4,lineWidth:2};
  const make=()=>cfg(ring.snapshot(),options,{style});
  function expected(stage){
   const marks=stage.runs.map(run=>{
    const coordinates=Float64Array.from(run.flatMap(position));
    return run.length===1?{type:'dots',coordinates,color:'red',radius:4}:{type:'polyline',coordinates,color:'blue',lineWidth:2};
   });
   const hits=stage.runs.flatMap(run=>run.map(i=>{
    const [x,y]=position(i);
    const geometry=run.length===1?{kind:'circle',x,y,radius:4}:{kind:'point',x,y};
    return {source:{kind:'cartesian',seriesId:'a',pointIndex:stage.ids.indexOf(i),point:point(i)},geometry};
   }));
   return {marks,hits};
  }
  function verify(scene,index,stage){
   const {marks,hits}=expected(stage);
   assert.deepEqual(scene.plot,{x:32,y:32,width:128,height:128});
   assert.deepEqual(scene.marks,marks);
   assert.deepEqual(scene.hitTargets,hits);
   // Test both actual and absent centers and the closed singleton
   // boundary; a stale singleton shape or a stale ordinal must fail.
   for(let i=1;i<=14;i++){
    const [x,y]=position(i),target=hits.find(t=>t.source.point.x===i);
    assert.deepEqual(index.hitTest(x,y,0),target?{...target,distance:0}:undefined);
    assert.deepEqual(index.hitTest(x+4,y,0),target?.geometry.kind==='circle'?{...target,distance:0}:undefined);
    assert.equal(index.hitTest(x+5,y,0),undefined);
   }
   return hits;
  }
  ring.appendMany(stages[0].ids.map(point));
  const r=recorder(),chart=createChartEngine(make(),r),saved=[];
  try{
   for(const [j,stage] of stages.entries()){
    if(j){ring.append(point(stage.ids.at(-1)));chart.update(make());}
    assert.deepEqual([...ring.snapshot()],stage.ids.map(point));
    const scene=chart.getScene(),hits=verify(scene,chart,stage);
    assert.equal(chart.getHitTargetCount(),hits.length);
    for(const [i,target] of hits.entries())assert.deepEqual(chart.getHitTargetAt(i),target);
    assert.equal(chart.getHitTargetAt(hits.length),undefined);
    // Cold parity supplements, but does not define, the contract oracle.
    assert.deepEqual(scene,buildScene(make()));
    saved.push({scene,index:createHitIndex(scene),stage});checked++;
   }
   for(const {scene,index,stage} of saved)verify(scene,index,stage);
  }finally{chart.destroy();}
 }
 assert.equal(checked,44);
});
test('append without eviction preserves retained hit values and unchanged mark identity',()=>{
 const ring=new RingBuffer(12);ring.appendMany([{x:1,y:1},{x:2,y:null},{x:3,y:3},{x:4,y:4}]);
 const r=recorder(),chart=createChartEngine(cfg(ring.snapshot(),{hitTesting:true}),r),old=r.scene;
 ring.append({x:5,y:5});const next=cfg(ring.snapshot(),{hitTesting:true});chart.update(next);
 assert.deepEqual(r.scene.hitTargets[0],old.hitTargets[0]);assert.deepEqual(r.scene.hitTargets[1],old.hitTargets[1]);assert.equal(r.scene.marks[0],old.marks[0]);
 assert.deepEqual(chart.getScene(),buildScene(next));chart.destroy();
});
test('heavily fragmented snapshots reuse geometry without losing points or gap boundaries',()=>{
 const ring=new RingBuffer(2048);ring.appendMany(Array.from({length:2048},(_,i)=>({x:i%100,y:i%2?null:i%100})));
 const r=recorder(),chart=createChartEngine(cfg(ring.snapshot(),{hitTesting:true}),r);
 ring.appendMany([{x:1,y:2},{x:2,y:null}]);const next=cfg(ring.snapshot(),{hitTesting:true});
 const full=countMaps(()=>buildScene(next)),incremental=countMaps(()=>chart.update(next));
 assert.ok(incremental<full/10);assert.deepEqual(chart.getScene(),buildScene(next));chart.destroy();
});
test('streamed hit queries and geometry agree with fresh builds through 800 fixed-scale updates',()=>{
 let seed=29853;const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
 for(const capacity of [2,3,11,101])for(const orientation of ['vertical','horizontal']){
  const ring=new RingBuffer(capacity),options={hitTesting:true,orientation},r=recorder(),chart=createChartEngine(cfg(ring.snapshot(),options),r);
  for(let trial=0;trial<100;trial++){
   if(rand()<.03)ring.clear();else ring.appendMany(Array.from({length:1+Math.floor(rand()*Math.min(5,capacity+1))},()=>({x:Math.floor(rand()*10),y:rand()<.3?null:Math.floor(rand()*10),size:rand()<.5?0:3})));
   const next=cfg(ring.snapshot(),options);chart.update(next);
   const expected=buildScene(next);assert.deepEqual(chart.getScene(),expected);
   const fresh=createChartEngine(next,recorder());
   for(const hit of expected.hitTargets.slice(-3)){
    const {x,y}=hit.geometry;assert.deepEqual(chart.hitTest(x,y,0),fresh.hitTest(x,y,0));
   }
   fresh.destroy();
  }chart.destroy();
 }
});
test('reusing streamed hits after renderer and listener errors retains correct committed state',()=>{
 const ring=new RingBuffer(8);ring.appendMany([{x:0,y:1},{x:1,y:null},{x:2,y:3},{x:3,y:4}]);
 const options={hitTesting:true},r=recorder(),chart=createChartEngine(cfg(ring.snapshot(),options),r),old=chart.getScene();
 ring.append({x:4,y:5});r.fail=true;assert.throws(()=>chart.update(cfg(ring.snapshot(),options)),/failed render/);assert.deepEqual(chart.getScene(),old);r.fail=false;
 const unsubscribe=chart.on('update',()=>{throw Error('observer failed');});ring.append({x:5,y:null});const next=cfg(ring.snapshot(),options);
 assert.throws(()=>chart.update(next),/committed/);assert.deepEqual(chart.getScene(),buildScene(next));unsubscribe();
 ring.appendMany([{x:6,y:6},{x:7,y:7},{x:8,y:8}]);const latest=cfg(ring.snapshot(),options);chart.update(latest);assert.deepEqual(chart.getScene(),buildScene(latest));chart.destroy();
});
test('multiple ring streams and named axes preserve current draw-order tie breaking',()=>{
 const a=new RingBuffer(4),b=new RingBuffer(4);const rows=[{x:1,y:1},{x:2,y:null},{x:3,y:3},{x:4,y:4}];a.appendMany(rows);b.appendMany(rows);
 const spec=(reverse=false)=>{const series=[{id:'a',kind:'line',data:a.snapshot(),yAxis:'secondary'},{id:'b',kind:'line',data:b.snapshot(),yAxis:'secondary'}];return {...cfg(a.snapshot(),{hitTesting:true,yAxes:[{id:'secondary',domain:[0,100]}]}),series:reverse?series.reverse():series};};
 const r=recorder(),chart=createChartEngine(spec(),r);
 a.append({x:5,y:5});b.append({x:5,y:5});const next=spec(true);chart.update(next);
 const expected=buildScene(next);assert.deepEqual(chart.getScene(),expected);
 const hit=expected.hitTargets.at(-1),{x,y}=hit.geometry;
 assert.equal(chart.hitTest(x,y,0).source.seriesId,'a');chart.destroy();
});
test('streamed nonfinite projection with hit testing is rejected without replacing the committed frame',()=>{
 const ring=new RingBuffer(5);ring.appendMany([{x:0,y:1},{x:1e-300,y:2},{x:0,y:null}]);const extra={hitTesting:true,xAxis:{domain:[0,Number.MAX_VALUE],viewport:[0,1e-300]}};
 const chart=createChartEngine(cfg(ring.snapshot(),extra),recorder()),before=chart.getScene();ring.append({x:Number.MAX_VALUE,y:3});const next=cfg(ring.snapshot(),extra);
 assert.throws(()=>buildScene(next),/Unrepresentable viewport projection/);assert.throws(()=>chart.update(next),/Unrepresentable viewport projection/);assert.deepEqual(chart.getScene(),before);chart.destroy();
});
