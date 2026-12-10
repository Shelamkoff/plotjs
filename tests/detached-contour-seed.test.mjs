import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,createRegistry,createChartEngine,buildScene,createHitIndex} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {buildPackedGrid,createCachedHitIndex,carryStreamGrids} from '../dist/hit.js';
import {snapshotPosition} from '../dist/ring-buffer.js';
import {columnarSummary} from '../dist/data.js';
import {duplicateSkip} from '../dist/hit-runs.js';
const n=70000;
const row=i=>({x:(i*17%997)/10,y:i%97===96?null:(i*37%991)/10-40,size:i%31});
function ringOf(count,make=row){const r=new RingBuffer(count);r.appendMany(Array.from({length:count},(_,i)=>make(i)));return r;}
function cfg(data,kind='bar',extra={},series={}){
 return {width:800,height:450,xAxis:{domain:[0,100]},yAxis:{domain:[-50,100]},hitTesting:true,series:[{id:'a',kind,data,...(kind==='bubble'?{sizeDomainMax:30}:{}),...series}],...extra};
}
function fixture(spec){
 const registry=createRegistry(),cache=new WeakMap();let built=buildCachedScene(spec,registry);
 return {get built(){return built;},get key(){return built.geometry.get('a')?.key;},get cached(){return cache.get(this.key);},cache,index(){return createCachedHitIndex(built,cache);},update(next){const candidate=buildCachedScene(next,registry,built);carryStreamGrids(built,candidate,cache);built=candidate;}};
}
function inspect(grid,plot){
 const packed=buildPackedGrid(grid.targets,plot,grid.n),cells=grid.n**2;
 assert.ok(packed);
 for(let i=0;i<=cells;i++){
  const bucket=i===cells?grid.spill:grid.bins[i];
  assert.deepEqual(bucket??new Uint32Array(),Uint32Array.from(packed.ids.subarray(packed.offsets[i],packed.offsets[i+1]),v=>v+grid.base),'bucket '+i);
 }
}
function compare(index,scene){
 const p=scene.plot,fresh=createHitIndex(scene);
 for(const q of [[p.x,p.y,0],[p.x+p.width*.42,p.y+p.height*.64,6],[p.x+p.width/2,p.y+p.height/2,Number.MAX_VALUE],[p.x-1,p.y,100]])assert.deepEqual(index.hitTest(...q),fresh.hitTest(...q));
}

