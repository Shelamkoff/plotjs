import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RingBuffer,ColumnarData,LinearScale,buildScene,createChartEngine,createRegistry} from '../dist/index.js';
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
test('fallbacks are equivalent for gaps, sampling, culling, hits, clear, foreign and reverse snapshots',()=>{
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
