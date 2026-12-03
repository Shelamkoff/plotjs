import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,LinearScale,buildScene,createChartEngine,createHitIndex,SeriesRegistry} from '../dist/index.js';
import {scatterHits} from '../dist/hit-storage.js';
const row=i=>({x:i%100,y:i%19===18?null:(i*17)%100,size:i});
const config=(data,extra={},series={})=>({width:800,height:450,xAxis:{domain:[0,100]},yAxis:{domain:[0,100]},hitTesting:true,series:[{id:'a',kind:'scatter',data,...series}],...extra});
const recorder=()=>({scene:undefined,fail:false,render(scene){if(this.fail)throw Error('device');this.scene=scene;},destroy(){}});
function countMaps(fn){let count=0;const original=LinearScale.prototype.map;LinearScale.prototype.map=function(value){count++;return original.call(this,value);};try{fn();return count;}finally{LinearScale.prototype.map=original;}}
function traceUint(fn){const original=globalThis.Uint32Array;let count=0;globalThis.Uint32Array=new Proxy(original,{construct(target,args){count++;return Reflect.construct(target,args,target);}});try{fn();return count;}finally{globalThis.Uint32Array=original;}}
function equivalent(chart,cfg){
 const fresh=buildScene(cfg);assert.deepEqual(chart.getScene(),fresh);
 if(cfg.hitTesting){
  const expected=createHitIndex(fresh),p=fresh.plot;
  for(const q of [[p.x,p.y,0],[p.x+p.width*.3,p.y+p.height*.6,6],[p.x+p.width/2,p.y+p.height/2,Number.MAX_VALUE]])assert.deepEqual(chart.hitTest(...q),expected.hitTest(...q));
 }
}
test('ring scatter projects only new nonmissing rows and preserves one dense dot buffer in both orientations',()=>{
 for(const orientation of ['vertical','horizontal'])for(const hitTesting of [false,true]){
  const ring=new RingBuffer(3000);ring.appendMany(Array.from({length:3000},(_,i)=>({...row(i),y:i%97===96?null:(i*17)%100})));
  const cfg=config(ring.snapshot(),{orientation,hitTesting}),r=recorder();let chart;
  assert.equal(traceUint(()=>{chart=createChartEngine(cfg,r);}),0);
  const old=r.scene,coordinates=old.marks[0].coordinates.slice();
  ring.appendMany([row(3000),{x:1,y:null},row(3002),row(3003)]);
  const next=config(ring.snapshot(),{orientation,hitTesting});
  let incremental;assert.equal(traceUint(()=>{incremental=countMaps(()=>chart.update(next));}),0);
  const full=countMaps(()=>buildScene(next));assert.ok(incremental<full/20,incremental+' vs '+full);
  assert.notEqual(r.scene.marks[0].coordinates,old.marks[0].coordinates);
  assert.deepEqual(old.marks[0].coordinates,coordinates);equivalent(chart,next);
  if(hitTesting)assert.deepEqual(old.hitTargets,buildScene(cfg).hitTargets);
  chart.destroy();
 }
});
test('gap-only eviction/appending can reuse the mark but never stale source indices; all missing and fresh recovery',()=>{
 const ring=new RingBuffer(5);ring.appendMany([{x:1,y:null},{x:2,y:4,size:-0},{x:3,y:5},{x:4,y:null},{x:5,y:null}]);
 const r=recorder(),initial=config(ring.snapshot()),chart=createChartEngine(initial,r),old=r.scene;
 ring.append({x:6,y:null});const next=config(ring.snapshot());chart.update(next);
 assert.equal(r.scene.marks[0],old.marks[0]);assert.equal(old.hitTargets[0].source.pointIndex,1);assert.equal(r.scene.hitTargets[0].source.pointIndex,0);
 assert.ok(Object.is(r.scene.hitTargets[0].source.point.size,-0));equivalent(chart,next);
 for(const p of [{x:7,y:null},{x:8,y:null},{x:9,y:2},{x:10,y:2}]){ring.append(p);const cfg=config(ring.snapshot());chart.update(cfg);equivalent(chart,cfg);}
 chart.destroy();
});
test('non-ring immutable scatter has compact mappings without changing standalone or custom builder semantics',()=>{
 const points=[{x:10,y:15},{x:20,y:null},{x:30,y:0,size:-0},{x:10,y:15}];
 const data=new ColumnarData({x:Float64Array.from(points,p=>p.x),y:Float64Array.from(points,p=>p.y??NaN),size:Float64Array.from(points,p=>p.size??NaN)});
 let chart;const cfg=config(data),r=recorder();
 assert.equal(traceUint(()=>{chart=createChartEngine(cfg,r);}),0);equivalent(chart,cfg);
 assert.deepEqual(r.scene.hitTargets.map(t=>t.source.pointIndex),[0,2,3]);
 const g=r.scene.hitTargets[0].geometry;assert.equal(chart.hitTest(g.x,g.y,0).source.pointIndex,3);
 assert.deepEqual(chart.getScene(),buildScene(config(points)));chart.destroy();
 const mapping=Uint32Array.of(3),registry=new SeriesRegistry().register('scatter',{build(){return [{type:'dots',coordinates:Float64Array.of(120,180),color:'red',radius:2,pointIndices:mapping}];}});
 const c=createChartEngine(cfg,recorder(),registry);mapping[0]=0;assert.equal(c.getScene().hitTargets[0].source.pointIndex,3);c.update(cfg);assert.equal(c.getScene().hitTargets[0].source.pointIndex,0);c.destroy();
});
test('stream scatter matches fresh time/log and named-axis projections and invalidates on key changes or failed renders',()=>{
 const ring=new RingBuffer(200);ring.appendMany(Array.from({length:200},(_,i)=>({x:i%100,y:i%17===0?null:1+i%90})));
 const axes={xAxis:{scale:'time',domain:[0,100],viewport:[10,90]},yAxis:{domain:[0,100]},yAxes:[{id:'secondary',scale:'log',domain:[1,100]}],orientation:'horizontal'};
 const r=recorder(),initial=config(ring.snapshot(),axes,{yAxis:'secondary'}),chart=createChartEngine(initial,r),old=chart.getScene(),q=[300,200,100],hit=chart.hitTest(...q);
 ring.append({x:50,y:4});r.fail=true;assert.throws(()=>chart.update(config(ring.snapshot(),axes,{yAxis:'secondary'})),/device/);assert.deepEqual(chart.getScene(),old);assert.deepEqual(chart.hitTest(...q),hit);
 r.fail=false;ring.append({x:5,y:80});
 for(const options of [axes,{...axes,width:900},{...axes,orientation:'vertical'},{...axes,yAxes:[{id:'secondary',scale:'log',domain:[1,200]}]}]){
  const next=config(ring.snapshot(),options,{yAxis:'secondary',style:{radius:5}});chart.update(next);equivalent(chart,next);ring.append({x:9,y:2});
 }
 ring.append({x:101,y:2});assert.throws(()=>chart.update(config(ring.snapshot(),axes,{yAxis:'secondary'})),/outside fixed domain/);chart.destroy();
});
test('seeded scatter updates preserve full parity through reverse/foreign snapshots, wraps, clears and configuration changes',()=>{
 let seed=0x5ca771;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
 for(const capacity of [1,2,7,32,150]){
  const ring=new RingBuffer(capacity),foreign=new RingBuffer(capacity);foreign.append(row(42));let saved=ring.snapshot();
  const r=recorder(),chart=createChartEngine(config(saved),r);
  for(let i=0;i<100;i++){
   if(random()<.05)ring.clear();else ring.appendMany(Array.from({length:Math.floor(random()*capacity*2)},()=>({x:Math.floor(random()*100),y:random()<.2?null:Math.floor(random()*100),size:random()})));
   const data=random()<.05?foreign.snapshot():random()<.1?saved:ring.snapshot();
   const cfg=config(data,{orientation:random()<.4?'horizontal':'vertical',hitTesting:random()<.8,width:random()<.1?900:800},{style:{radius:random()<.15?4:3}});
   chart.update(cfg);equivalent(chart,cfg);if(random()<.1)saved=ring.snapshot();
  }
  chart.destroy();
 }
});
test('fragmented stream uses explicit mapping, then safely returns to compact rows',()=>{
 const n=4096,ring=new RingBuffer(n);
 ring.appendMany(Array.from({length:n},(_,i)=>({x:i%100,y:i%2?null:i%100})));
 const r=recorder();let chart;
 assert.ok(traceUint(()=>{chart=createChartEngine(config(ring.snapshot()),r);})>0);
 let cfg=config(ring.snapshot());equivalent(chart,cfg);
 ring.appendMany(Array.from({length:n},(_,i)=>({x:i%100,y:i%100})));cfg=config(ring.snapshot());
 assert.equal(traceUint(()=>chart.update(cfg)),0);equivalent(chart,cfg);
 ring.append(row(n));cfg=config(ring.snapshot());assert.equal(traceUint(()=>chart.update(cfg)),0);equivalent(chart,cfg);chart.destroy();
 const data=new ColumnarData({x:Float64Array.of(1),y:Float64Array.of(2)});
 assert.throws(()=>scatterHits(data,'a',[{start:0,end:1}],[]),/Invalid native scatter geometry/);
 assert.throws(()=>scatterHits(data,'a',[],[{type:'dots',coordinates:Float64Array.of(1,2),radius:2,color:'red'}]),/Invalid native scatter run count/);
});
