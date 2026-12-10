import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {ColumnarData,RingBuffer,createRegistry,createChartEngine,buildScene,createHitIndex} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {buildPackedGrid,createCachedHitIndex,carryStreamGrids} from '../dist/hit.js';
import {snapshotPosition,positionOverlap,snapshotOverlap} from '../dist/ring-buffer.js';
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
test('detached positions prove exact chronological overlap without holding snapshots or the ring',()=>{
 const ring=ringOf(10),old=ring.snapshot(),position=snapshotPosition(old);
 assert.deepEqual(Object.keys(position).sort(),['end','epoch','length']);assert.ok(Object.isFrozen(position));
 ring.appendMany([row(10),row(11),row(12)]);const next=ring.snapshot();
 assert.deepEqual(positionOverlap(position,next),{offset:3,count:7});assert.deepEqual(positionOverlap(position,next),snapshotOverlap(old,next));
 assert.equal(positionOverlap(snapshotPosition(next),old),undefined);
 assert.equal(positionOverlap(position,ringOf(10).snapshot()),undefined);
 ring.clear();ring.appendMany(Array.from({length:10},(_,i)=>row(i)));assert.equal(positionOverlap(position,ring.snapshot()),undefined);
 assert.equal(snapshotPosition(new ColumnarData({x:Float64Array.of(1),y:Float64Array.of(2)})),undefined);
});
test('large invariant grids carry only detached numerical seed metadata across unqueried commits',()=>{
 for(const kind of ['bar','scatter','bubble']){
  const ring=ringOf(n,i=>({...row(i),size:30})),spec=()=>cfg(ring.snapshot(),kind);
  const f=fixture(spec()),before=f.index(),old=f.cached.stream,previous=f.built.scene;
  const oldSnapshot=old.source,oldLength=old.targets.length,oldBins=old.bins,oldSpill=old.spill;
  let seed;
  for(let i=0;i<4;i++){
   ring.appendMany(Array.from({length:13},(_,j)=>({...row(n+i*13+j),size:30})));f.update(spec());
   const cached=f.cached;
   assert.equal(cached.index,undefined);assert.equal(cached.stream,undefined);
   const s=cached.seed;
   assert.deepEqual(Object.keys(s).sort(),['base','bins','directory','duplicates','hasMultiCell','kind','length','memberships','n','position','resolutionReference','spill']);
   assert.equal(s.memberships,s.spill.length+s.bins.reduce((sum,b)=>sum+(b?.length??0),0));
   assert.equal(s.hasMultiCell,old.hasMultiCell);
   assert.ok(Number.isInteger(s.resolutionReference)&&s.resolutionReference>=s.n);
   assert.equal(s.position,snapshotPosition(oldSnapshot));assert.equal(s.length,oldLength);
   assert.equal(s.bins,oldBins);assert.equal(s.spill,oldSpill);
   if(seed)assert.equal(cached,seed);else seed=cached;
  }
  // Old geometry must not be used by the detached transition, even if an
  // outside caller still deliberately holds the old index.
  const original=old.targets.geometryAt;old.targets.geometryAt=()=>{throw Error('Historical geometry read');};
  let index;
  try{index=f.index();}finally{old.targets.geometryAt=original;}
  const grid=f.cached.stream;
  // Exactly 52 original rows were evicted, and none of those rows
  // is a gap. Derive the new source records from insertion ordinals.
  assert.equal(grid.base,52);assert.equal(grid.source,f.built.geometry.get('a').streamSource);
  const records=Array.from({length:n},(_,i)=>({...row(52+i),size:30}))
   .flatMap((point,pointIndex)=>point.y===null?[]:[{kind:'cartesian',seriesId:'a',pointIndex,point}]);
  assert.equal(grid.targets.length,records.length);
  for(const i of [0,1,44,45,1023,Math.floor(records.length/2),records.length-1]){
   assert.equal(grid.targets.rowAt(i),records[i].pointIndex);
   assert.deepEqual(grid.targets.at(i).source,records[i]);
  }
  assert.equal(old.targets.length,oldLength);
  assert.deepEqual(old.targets.at(0).source,{kind:'cartesian',seriesId:'a',pointIndex:0,point:{...row(0),size:30}});
  assert.ok(grid.bins.some((bin,i)=>bin&&bin===oldBins[i]));inspect(grid,f.built.scene.plot);compare(index,f.built.scene);compare(before,previous);
 }
});
test('detached grouped rectangles handle wide spill, clipped geometry, zero heights and duplicate-run ties',()=>{
 const ring=ringOf(n,i=>({x:i/1000,y:i%97===96?null:i%2?0:80,size:i})),b=new ColumnarData({x:Float64Array.of(50),y:Float64Array.of(40)});
 const spec=()=>({...cfg(ring.snapshot(),'bar',{barLayout:'grouped',xAxis:{domain:[0,100],viewport:[10,90]}},{style:{barWidth:600}}),series:[{id:'a',kind:'bar',data:ring.snapshot(),style:{barWidth:600}},{id:'b',kind:'bar',data:b,style:{barWidth:2}}]});
 // A viewport bypasses X padding, allowing intentionally huge rectangles.
 const f=fixture(spec()),first=f.index(),prior=f.built.scene,old=f.cached.stream;
 assert.ok(old.spill.length>0);
 ring.appendMany(Array.from({length:10},(_,i)=>({x:(n+i)/1000,y:i%2?0:80,size:n+i})));f.update(spec());
 assert.ok(f.cached.seed);const idx=f.index();inspect(f.cached.stream,f.built.scene.plot);compare(idx,f.built.scene);compare(first,prior);
 const dense=ringOf(n,()=>({x:50,y:50,size:30})),d=fixture(cfg(dense.snapshot(),'bubble'));
 const before=d.index(),g=d.built.hits.geometryAt(0),q=[g.x+g.radius+1,g.y,2];
 dense.append({x:50,y:50,size:30});d.update(cfg(dense.snapshot(),'bubble'));assert.ok(d.cached.seed);
 const index=d.index();assert.deepEqual(d.cached.stream.duplicates.ranges,[1,n+1]);
 assert.equal(index.hitTest(...q).source.pointIndex,n-1);assert.equal(index.hitTest(...q).distance,1);assert.equal(before.hitTest(...q).source.pointIndex,n-1);
});
test('detached seeds expire correctly with fragmented rows, gap-only updates and source growth',()=>{
 const make=i=>({x:(i%999)/10,y:i%2?null:5,size:30});
 const r=ringOf(n*2,make),spec=()=>cfg(r.snapshot(),'scatter'),f=fixture(spec());f.index();
 r.appendMany(Array.from({length:20},(_,i)=>make(n*2+i)));f.update(spec());assert.ok(f.cached.seed);
 const idx=f.index();assert.equal(f.cached.stream.base,10);inspect(f.cached.stream,f.built.scene.plot);compare(idx,f.built.scene);
 const growth=new RingBuffer(n+1000);growth.appendMany(Array.from({length:n},(_,i)=>({...row(i),size:30})));
 const g=fixture(cfg(growth.snapshot(),'bubble'));g.index();const prior=g.cached.stream;
 growth.append({x:50,y:null,size:30});g.update(cfg(growth.snapshot(),'bubble'));assert.ok(g.cached.seed);
 g.index();assert.equal(g.cached.stream.base,0);
 assert.equal(g.cached.stream.bins,prior.bins);assert.equal(g.cached.stream.spill,prior.spill);
 assert.equal(g.cached.stream.directory,prior.directory);assert.equal(g.cached.stream.duplicates,prior.duplicates);
 assert.notEqual(g.cached.stream.targets,prior.targets);inspect(g.cached.stream,g.built.scene.plot);
 growth.append({x:50,y:50,size:30});g.update(cfg(growth.snapshot(),'bubble'));g.index();inspect(g.cached.stream,g.built.scene.plot);compare(g.index(),g.built.scene);
});
test('small grids preserve live seeds; detached seeds invalidate on incompatible changes',()=>{
 for(const [kind,count] of [['line',1024],['bar',1024]]){
  const ring=ringOf(count),f=fixture(cfg(ring.snapshot(),kind));f.index();const old=f.cached;
  ring.append(row(count));f.update(cfg(ring.snapshot(),kind));assert.equal(f.cached,old);compare(f.index(),f.built.scene);
 }
 const ring=ringOf(n,i=>({...row(i),size:30})),f=fixture(cfg(ring.snapshot(),'bubble'));const initial=ring.snapshot();f.index();
 ring.append({...row(n),size:30});f.update(cfg(ring.snapshot(),'bubble'));assert.ok(f.cached.seed);
 f.update(cfg(initial,'bubble'));assert.equal(f.cached,undefined);f.index();
 ring.append({...row(n+1),size:30});f.update(cfg(ring.snapshot(),'bubble',{width:900}));assert.equal(f.cached,undefined);f.index();
 const foreign=ringOf(n,i=>({...row(i),size:30}));f.update(cfg(foreign.snapshot(),'bubble',{width:900}));assert.equal(f.cached,undefined);f.index();
 foreign.appendMany(Array.from({length:n},(_,i)=>({...row(n+i),size:30})));f.update(cfg(foreign.snapshot(),'bubble',{width:900}));assert.equal(f.cached,undefined);f.index();compare(f.index(),f.built.scene);
});
test('detached ordinal overflow and excessive churn rebuild instead of truncating IDs',()=>{
 const ring=ringOf(n),f=fixture(cfg(ring.snapshot(),'bar'));f.index();
 const cached=f.cached;f.cache.set(f.key,{...cached,stream:{...cached.stream,base:0xffffffff-5}});
 ring.append(row(n));f.update(cfg(ring.snapshot(),'bar'));assert.ok(f.cached.seed);f.index();assert.equal(f.cached.stream.base,0);inspect(f.cached.stream,f.built.scene.plot);
 ring.appendMany(Array.from({length:Math.floor(n*.6)},(_,i)=>row(n+1+i)));
 f.update(cfg(ring.snapshot(),'bar'));assert.ok(f.cached.seed);f.index();assert.equal(f.cached.stream.base,0);inspect(f.cached.stream,f.built.scene.plot);
});
test('seed carrying is transactional when renderer and destroy observers fail',()=>{
 const ring=ringOf(n),data=()=>cfg(ring.snapshot(),'bar');
 let recorded,fail=false,cleanup=false;
 const chart=createChartEngine(data(),{render(scene){if(fail)throw Error('render failed');recorded=scene;},destroy(){cleanup=true;recorded=undefined;throw Error('cleanup failed');}});
 const q=[300,200,100],hit=chart.hitTest(...q),old=recorded;
 ring.append(row(n));fail=true;assert.throws(()=>chart.update(data()),/render failed/);assert.equal(recorded,old);assert.deepEqual(chart.hitTest(...q),hit);
 fail=false;chart.update(data());compare(chart,buildScene(data()));
 chart.on('destroy',()=>{throw Error('observer failed');});
 assert.throws(()=>chart.destroy(),/cleanup and listeners failed/);assert.ok(cleanup);assert.throws(()=>chart.hitTest(...q),/destroyed/);assert.doesNotThrow(()=>chart.destroy());
});
test('destroyed retained chart relinquishes its grid cache, including on cleanup failure',()=>{
 const script=`
 import assert from 'node:assert/strict';
 import {ColumnarData,createChartEngine} from './dist/index.js';
 let ref;const set=WeakMap.prototype.set;
 WeakMap.prototype.set=function(k,v){if(Array.isArray(k)&&v?.index&&v?.plot)ref=new WeakRef(this);return set.call(this,k,v);};
 const source=new ColumnarData({x:Float64Array.from({length:512},(_,i)=>i),y:Float64Array.from({length:512},()=>1)});
 const chart=createChartEngine({width:800,height:450,hitTesting:true,series:[{id:'a',kind:'bar',data:source}]},{render(){},destroy(){throw Error('cleanup');}});
 chart.hitTest(300,200,100);WeakMap.prototype.set=set;assert.ok(ref?.deref());
 assert.throws(()=>chart.destroy(),/cleanup/);
 for(let i=0;i<8;i++){await new Promise(r=>setImmediate(r));globalThis.gc();}
 await new Promise(r=>setImmediate(r));assert.equal(ref.deref(),undefined);
 assert.throws(()=>chart.getFrame(),/destroyed/);assert.equal(source.length,512);
 `;
 const run=spawnSync(process.execPath,['--expose-gc','--input-type=module','-e',script],{cwd:new URL('..',import.meta.url),encoding:'utf8',timeout:30000});
 assert.equal(run.status,0,run.stderr||run.error?.message);
});

