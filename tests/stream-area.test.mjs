import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,LinearScale,buildScene,createChartEngine,createHitIndex,createRegistry,SeriesRegistry} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {carryStreamGrids,createCachedHitIndex} from '../dist/hit.js';
import {lineHits} from '../dist/hit-storage.js';

const row=i=>({x:i,y:i%101===100?null:(i*17%101)/5-10,size:i});
const columns=rows=>new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN),size:Float64Array.from(rows,p=>p.size??NaN)});
const config=(data,extra={},series={})=>({width:800,height:450,xAxis:{domain:[0,10000]},yAxis:{domain:[-10,15]},hitTesting:true,series:[{id:'a',kind:'area',data,baseline:-3,...series}],...extra});
const recorder=()=>({scene:undefined,fail:false,render(scene){if(this.fail)throw Error('device');this.scene=scene;},destroy(){}});
function countMaps(fn){let count=0;const original=LinearScale.prototype.map;LinearScale.prototype.map=function(value){count++;return original.call(this,value);};try{fn();return count;}finally{LinearScale.prototype.map=original;}}
function countUint(fn){let count=0;const original=globalThis.Uint32Array;globalThis.Uint32Array=new Proxy(original,{construct(target,args){count++;return Reflect.construct(target,args,target);}});try{fn();return count;}finally{globalThis.Uint32Array=original;}}
function queries(scene){
 const p=scene.plot;
 return [[p.x,p.y,0],[p.x+p.width/2,p.y+p.height/2,6],[p.x+p.width,p.y+p.height,Number.MAX_VALUE],[p.x-1,p.y,100],...(scene.hitTargets??[]).slice(-5).map(t=>[t.geometry.x,t.geometry.y,0])];
}
function compare(index,scene,qs=queries(scene)){const fresh=createHitIndex(scene);for(const q of qs)assert.deepEqual(index.hitTest(...q),fresh.hitTest(...q));}
function equivalent(chart,cfg){const expected=buildScene(cfg);assert.deepEqual(chart.getScene(),expected);if(cfg.hitTesting)compare(chart,expected);return expected;}
function fixture(spec){
 const registry=createRegistry(),cache=new WeakMap();let built=buildCachedScene(spec,registry);
 return {get built(){return built;},get grid(){return cache.get(built.geometry.get('a')?.key)?.stream;},index(){return createCachedHitIndex(built,cache);},update(next){const candidate=buildCachedScene(next,registry,built);carryStreamGrids(built,candidate,cache);built=candidate;}};
}