const kinds=[['line',{}],['step-line',{step:'before'}],['step-line',{step:'after'}],['step-line',{step:'middle'}],['area',{}]];
test('large contours carry scalar run metadata and reconstruct both singleton transitions without reading old geometry',()=>{
 for(const [kind,extra] of kinds)for(const orientation of ['vertical','horizontal']){
  // First retained row loses its predecessor; last retained singleton gains
  // a successor. Both boundaries can change type during the same transition.
  const make=i=>({x:64,y:i===2||i===n-2?null:64,size:i});
  const ring=ringOf(n,make);
  const spec=()=>cfg(ring.snapshot(),kind,{orientation,width:192,height:192,
   insets:{left:32,right:32,top:32,bottom:32},
   xAxis:{domain:[0,128],viewport:[0,128]},yAxis:{domain:[0,128],viewport:[0,128]}},
   {...extra,style:{radius:1000}});
  const f=fixture(spec()),before=f.index(),old=f.cached.stream,previous=f.built.scene;
  const oldSource=old.source,oldLength=old.targets.length,oldBins=old.bins,oldSpill=old.spill;
  ring.append(make(n));f.update(spec());
  const s=f.cached.seed;
  assert.ok(s);assert.equal(s.kind,'line');assert.equal(s.position,snapshotPosition(oldSource));
  assert.equal(s.runs,columnarSummary(oldSource).runs);assert.equal(s.singletonRadius,1000);
  assert.deepEqual(s.runs,[{start:0,end:2,ascending:true},{start:3,end:n-2,ascending:true},{start:n-1,end:n,ascending:true}]);
  assert.equal(s.length,oldLength);assert.equal(s.bins,oldBins);assert.equal(s.spill,oldSpill);
  assert.equal(f.cached.stream,undefined);assert.equal(f.cached.index,undefined);
  assert.deepEqual(Object.keys(s).sort(),['base','bins','directory','duplicates','hasMultiCell','kind','length','memberships','n','position','resolutionReference','runs','singletonRadius','spill']);
  assert.equal(s.memberships,s.spill.length+s.bins.reduce((sum,b)=>sum+(b?.length??0),0));
  assert.equal(s.hasMultiCell,old.hasMultiCell);
  assert.ok(Number.isInteger(s.resolutionReference)&&s.resolutionReference>=s.n);
  const original=old.targets.geometryAt;old.targets.geometryAt=()=>{throw Error('Historical geometry read');};
  let index;try{index=f.index();}finally{old.targets.geometryAt=original;}
  const grid=f.cached.stream;assert.equal(grid.base,1);
  // Both logical axes map 64 to 96, irrespective of orientation.
  // The old final singleton becomes a point; the first retained
  // vertex becomes the only disk. All original point centers coincide.
  const point={kind:'point',x:96,y:96},circle={kind:'circle',x:96,y:96,radius:1000};
  const wanted=(pointIndex,absolute,geometry)=>({source:{kind:'cartesian',seriesId:'a',pointIndex,point:make(absolute)},geometry});
  assert.equal(oldLength,n-2);assert.equal(grid.targets.length,n-2);
  assert.deepEqual(grid.targets.at(0),wanted(0,1,circle));
  assert.deepEqual(grid.targets.at(grid.targets.length-2),wanted(n-2,n-1,point));
  assert.deepEqual(grid.targets.at(grid.targets.length-1),wanted(n-1,n,point));
  assert.deepEqual(old.targets.at(oldLength-1),wanted(n-1,n-1,circle));
  assert.deepEqual(old.spill,Uint32Array.of(n-3));
  assert.deepEqual(grid.spill,Uint32Array.of(1));
  assert.equal(grid.memberships,n-2);
  const occupied=grid.bins.filter(Boolean);
  assert.equal(occupied.length,1);
  assert.deepEqual(occupied[0],Uint32Array.from({length:n-3},(_,i)=>i+2));
  assert.deepEqual(index.hitTest(97,96,0),{...wanted(0,1,circle),distance:0});
  assert.deepEqual(index.hitTest(96,96,0),{...wanted(n-1,n,point),distance:0});
  assert.deepEqual(before.hitTest(97,96,0),{...wanted(n-1,n-1,circle),distance:0});
  assert.deepEqual(before.hitTest(96,96,0),{...wanted(n-1,n-1,circle),distance:0});
  inspect(grid,f.built.scene.plot);compare(index,f.built.scene);compare(before,previous);
 }
});
test('detached contour transitions preserve exact duplicate runs when coverage does not change',()=>{
 for(const [kind,extra] of kinds){
  const ring=ringOf(n,i=>({x:50,y:i===2||i===n-2?null:50,size:i}));
  const spec=()=>cfg(ring.snapshot(),kind,{}, {...extra,style:{radius:1e-10}});
  const f=fixture(spec());f.index();const old=f.cached.stream;
  ring.append({x:50,y:50,size:n});f.update(spec());assert.ok(f.cached.seed);const idx=f.index(),grid=f.cached.stream;
  assert.equal(duplicateSkip(grid.duplicates.ranges,grid.base),0);
  assert.equal(grid.targets.geometryAt(0).kind,'circle');
  const g=grid.targets.geometryAt(grid.targets.length-1);
  assert.equal(g.kind,'point');assert.equal(idx.hitTest(g.x,g.y,0).source.pointIndex,n-1);
  inspect(grid,f.built.scene.plot);
  // A long equal run must not include the changed first singleton.
  for(let i=0;i<grid.duplicates.ranges.length;i+=2){
   const start=grid.duplicates.ranges[i]-grid.base,end=grid.duplicates.ranges[i+1]-grid.base;
   assert.ok(start>=0&&end<=grid.targets.length);
   for(let j=start+1;j<end;j++)assert.deepEqual(grid.targets.geometryAt(j),grid.targets.geometryAt(start));
  }
  assert.ok(old.duplicates.ranges.length);
 }
});
test('large continuous contours keep duplicate-run identity across skipped frames and source growth',()=>{
 const count=n,ring=new RingBuffer(n+1000);
 ring.appendMany(Array.from({length:count},()=>({x:50,y:50,size:1})));
 const spec=()=>cfg(ring.snapshot(),'step-line',{}, {step:'middle'}),f=fixture(spec());const oldIndex=f.index(),old=f.cached.stream;
 assert.deepEqual(old.duplicates.ranges,[0,count]);
 let seed;
 for(let i=0;i<5;i++){
  ring.appendMany(Array.from({length:100},()=>({x:50,y:50,size:2})));f.update(spec());
  assert.equal(f.cached.seed.singletonRadius,0);if(seed)assert.equal(f.cached,seed);else seed=f.cached;
 }
 let index=f.index(),grid=f.cached.stream;
 assert.equal(grid.base,0);assert.deepEqual(grid.duplicates.ranges,[0,count+500]);inspect(grid,f.built.scene.plot);
 const g=grid.targets.geometryAt(0);assert.equal(index.hitTest(g.x,g.y+1,2).source.pointIndex,count+499);
 assert.equal(oldIndex.hitTest(g.x,g.y+1,2).source.pointIndex,count-1);
 // Force FIFO expiration after a growth-only phase.
 ring.appendMany(Array.from({length:800},()=>({x:50,y:50,size:3})));f.update(spec());assert.ok(f.cached.seed);
 index=f.index();grid=f.cached.stream;assert.equal(grid.base,300);assert.deepEqual(grid.duplicates.ranges,[300,count+1300]);inspect(grid,f.built.scene.plot);
 assert.equal(index.hitTest(g.x,g.y+1,2).source.pointIndex,n+999);
});
test('detached contour membership handles a formerly off-viewport vertex becoming a visible singleton',()=>{
 const ring=ringOf(n,i=>({x:i===1?20:50,y:i===2?null:50}));
 const spec=()=>cfg(ring.snapshot(),'line',{xAxis:{domain:[0,100],viewport:[25,75]}},{style:{radius:100}});
 const f=fixture(spec()),old=f.index(),prior=f.built.scene;
 ring.append({x:50,y:50});f.update(spec());assert.ok(f.cached.seed);const index=f.index(),grid=f.cached.stream;
 assert.equal(grid.targets.geometryAt(0).kind,'circle');
 inspect(grid,f.built.scene.plot);compare(index,f.built.scene);compare(old,prior);
});
test('fragmented contours detach by ordinal shape and large seeds invalidate on projection/epoch/churn changes',()=>{
 const count=n*2,r=ringOf(count,i=>({x:50,y:i%2?null:50})),f=fixture(cfg(r.snapshot(),'line'));f.index();
 assert.equal(columnarSummary(r.snapshot()).runs,undefined);assert.equal(f.cached.stream.targets.length,n);
 const old=f.cached;r.appendMany([{x:50,y:50},{x:50,y:null}]);f.update(cfg(r.snapshot(),'line'));
 assert.ok(f.cached.seed);assert.equal(f.cached.seed.shapes,old.stream.contourShapes);
 assert.equal(f.cached.seed.shapes.byteLength,Math.ceil(n/32)*4);
 const index=f.index();inspect(f.cached.stream,f.built.scene.plot);compare(index,f.built.scene);
 const ring=ringOf(n,()=>({x:50,y:50})),g=fixture(cfg(ring.snapshot(),'line'));g.index();const initial=ring.snapshot();
 ring.append({x:50,y:50});g.update(cfg(ring.snapshot(),'line'));assert.ok(g.cached.seed);
 g.update(cfg(initial,'line'));assert.equal(g.cached,undefined);g.index();
 ring.append({x:50,y:50});g.update(cfg(ring.snapshot(),'line',{width:900}));assert.equal(g.cached,undefined);g.index();
 ring.appendMany(Array.from({length:Math.floor(n*.6)},()=>({x:50,y:50})));g.update(cfg(ring.snapshot(),'line',{width:900}));assert.ok(g.cached.seed);
 g.index();assert.equal(g.cached.stream.base,0);inspect(g.cached.stream,g.built.scene.plot);
 ring.clear();ring.appendMany(Array.from({length:n},()=>({x:50,y:50})));g.update(cfg(ring.snapshot(),'line',{width:900}));assert.equal(g.cached,undefined);
});
test('seeded large contour gaps, wraparound and skipped queries match complete packed membership and scalar queries',()=>{
 let seed=0x5ca149;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
 for(const [kind,extra] of [['line',{}],['step-line',{step:'middle'}],['area',{}]]){
  const ring=ringOf(n,i=>({x:50,y:i%101===0?null:(i%11)-5,size:i}));
  const spec=()=>cfg(ring.snapshot(),kind,{}, {...extra,style:{radius:30}}),f=fixture(spec());f.index();
  for(let t=0;t<10;t++){
   const batch=1+Math.floor(rand()*100);
   ring.appendMany(Array.from({length:batch},(_,j)=>({x:50,y:j===Math.floor(batch/2)&&rand()<.75?null:Math.floor(rand()*21)-10,size:rand()})));
   f.update(spec());assert.ok(f.cached.seed);
   if(t%3===2||t===9){const index=f.index(),grid=f.cached.stream;inspect(grid,f.built.scene.plot);compare(index,f.built.scene);}
  }
 }
});

test('bounded contour seed advances into a fragmented window, then detaches by ordinal shape',()=>{
 const ring=ringOf(n,i=>({x:50,y:i%101===0?null:50,size:i}));
 const spec=()=>cfg(ring.snapshot(),'line',{}, {style:{radius:100}}),f=fixture(spec());
 f.index();assert.ok(columnarSummary(ring.snapshot()).runs);
 // A full physical block of alternating gaps exceeds MAX_BLOCK_RUNS.
 ring.appendMany(Array.from({length:1024},(_,i)=>({x:50,y:i%2?null:50,size:n+i})));
 f.update(spec());assert.ok(f.cached.seed);assert.equal(columnarSummary(ring.snapshot()).runs,undefined);
 const index=f.index();inspect(f.cached.stream,f.built.scene.plot);compare(index,f.built.scene);
 const live=f.cached;assert.ok(live.stream.contourShapes);
 ring.append({x:50,y:50});f.update(spec());assert.ok(f.cached.seed);assert.equal(f.cached.seed.shapes,live.stream.contourShapes);
 inspect((f.index(),f.cached.stream),f.built.scene.plot);compare(f.index(),f.built.scene);
});
