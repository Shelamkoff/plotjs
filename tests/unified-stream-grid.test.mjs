import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RingBuffer,ColumnarData,createRegistry,createChartEngine,buildScene,createHitIndex} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {carryStreamGrids,createCachedHitIndex,buildPackedGrid,buildStreamBuckets} from '../dist/hit.js';

const row=i=>({x:(i*13%997)/10,y:i%97===96?null:(i*17%991)/10,size:i%31});
const config=(data,kind='line',extra={},series={})=>({width:800,height:450,xAxis:{domain:[0,100]},yAxis:{domain:[0,100]},hitTesting:true,series:[{id:'a',kind,data,...(kind==='bubble'?{sizeDomainMax:30}:{}),...series}],...extra});
function fixture(spec){
 const registry=createRegistry(),cache=new WeakMap();let built=buildCachedScene(spec,registry);
 return {get built(){return built;},get key(){return built.geometry.get('a')?.key;},get grid(){return cache.get(this.key)?.stream;},cache,index(){return createCachedHitIndex(built,cache);},update(next){const candidate=buildCachedScene(next,registry,built);carryStreamGrids(built,candidate,cache);built=candidate;}};
}
function queries(scene){
 const p=scene.plot;
 return [[p.x,p.y,0],[p.x+p.width/2,p.y+p.height/2,6],[p.x+p.width,p.y+p.height,Number.MAX_VALUE],[p.x-1,p.y,100],...scene.hitTargets.slice(0,8).map(t=>[t.geometry.x,t.geometry.y,0])];
}
function compare(index,scene,qs=queries(scene)){const fresh=createHitIndex(scene);for(const q of qs)assert.deepEqual(index.hitTest(...q),fresh.hitTest(...q));}
// Independent membership oracle, using the current resolution, not the
// resolution of a separately constructed public grid.
function inspect(grid,plot,rows,kind){
 const n=grid.n,cells=n*n,expected=Array.from({length:cells+1},()=>[]);
 if(rows){
  const indices=rows.flatMap((p,i)=>p.y===null||kind==='bubble'&&p.size===0?[]:[i]);
  assert.equal(grid.targets.length,indices.length);
  for(const [ordinal,pointIndex] of indices.entries()){
   assert.equal(grid.targets.rowAt(ordinal),pointIndex);
   const hit=grid.targets.at(ordinal);
   assert.deepEqual(hit.source,{kind:'cartesian',seriesId:'a',pointIndex,point:rows[pointIndex]});
   if(kind==='line'||kind==='step-line'||kind==='area'){
    const singleton=(pointIndex===0||rows[pointIndex-1].y===null)&&(pointIndex===rows.length-1||rows[pointIndex+1].y===null);
    assert.equal(hit.geometry.kind,singleton?'circle':'point');
   }else assert.equal(hit.geometry.kind,'circle');
  }
 }
 const cell=(v,start,span)=>Math.min(n-1,Math.max(0,Math.floor(((v-start)/span)*n)));
 for(let i=0;i<grid.targets.length;i++){
  const g=grid.targets.geometryAt(i),r=g.kind==='circle'?g.radius:0;
  assert.ok(g.kind==='circle'||g.kind==='point');
  const x0=g.x-r,y0=g.y-r,x1=g.x+r,y1=g.y+r;
  if(x1<plot.x||y1<plot.y||x0>plot.x+plot.width||y0>plot.y+plot.height)continue;
  const l=cell(Math.max(x0,plot.x),plot.x,plot.width),right=cell(Math.min(x1,plot.x+plot.width),plot.x,plot.width);
  const t=cell(Math.max(y0,plot.y),plot.y,plot.height),b=cell(Math.min(y1,plot.y+plot.height),plot.y,plot.height);
  if((right-l+1)*(b-t+1)>64){expected[cells].push(grid.base+i);continue;}
  for(let y=t;y<=b;y++)for(let x=l;x<=right;x++)expected[y*n+x].push(grid.base+i);
 }
 assert.equal(grid.bins.length,cells);
 assert.equal(grid.memberships,expected.reduce((sum,bucket)=>sum+bucket.length,0));
 for(let i=0;i<=cells;i++){
  const bucket=i===cells?grid.spill:grid.bins[i];
  if(bucket){assert.ok(bucket instanceof Uint32Array);assert.equal(bucket.byteOffset,0);assert.equal(bucket.byteLength,bucket.buffer.byteLength);}
  assert.deepEqual(bucket??new Uint32Array(),Uint32Array.from(expected[i]),'bucket '+i);
 }
}
test('all native streaming kinds use exact independent sorted numeric buckets',()=>{
 for(const kind of ['line','step-line','area','scatter','bubble']){
  const n=5000,ring=new RingBuffer(n),make=i=>kind==='area'?{...row(i),x:i/100}:row(i);
  const rows=Array.from({length:n},(_,i)=>make(i));
  ring.appendMany(rows);
  const spec=()=>config(ring.snapshot(),kind),f=fixture(spec()),before=f.index(),old=f.grid,previous=f.built.scene;
  inspect(old,previous.plot,rows,kind);const saved=old.bins.map(b=>b?.slice()),spill=old.spill.slice();
  const tail=Array.from({length:5},(_,i)=>make(n+i));
  ring.appendMany(tail);f.update(spec());assert.equal(f.grid,old);
  const index=f.index(),grid=f.grid;
  assert.notEqual(grid,old);assert.ok(grid.bins.some((b,i)=>b&&b===old.bins[i]));
  assert.deepEqual(old.bins,saved);assert.deepEqual(old.spill,spill);
  for(let i=0;i<grid.bins.length;i++)if(grid.bins[i]&&old.bins[i]&&grid.bins[i]!==old.bins[i])assert.notEqual(grid.bins[i].buffer,old.bins[i].buffer);
  inspect(grid,f.built.scene.plot,rows.slice(5).concat(tail),kind);
  inspect(old,previous.plot,rows,kind);
  compare(index,f.built.scene);compare(before,previous);
 }
});
test('two singleton transitions preserve exact sorted memberships, including spill and clipped disks',()=>{
 for(const kind of ['line','step-line','area'])for(const orientation of ['vertical','horizontal'])for(const radius of [3,30,1000]){
  const n=4096,ring=new RingBuffer(n),rows=Array.from({length:n},(_,i)=>({x:50,y:i===2||i===n-2?null:50,size:i}));
  ring.appendMany(rows);const options={orientation,xAxis:{domain:[0,100],viewport:[25,75]}},spec=()=>config(ring.snapshot(),kind,options,{style:{radius}}),f=fixture(spec()),before=f.index(),old=f.grid,previous=f.built.scene;
  inspect(old,previous.plot);
  ring.append({x:50,y:50,size:n});f.update(spec());const index=f.index(),grid=f.grid;
  assert.equal(grid.base,1);inspect(grid,f.built.scene.plot);
  assert.equal(f.built.scene.hitTargets[0].geometry.kind,'circle');assert.equal(f.built.scene.hitTargets.at(-2).geometry.kind,'point');
  const {x,y}=f.built.scene.hitTargets.at(-1).geometry;
  const latest={source:{kind:'cartesian',seriesId:'a',pointIndex:n-1,point:{x:50,y:50,size:n}},geometry:{kind:'point',x,y},distance:0};
  assert.deepEqual(index.hitTest(x,y,0),latest);
  assert.deepEqual(before.hitTest(x,y,0),{source:{kind:'cartesian',seriesId:'a',pointIndex:n-1,point:rows[n-1]},geometry:{kind:'circle',x,y,radius},distance:0});
  inspect(grid,f.built.scene.plot,rows.slice(1).concat({x:50,y:50,size:n}),kind);
  if(radius===1000)assert.equal(grid.spill.length,1);
  compare(index,f.built.scene,[[x,y,0],[x+10,y,6],[x,y+10,100],[x,y,Number.MAX_VALUE]]);compare(before,previous);
  // Repeated evictions with missing gaps and offscreen X, preserve order.
  for(let j=0;j<8;j++){
   ring.append({x:50,y:j%3===0?null:50,size:n+j+1});f.update(spec());inspect((f.index(),f.grid),f.built.scene.plot);
  }
  compare(f.index(),f.built.scene);
 }
 // A retained point outside the viewport becomes a visible singleton disk.
 const ring=new RingBuffer(1024);
 ring.appendMany(Array.from({length:1024},(_,i)=>({x:i===1?20:50,y:i===2?null:50})));
 const f=fixture(config(ring.snapshot(),'line',{xAxis:{domain:[0,100],viewport:[25,75]}},{style:{radius:100}}));f.index();
 ring.append({x:50,y:50});f.update(config(ring.snapshot(),'line',{xAxis:{domain:[0,100],viewport:[25,75]}},{style:{radius:100}}));const idx=f.index();inspect(f.grid,f.built.scene.plot);compare(idx,f.built.scene);
});
test('direct stream construction has exactly ordinary packed memberships and no monolithic ordinal allocation',()=>{
 const n=9000,ring=new RingBuffer(n);ring.appendMany(Array.from({length:n},(_,i)=>row(i)));
 const b=buildCachedScene(config(ring.snapshot(),'scatter',{}, {style:{radius:10}}),createRegistry()),range=b.hits,plot=b.scene.plot;
 const resolution=32,expected=buildPackedGrid(range,plot,resolution);
 const original=globalThis.Uint32Array,allocations=[];
 globalThis.Uint32Array=new Proxy(original,{construct(target,args){const a=Reflect.construct(target,args,target);allocations.push(a.length);return a;}});
 let actual;try{actual=buildStreamBuckets(range,plot,resolution);}finally{globalThis.Uint32Array=original;}
 const {bins,spill}=actual,cells=resolution**2;
 assert.ok(expected.ids.length>range.length);assert.ok(!allocations.includes(expected.ids.length));
 for(let id=0;id<=cells;id++)assert.deepEqual(id===cells?spill:bins[id]??new Uint32Array(),expected.ids.slice(expected.offsets[id],expected.offsets[id+1]));
 assert.equal(buildStreamBuckets({length:0x100000000},plot,resolution),undefined);
 assert.equal(buildStreamBuckets(range,plot,129),undefined);
});
test('line strategy resets before uint32 ordinal exhaustion and still carries exact lazy seeds',()=>{
 const ring=new RingBuffer(1024);ring.appendMany(Array.from({length:1024},(_,i)=>row(i)));
 const f=fixture(config(ring.snapshot()));f.index();
 const cached=f.cache.get(f.key);f.cache.set(f.key,{...cached,stream:{...cached.stream,base:0xffffffff-10}});
 ring.append(row(1024));f.update(config(ring.snapshot()));f.index();assert.equal(f.grid.base,0);inspect(f.grid,f.built.scene.plot);
 const seed=f.grid;for(let i=0;i<4;i++){ring.append(row(1025+i));f.update(config(ring.snapshot()));assert.equal(f.grid,seed);}
 const index=f.index();assert.ok(f.grid.base>0);inspect(f.grid,f.built.scene.plot);compare(index,f.built.scene);
});
test('dense contour zero-distance query prunes older equal hits while nonzero ties stay exact',()=>{
 const n=50000,ring=new RingBuffer(n);ring.appendMany(Array.from({length:n},(_,i)=>({x:50,y:50,size:i})));
 const f=fixture(config(ring.snapshot())),index=f.index(),grid=f.grid;
 const original=grid.targets.geometryAt;let reads=0;
 grid.targets.geometryAt=function(i){reads++;return original.call(this,i);};
 const {x,y}=original.call(grid.targets,n-1);
 try{
  assert.equal(index.hitTest(x,y,0).source.pointIndex,n-1);assert.ok(reads<=2,'geometry reads '+reads);
  assert.equal(index.hitTest(x+1,y,2).source.pointIndex,n-1);assert.equal(index.hitTest(x+1,y,2).distance,1);
 }finally{grid.targets.geometryAt=original;}
 ring.append({x:50,y:50,size:n});f.update(config(ring.snapshot()));const next=f.index();inspect(f.grid,f.built.scene.plot);
 assert.equal(next.hitTest(x,y,0).source.point.size,n);
});
test('seeded mixed contour and disk updates preserve memberships, old indices and draw-order ties',()=>{
 let seed=0x9a8b;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
 const ring=new RingBuffer(600);ring.appendMany(Array.from({length:600},(_,i)=>row(i)));
 const kinds=['line','step-line','scatter','bubble'];
 for(const kind of kinds){
  const f=fixture(config(ring.snapshot(),kind));f.index();
  for(let j=0;j<25;j++){
   const prior=f.built.scene,old=f.index();
   ring.appendMany(Array.from({length:1+Math.floor(rand()*10)},()=>({x:Math.floor(rand()*10)*10,y:rand()<.25?null:Math.floor(rand()*10)*10,size:Math.floor(rand()*31)})));
   const next=config(ring.snapshot(),kind,{orientation:j%10<5?'vertical':'horizontal'},{style:{radius:3+Math.floor(j/5)%2}});
   f.update(next);const index=f.index();inspect(f.grid,f.built.scene.plot);compare(index,f.built.scene);compare(old,prior);
  }
 }
});