test('area FIFO copies retained contours and reuses untouched polygon/line pairs',()=>{
 for(const orientation of ['vertical','horizontal'])for(const hitTesting of [false,true]){
  const n=3000,ring=new RingBuffer(n);
  ring.appendMany(Array.from({length:n},(_,i)=>row(i)));
  const extra={orientation,hitTesting},initial=config(ring.snapshot(),extra),r=recorder();let chart;
  assert.equal(countUint(()=>{chart=createChartEngine(initial,r);}),0);
  const old=r.scene,buffers=old.marks.map(m=>m.coordinates.slice());
  ring.appendMany([row(n),{x:n+1,y:null},row(n+2),row(n+3)]);
  const next=config(ring.snapshot(),extra);let incremental;
  assert.equal(countUint(()=>{incremental=countMaps(()=>chart.update(next));}),0);
  const full=countMaps(()=>buildScene(next));assert.ok(incremental<full/20,incremental+' vs '+full);
  assert.notEqual(r.scene.marks[0],old.marks[0]);assert.notEqual(r.scene.marks[1],old.marks[1]);
  assert.equal(r.scene.marks[2],old.marks[2]);assert.equal(r.scene.marks[3],old.marks[3]);
  for(let i=0;i<buffers.length;i++)assert.deepEqual(old.marks[i].coordinates,buffers[i]);
  equivalent(chart,next);assert.deepEqual(old,buildScene(initial));chart.destroy();
 }
});
test('area compact hits on ordinary immutable data omit polygons and preserve draw order',()=>{
 const rows=[{x:1,y:2},{x:1,y:2},{x:2,y:null},{x:3,y:-0,size:-0},{x:4,y:null},{x:5,y:5},{x:6,y:-2}];
 const data=columns(rows);
 for(const orientation of ['vertical','horizontal']){
  const cfg=config(data,{orientation}),r=recorder();let chart;
  assert.equal(countUint(()=>{chart=createChartEngine(cfg,r);}),0);
  const scene=equivalent(chart,cfg);assert.deepEqual(scene,buildScene(config(rows,{orientation})));
  assert.deepEqual(scene.hitTargets.map(t=>t.source.pointIndex),[0,1,3,5,6]);
  const g=scene.hitTargets[0].geometry;assert.equal(chart.hitTest(g.x,g.y,0).source.pointIndex,1);
  const p=scene.marks[0].coordinates;assert.equal(chart.hitTest(p[0],p[1],0),undefined);
  assert.ok(Object.is(scene.hitTargets[2].source.point.size,-0));
  const runs=[{start:0,end:2},{start:3,end:4},{start:5,end:7}];
  const range=lineHits(data,'a',runs,scene.marks,1,true);
  assert.deepEqual(Array.from({length:range.length},(_,i)=>range.at(i)),scene.hitTargets);
  assert.throws(()=>lineHits(data,'a',runs,scene.marks.slice(1),1,true),/Invalid native area polygon/);
  assert.throws(()=>lineHits(data,'a',runs,scene.marks.slice(0,-1),1,true),/Invalid native line run/);
  assert.throws(()=>lineHits(data,'a',runs,[...scene.marks,scene.marks[0]],1,true),/Invalid native line run count/);
  chart.destroy();
 }
});
test('area singleton transitions, gap-only eviction, empty windows and signed baselines stay exact',()=>{
 for(const orientation of ['vertical','horizontal'])for(const baseline of [-3,-0,5]){
  const ring=new RingBuffer(5);
  ring.appendMany([{x:1,y:null},{x:2,y:-0,size:-0},{x:3,y:4},{x:4,y:null},{x:5,y:null}]);
  const extra={orientation},spec=()=>config(ring.snapshot(),extra,{baseline}),r=recorder(),chart=createChartEngine(spec(),r),old=r.scene;
  ring.append({x:6,y:null});chart.update(spec());
  assert.equal(r.scene.marks[0],old.marks[0]);assert.equal(r.scene.marks[1],old.marks[1]);
  assert.equal(old.hitTargets[0].source.pointIndex,1);assert.equal(r.scene.hitTargets[0].source.pointIndex,0);
  for(const p of [{x:7,y:null},{x:8,y:8},{x:9,y:8},{x:10,y:null},{x:11,y:null},{x:12,y:null},{x:13,y:null},{x:14,y:null},{x:15,y:1},{x:16,y:2}]){
   const old=r.scene,previous=chart.getScene();ring.append(p);chart.update(spec());equivalent(chart,spec());assert.deepEqual(old,previous);
  }
  chart.destroy();
 }
});
test('area streaming grid carries lazy seeds and updates both singleton boundaries',()=>{
 const n=1024,ring=new RingBuffer(n);
 ring.appendMany(Array.from({length:n},(_,i)=>i===2||i===n-2?{x:i,y:null}:{x:i,y:(i*17%101)/5-10}));
 const f=fixture(config(ring.snapshot())),first=f.index(),old=f.grid,previous=f.built.scene;
 assert.equal(old.kind,'line');ring.append({x:n,y:5,size:999});f.update(config(ring.snapshot()));assert.equal(f.grid,old);
 const index=f.index(),next=f.grid;
 assert.equal(next.base,1);assert.equal(f.built.scene.hitTargets[0].geometry.kind,'circle');assert.equal(f.built.scene.hitTargets.at(-2).geometry.kind,'point');
 assert.ok(next.bins.some((bin,i)=>bin&&bin===old.bins[i]));compare(first,previous);compare(index,f.built.scene);
 for(let j=0;j<3;j++){ring.append(row(n+1+j));f.update(config(ring.snapshot()));assert.equal(f.grid,next);}
 compare(f.index(),f.built.scene);assert.ok(f.grid.base>next.base);
 f.update(config(ring.snapshot(),{}, {baseline:0}));assert.equal(f.grid,undefined);compare(f.index(),f.built.scene);
});
test('area rejects descending X across retained/new and block boundaries without altering the committed frame',()=>{
 for(const orientation of ['vertical','horizontal']){
  const ring=new RingBuffer(3000);ring.appendMany(Array.from({length:2999},(_,i)=>({x:i,y:i%10})));
  const extra={orientation},r=recorder(),chart=createChartEngine(config(ring.snapshot(),extra),r),saved=chart.getScene(),q=[300,200,100],hit=chart.hitTest(...q);
  ring.append({x:0,y:2});const invalid=config(ring.snapshot(),extra);
  assert.throws(()=>buildScene(invalid),/nondecreasing/);assert.throws(()=>chart.update(invalid),/nondecreasing/);
  assert.deepEqual(chart.getScene(),saved);assert.deepEqual(chart.hitTest(...q),hit);
  ring.clear();ring.appendMany([{x:50,y:3},{x:60,y:null},{x:10,y:2},{x:10,y:4}]);
  chart.update(config(ring.snapshot(),extra));equivalent(chart,config(ring.snapshot(),extra));chart.destroy();
 }
 const ring=new RingBuffer(2048);ring.appendMany(Array.from({length:1024},(_,i)=>({x:1000+i,y:1})));
 const chart=createChartEngine(config(ring.snapshot()),recorder());ring.appendMany([{x:10,y:2},{x:11,y:3}]);
 assert.throws(()=>chart.update(config(ring.snapshot())),/nondecreasing/);chart.destroy();
});
test('area baseline and horizontal log/time projection preserve exact geometry and transaction semantics',()=>{
 const ring=new RingBuffer(20);ring.appendMany([{x:20,y:10},{x:40,y:20},{x:40,y:100},{x:70,y:null},{x:30,y:10}]);
 const extra={orientation:'horizontal',xAxis:{scale:'time',domain:[0,100],viewport:[15,80]},yAxis:{domain:[0,100]},yAxes:[{id:'secondary',scale:'log',domain:[1,1000]}]},series={yAxis:'secondary',baseline:1};
 const r=recorder(),spec=()=>config(ring.snapshot(),extra,series),chart=createChartEngine(spec(),r);
 const saved=chart.getScene(),q=[300,200,100],hit=chart.hitTest(...q);
 ring.append({x:40,y:50});r.fail=true;assert.throws(()=>chart.update(spec()),/device/);assert.deepEqual(chart.getScene(),saved);assert.deepEqual(chart.hitTest(...q),hit);
 r.fail=false;ring.append({x:50,y:80});chart.update(spec());equivalent(chart,spec());
 const unsubscribe=chart.on('update',()=>{throw Error('observer');});ring.append({x:80,y:8});
 assert.throws(()=>chart.update(spec()),/committed/);equivalent(chart,spec());unsubscribe();
 ring.append({x:90,y:9});chart.update(spec());equivalent(chart,spec());
 chart.update(config(ring.snapshot(),extra,{...series,baseline:2}));equivalent(chart,config(ring.snapshot(),extra,{...series,baseline:2}));chart.destroy();
});
test('area incremental projection failures and unsupported optimization modes fall back safely',()=>{
 const extreme=new RingBuffer(5);extreme.appendMany([{x:0,y:1},{x:1e-300,y:2},{x:1e-300,y:null}]);
 const extra={xAxis:{domain:[0,Number.MAX_VALUE],viewport:[0,1e-300]},yAxis:{domain:[-10,15]}};
 const chart=createChartEngine(config(extreme.snapshot(),extra),recorder()),saved=chart.getScene();
 extreme.append({x:Number.MAX_VALUE,y:3});const bad=config(extreme.snapshot(),extra);
 assert.throws(()=>buildScene(bad),/Unrepresentable viewport projection/);assert.throws(()=>chart.update(bad),/Unrepresentable viewport projection/);assert.deepEqual(chart.getScene(),saved);chart.destroy();
 const n=2048,ring=new RingBuffer(n);ring.appendMany(Array.from({length:n},(_,i)=>({x:i,y:i%2?null:i%10})));
 const r=recorder(),c=createChartEngine(config(ring.snapshot()),r);
 ring.appendMany([{x:n,y:2},{x:n+1,y:null}]);let next=config(ring.snapshot());
 assert.ok(countMaps(()=>c.update(next))<countMaps(()=>buildScene(next))/10);equivalent(c,next);
 const f=fixture(next);f.index();const old=f.grid;ring.appendMany([{x:n+2,y:4},{x:n+3,y:null}]);f.update(config(ring.snapshot()));assert.equal(f.grid,old);compare(f.index(),f.built.scene);
 for(const options of [{sampling:{algorithm:'min-max',maxPointsPerSegment:8}},{viewportCulling:true},{sampling:{algorithm:'lttb',maxPointsPerSegment:8},viewportCulling:true}]){
  next=config(ring.snapshot(),{xAxis:{domain:[0,10000],viewport:[200,1500]}},options);
  c.update(next);equivalent(c,next);assert.equal(buildCachedScene(next,createRegistry()).geometry.get('a').streamSource,undefined);
 }
 c.destroy();
 const registry=new SeriesRegistry().register('area',{build(){return [];}});
 assert.equal(buildCachedScene(config(ring.snapshot()),registry).geometry.has('a'),false);
});
test('seeded area FIFO sequences preserve polygon and hit parity across changing keys, wraps, clears and old sources',()=>{
 let seed=0xa3eab2;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
 for(const n of [1,2,7,32,180]){
  const ring=new RingBuffer(n),foreign=new RingBuffer(n);foreign.append(row(42));let saved=ring.snapshot(),cursor=0;
  const r=recorder(),chart=createChartEngine(config(saved),r);
  for(let i=0;i<100;i++){
   if(random()<.04){ring.clear();cursor=0;}else ring.appendMany(Array.from({length:Math.floor(random()*Math.min(n*2,15))},()=>({x:cursor++,y:random()<.25?null:Math.floor(random()*20)-10,size:random()})));
   const data=random()<.05?foreign.snapshot():random()<.08?saved:ring.snapshot();
   const cfg=config(data,{orientation:i%20<10?'vertical':'horizontal',hitTesting:i%13!==0,width:i%31===0?900:800},{baseline:i%19===0?3:-3});
   chart.update(cfg);equivalent(chart,cfg);if(random()<.1)saved=ring.snapshot();
  }
  chart.destroy();
 }
});
