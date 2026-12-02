import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RingBuffer,ColumnarData,createChartEngine,buildScene,createHitIndex,createRegistry} from '../dist/index.js';
const config=(data,extra={},series={})=>({width:800,height:400,hitTesting:true,xAxis:{domain:[0,100]},yAxis:{domain:[0,100]},series:[{id:'a',kind:'line',data,...series}],...extra});
const row=i=>({x:i%100,y:i%53===52?null:(i*17)%100,size:i});
function countReads(action){
 const original=ColumnarData.prototype.at;let count=0;
 ColumnarData.prototype.at=function(i){count++;return original.call(this,i);};
 try{action();return count;}finally{ColumnarData.prototype.at=original;}
}
function recorder(){return {scene:undefined,fail:false,render(scene){if(this.fail)throw Error('render failed');this.scene=scene;},destroy(){}};}
test('ring-backed native hit records are not materialized by initial build, frame updates, or index queries',()=>{
 const ring=new RingBuffer(4096);ring.appendMany(Array.from({length:4096},(_,i)=>row(i)));const initial=config(ring.snapshot()),r=recorder();let chart;
 assert.equal(countReads(()=>{chart=createChartEngine(initial,r);chart.getFrame();}),0);
 const query=[100,100,1000];assert.ok(countReads(()=>assert.ok(chart.hitTest(...query)))<=1);
 ring.appendMany([row(4096),row(4097),row(4098)]);const next=config(ring.snapshot());
 assert.equal(countReads(()=>{chart.update(next);chart.getFrame();}),0);
 assert.ok(countReads(()=>assert.ok(chart.hitTest(...query)))<=1);
 const expected=buildScene(next);assert.deepEqual(chart.hitTest(...query),createHitIndex(expected).hitTest(...query));
 assert.deepEqual(chart.getScene(),expected);chart.destroy();
});
test('compact public hit list is an ordinary stable frozen array of frozen records on demand',()=>{
 const ring=new RingBuffer(5);ring.appendMany([{x:1,y:1,size:-0},{x:2,y:null},{x:3,y:3},{x:4,y:4},{x:5,y:null}]);const r=recorder(),chart=createChartEngine(config(ring.snapshot()),r),old=r.scene;
 let list;assert.equal(countReads(()=>{list=old.hitTargets;}),3);
 assert.equal(countReads(()=>assert.equal(old.hitTargets,list)),0);
 assert.ok(Array.isArray(list));assert.ok(Object.isFrozen(list));assert.ok(Object.keys(old).includes('hitTargets'));
 for(const t of list)for(const obj of [t,t.source,t.source.point,t.geometry])assert.ok(Object.isFrozen(obj));
 assert.deepEqual(list.map(t=>t.source.pointIndex),[0,2,3]);
 ring.append({x:6,y:6});chart.update(config(ring.snapshot()));assert.equal(old.hitTargets,list);assert.equal(list[0].source.pointIndex,0);assert.deepEqual(chart.getScene(),buildScene(config(ring.snapshot())));chart.destroy();
});
test('mixed ordinary and compact ranges, fallback partition limit, and renderer materialization agree with full builds',()=>{
 const ring=new RingBuffer(150);ring.appendMany(Array.from({length:150},(_,i)=>row(i)));const r=recorder();
 const spec=()=>({...config(ring.snapshot()),series:[{id:'row',kind:'scatter',data:[{x:10,y:20}]},...Array.from({length:18},(_,i)=>({id:'s'+i,kind:'line',data:ring.snapshot()})),{id:'last',kind:'bar',data:[{x:10,y:20}]}]});
 const chart=createChartEngine(spec(),r);ring.append(row(150));chart.update(spec());const expected=buildScene(spec()),fresh=createHitIndex(expected);
 for(const q of [[100,100,5],[200,200,100],[64,16,Number.MAX_VALUE]])assert.deepEqual(chart.hitTest(...q),fresh.hitTest(...q));
 assert.deepEqual(chart.getScene(),expected);chart.destroy();
});
test('late access to a failed or superseded scene does not change current query results',()=>{
 const ring=new RingBuffer(200);ring.appendMany(Array.from({length:200},(_,i)=>row(i)));const initial=config(ring.snapshot()),r=recorder(),chart=createChartEngine(initial,r),old=r.scene;
 const q=[150,150,Number.MAX_VALUE],before=chart.hitTest(...q);ring.append(row(200));const next=config(ring.snapshot());r.fail=true;assert.throws(()=>chart.update(next),/render failed/);assert.deepEqual(chart.hitTest(...q),before);
 r.fail=false;chart.update(next);assert.deepEqual(old.hitTargets,buildScene(initial).hitTargets);assert.deepEqual(chart.hitTest(...q),createHitIndex(buildScene(next)).hitTest(...q));chart.destroy();
});
test('fragmented fallback and return to compact hits do not carry stale geometry or source indices',()=>{
 const ring=new RingBuffer(2048),normal=Array.from({length:2048},(_,i)=>row(i));ring.appendMany(normal);
 const r=recorder(),chart=createChartEngine(config(ring.snapshot()),r),q=[100,100,Number.MAX_VALUE];chart.hitTest(...q);
 ring.appendMany(Array.from({length:1024},(_,i)=>i%2?{x:i%100,y:null}:row(i)));const fragmented=config(ring.snapshot());
 assert.ok(countReads(()=>chart.update(fragmented))>100);assert.deepEqual(chart.hitTest(...q),createHitIndex(buildScene(fragmented)).hitTest(...q));assert.deepEqual(chart.getScene(),buildScene(fragmented));
 ring.appendMany(normal);const compact=config(ring.snapshot());assert.equal(countReads(()=>chart.update(compact)),0);assert.deepEqual(chart.hitTest(...q),createHitIndex(buildScene(compact)).hitTest(...q));assert.deepEqual(chart.getScene(),buildScene(compact));chart.destroy();
});
test('sampling, culling, mutable rows and custom builders preserve their explicit hit mappings',()=>{
 const ring=new RingBuffer(150);ring.appendMany(Array.from({length:150},(_,i)=>row(i)));
 const r=recorder(),registry=createRegistry().register('custom',{build(s,c){return [{type:'dots',coordinates:new Float64Array([c.x.map(3),c.y.map(4)]),color:'red',radius:2,pointIndices:Uint32Array.of(1)}];}});
 const cfg=()=>({...config(ring.snapshot(),{}, {sampling:{algorithm:'min-max',maxPointsPerSegment:8}}),series:[{id:'sampled',kind:'line',data:ring.snapshot(),sampling:{algorithm:'min-max',maxPointsPerSegment:8}},{id:'culled',kind:'line',data:ring.snapshot(),viewportCulling:true},{id:'custom',kind:'custom',data:[{x:1,y:2},{x:3,y:4}]},{id:'mutable',kind:'scatter',data:[{x:8,y:9}]}]});
 const chart=createChartEngine(cfg(),r,registry);ring.append(row(150));const next=cfg();chart.update(next);const fresh=buildScene(next,registry);assert.deepEqual(chart.getScene(),fresh);assert.deepEqual(chart.hitTest(100,100,Number.MAX_VALUE),createHitIndex(fresh).hitTest(100,100,Number.MAX_VALUE));chart.destroy();
});
test('internal hit slices preserve ordering and row addresses across partially intersected ranges',async()=>{
 const {HitList,arrayHits,lineHits}=await import('../dist/hit-storage.js');
 const ring=new RingBuffer(4);ring.appendMany([{x:1,y:1},{x:2,y:null},{x:3,y:3},{x:4,y:4}]);const data=ring.snapshot(),scene=buildScene(config(data));
 const compact=lineHits(data,'a',[{start:0,end:1},{start:2,end:4}],scene.marks),ordinary=arrayHits(scene.hitTargets),all=new HitList([compact,ordinary]);
 assert.equal(all.length,6);assert.equal(all.rowAt(4),2);assert.equal(all.slice(0,0).length,0);
 const slice=all.slice(1,5);assert.equal(slice.length,4);assert.deepEqual(Array.from({length:4},(_,i)=>slice.at(i)),[...scene.hitTargets,...scene.hitTargets].slice(1,5));
 assert.equal(slice.rowAt(0),2);assert.deepEqual(slice.geometryAt(3),scene.hitTargets[1].geometry);
 assert.throws(()=>lineHits(data,'a',[],scene.marks),/Invalid native line run count/);
 assert.throws(()=>lineHits(data,'a',[{start:0,end:2},{start:2,end:4}],scene.marks),/Invalid native line run/);
});