test('detachment starts at exactly 65536 visible targets and preserves the old and new winning FIFO records',()=>{
 // This is the internal retention threshold, not a public data limit.
 // Equal coordinates with distinct size tags make a stale record or
 // wrong paint ordinal observable even though geometry is unchanged.
 for(const count of [65535,65536]){
  const ring=ringOf(count,i=>({x:8,y:8,size:i}));
  const spec=()=>cfg(ring.snapshot(),'scatter',{width:192,height:192,
   insets:{left:32,right:32,top:32,bottom:32},
   xAxis:{domain:[0,16],viewport:[0,16]},yAxis:{domain:[0,16],viewport:[0,16]}},{style:{radius:2}});
  const f=fixture(spec()),before=f.index(),old=f.cached,stream=old.stream;
  const wanted=size=>({source:{kind:'cartesian',seriesId:'a',pointIndex:count-1,point:{x:8,y:8,size}},
   geometry:{kind:'circle',x:96,y:96,radius:2},distance:1});
  assert.equal(stream.targets.length,count);
  assert.deepEqual(before.hitTest(99,96,1),wanted(count-1));
  assert.equal(before.hitTest(99,96,0),undefined);
  ring.append({x:8,y:8,size:count});f.update(spec());
  if(count===65535){
   assert.equal(f.cached,old);assert.equal(f.cached.stream,stream);
  }else{
   const seed=f.cached.seed;
   assert.ok(seed);assert.equal(f.cached.index,undefined);assert.equal(f.cached.stream,undefined);
   assert.equal(seed.position,snapshotPosition(stream.source));assert.equal(seed.length,count);
   assert.equal(seed.bins,stream.bins);assert.equal(seed.spill,stream.spill);
   assert.equal(seed.duplicates,stream.duplicates);
  }
  const index=f.index(),grid=f.cached.stream;
  assert.equal(grid.base,1);assert.equal(grid.targets.length,count);
  assert.deepEqual(grid.duplicates.ranges,[1,count+1]);
  assert.deepEqual(index.hitTest(99,96,1),wanted(count));
  assert.equal(index.hitTest(99,96,0),undefined);
  assert.deepEqual(before.hitTest(99,96,1),wanted(count-1));
  assert.deepEqual(grid.targets.at(0).source,{kind:'cartesian',seriesId:'a',pointIndex:0,point:{x:8,y:8,size:1}});
 }
});
