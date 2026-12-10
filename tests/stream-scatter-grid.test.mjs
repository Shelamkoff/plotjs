import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RingBuffer,ColumnarData,createRegistry,createChartEngine,buildScene,createHitIndex,SeriesRegistry} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {carryStreamGrids,createCachedHitIndex} from '../dist/hit.js';
import {RowMask} from '../dist/row-mask.js';

const row=i=>({x:(i*13%997)/10,y:i%97===96?null:(i*17%991)/10,size:i});
const make=(n,rows=Array.from({length:n},(_,i)=>row(i)))=>{const ring=new RingBuffer(n);ring.appendMany(rows);return ring;};
const config=(data,extra={},series={})=>({width:800,height:450,xAxis:{domain:[0,100]},yAxis:{domain:[0,100]},hitTesting:true,series:[{id:'a',kind:'scatter',data,...series}],...extra});
function fixture(spec){
 const registry=createRegistry(),cache=new WeakMap();let built=buildCachedScene(spec,registry);
 return {get built(){return built;},get key(){return built.geometry.get('a')?.key;},get grid(){return cache.get(this.key)?.stream;},cache,index(){return createCachedHitIndex(built,cache);},update(next){const candidate=buildCachedScene(next,registry,built);carryStreamGrids(built,candidate,cache);built=candidate;}};
}
function queries(scene){
 const p=scene.plot;
 return [[p.x,p.y,0],[p.x+p.width/2,p.y+p.height/2,6],[p.x+p.width,p.y+p.height,100],[p.x-1,p.y,100],[p.x,p.y,Number.MAX_VALUE],...scene.hitTargets.slice(0,8).map(t=>[t.geometry.x,t.geometry.y,0])];
}
function compare(index,scene,qs=queries(scene)){
 const fresh=createHitIndex(scene);
 for(const q of qs)assert.deepEqual(index.hitTest(...q),fresh.hitTest(...q));
}
function inspect(grid){
 assert.equal(grid.kind,'scatter');assert.ok(grid.spill instanceof Uint32Array);
 for(const bucket of [...grid.bins,grid.spill])if(bucket){
  assert.ok(bucket instanceof Uint32Array);
  assert.equal(bucket.byteOffset,0);assert.equal(bucket.byteLength,bucket.buffer.byteLength);
  for(let i=0;i<bucket.length;i++){assert.ok(bucket[i]>=grid.base&&bucket[i]<grid.base+grid.targets.length);if(i)assert.ok(bucket[i-1]<bucket[i]);}
 }
}
test('scatter FIFO grid updates only touched uint32 buckets and keeps prior indices immutable',()=>{
 const ring=make(5000),f=fixture(config(ring.snapshot())),first=f.index(),old=f.grid,previous=f.built.scene;
 inspect(old);const saved=old.bins.map(b=>b?.slice());
 ring.appendMany([row(5000),row(5001),row(5002),row(5003)]);f.update(config(ring.snapshot()));
 assert.equal(f.grid,old);const next=f.index(),grid=f.grid;
 assert.equal(grid.base,4);assert.notEqual(grid,old);assert.notEqual(grid.bins,old.bins);inspect(grid);
 assert.ok(grid.bins.some((b,i)=>b&&b===old.bins[i]));assert.ok(grid.bins.filter((b,i)=>b!==old.bins[i]).length<grid.bins.length/2);
 for(let i=0;i<grid.bins.length;i++)if(grid.bins[i]&&old.bins[i]&&grid.bins[i]!==old.bins[i])assert.notEqual(grid.bins[i].buffer,old.bins[i].buffer);
 assert.deepEqual(old.bins,saved);compare(first,previous);compare(next,f.built.scene);
});
test('scatter gap-only transitions keep all buckets but rebase row indices, including skipped queries',()=>{
 const n=512,ring=make(n,Array.from({length:n},(_,i)=>({x:i%100,y:i<4||i>=n-4?null:i%100,size:i})));
 const f=fixture(config(ring.snapshot())),first=f.index(),old=f.grid,previous=f.built.scene;
 for(let j=0;j<3;j++){ring.append({x:j,y:null});f.update(config(ring.snapshot()));assert.equal(f.grid,old);}
 const next=f.index(),grid=f.grid;assert.equal(grid.base,0);assert.equal(grid.spill,old.spill);
 assert.equal(grid.bins,old.bins);assert.equal(grid.duplicates,old.duplicates);assert.notEqual(grid.targets,old.targets);
 for(let i=0;i<grid.bins.length;i++)assert.equal(grid.bins[i],old.bins[i]);
 const prior=previous.hitTargets[0],current=f.built.scene.hitTargets[0];
 assert.equal(prior.source.pointIndex,4);assert.equal(current.source.pointIndex,1);assert.deepEqual(current.source.point,prior.source.point);
 compare(first,previous);compare(next,f.built.scene);inspect(grid);
});
test('scatter spill and dense ties remain sorted across repeated updates',()=>{
 for(const radius of [3,1000]){
  const n=4096,ring=make(n,Array.from({length:n},(_,i)=>({x:50,y:50,size:i})));
  const spec=()=>config(ring.snapshot(),{}, {style:{radius}}),f=fixture(spec()),first=f.index(),old=f.grid,previous=f.built.scene;
  const g=previous.hitTargets[0].geometry;
  assert.equal(g.kind,'circle');assert.equal(g.radius,radius);
  if(radius===1000)assert.equal(old.spill.length,n);
  const wanted=size=>({source:{kind:'cartesian',seriesId:'a',pointIndex:n-1,point:{x:50,y:50,size}},geometry:g,distance:0});
  assert.deepEqual(first.hitTest(g.x,g.y,0),wanted(n-1));
  for(let t=0;t<12;t++){ring.appendMany([{x:50,y:50,size:n+t*2},{x:50,y:50,size:n+t*2+1}]);f.update(spec());const next=f.index();
   inspect(f.grid);assert.equal(f.grid.base,2*(t+1));
   for(const tolerance of [0,6,Number.MAX_VALUE])assert.deepEqual(next.hitTest(g.x,g.y,tolerance),wanted(n+t*2+1));
   assert.deepEqual(first.hitTest(g.x,g.y,0),wanted(n-1));
   if(radius===1000)assert.deepEqual(f.grid.spill,Uint32Array.from({length:n},(_,i)=>i+2*(t+1)));
  }
  assert.deepEqual(first.hitTest(g.x,g.y,0),wanted(n-1));
  assert.deepEqual(f.index().hitTest(g.x,g.y,0),wanted(n+23));
  compare(first,previous);compare(f.index(),f.built.scene);
 }
});
test('scatter grids reset on uint32 ordinal exhaustion, excessive churn, resize and incompatible provenance',()=>{
 const n=1024,ring=make(n),initial=ring.snapshot(),f=fixture(config(initial));f.index();
 const cached=f.cache.get(f.key);f.cache.set(f.key,{...cached,stream:{...cached.stream,base:0xffffffff-10}});
 ring.append(row(n));f.update(config(ring.snapshot()));f.index();assert.equal(f.grid.base,0);inspect(f.grid);compare(f.index(),f.built.scene);
 ring.appendMany(Array.from({length:800},(_,i)=>row(n+1+i)));f.update(config(ring.snapshot()));f.index();assert.equal(f.grid.base,0);compare(f.index(),f.built.scene);
 const snapshot=ring.snapshot();
 for(const cfg of [config(snapshot,{width:900}),config(initial),config(make(n).snapshot()),config(snapshot,{}, {style:{radius:8}}),config(new ColumnarData({x:Float64Array.of(1),y:Float64Array.of(2)}))]){
  f.update(cfg);assert.equal(f.grid,undefined);compare(f.index(),f.built.scene);
 }
 ring.clear();ring.appendMany(Array.from({length:n},(_,i)=>row(i)));f.update(config(ring.snapshot()));f.index();assert.equal(f.grid.base,0);
});
test('fragmented scatter can reuse exact memberships after full geometry projection; clipping and growing windows match fresh index',()=>{
 const n=4096,ring=make(n,Array.from({length:n},(_,i)=>({x:i%100,y:i%2?null:i%100})));
 const extra={xAxis:{domain:[0,100],viewport:[30,70]},orientation:'horizontal'},spec=()=>config(ring.snapshot(),extra),f=fixture(spec());f.index();
 const old=f.grid;ring.appendMany([{x:42,y:5},{x:90,y:null}]);f.update(spec());assert.equal(f.grid,old);
 const index=f.index();assert.equal(f.grid.base,1);inspect(f.grid);compare(index,f.built.scene);
 const growing=make(5000,Array.from({length:128},(_,i)=>({...row(i),y:i%100}))),g=fixture(config(growing.snapshot()));g.index();const prior=g.grid;
 growing.appendMany(Array.from({length:4000},(_,i)=>row(i+128)));g.update(config(growing.snapshot()));g.index();assert.ok(g.grid.n>prior.n*2);assert.equal(g.grid.base,0);inspect(g.grid);compare(g.index(),g.built.scene);
});
test('mixed scatter and line publishes every frame while selected queries remain lazy',()=>{
 const failure=Error('device'),a=make(1024),b=make(1024),r={fail:false,render(){if(this.fail)throw failure;},destroy(){}};
 const spec=(flip=false,extra={})=>{const s=config(a.snapshot(),extra);s.series.push({id:'b',kind:'line',data:b.snapshot()});if(flip)s.series.reverse();return s;};
 let current=spec();const chart=createChartEngine(current,r);
 let seed=932771;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
 let updates=0,unqueried=0,queried=0,eventFrame;
 chart.on('update',event=>{updates++;eventFrame=event.frame;});
 try{
  for(let i=0;i<40;i++){
   for(const ring of [a,b])ring.appendMany(Array.from({length:i%7+1},(_,j)=>({x:Math.floor(random()*100),y:j%3===0?null:Math.floor(random()*100)})));
   const next=spec(i%2===0,{orientation:i%10<5?'vertical':'horizontal',...(i%11===0?{hiddenIds:['b']}: {})});
   const beforeFrame=chart.getFrame();
   if(i%9===0){const before=chart.getScene();r.fail=true;assert.throws(()=>chart.update(next),error=>error===failure);r.fail=false;assert.deepEqual(chart.getScene(),before);assert.equal(chart.getFrame(),beforeFrame);assert.equal(updates,i);}
   chart.update(next);current=next;
   const scene=buildScene(current),frame=chart.getFrame();
   assert.deepEqual(chart.getScene(),scene);
   assert.notEqual(frame,beforeFrame);assert.equal(updates,i+1);assert.equal(eventFrame,frame);
   assert.equal(frame.navigation.orientation,next.orientation);assert.deepEqual(frame.legend.map(item=>[item.id,item.visible]),next.series.map(item=>[item.id,!next.hiddenIds?.includes(item.id)]));
   assert.deepEqual(frame.navigation,scene.navigation);assert.deepEqual(frame.plot,scene.plot);
   // Preserve the deliberately unqueried frames to exercise lazy index
   // carry. The model and update event still require full verification.
   if(i%5===0){unqueried++;}else{
    const index=createHitIndex(scene),p=scene.plot;
    for(const q of [...queries(scene),...Array.from({length:10},()=>[p.x+random()*p.width,p.y+random()*p.height,random()*30])])assert.deepEqual(chart.hitTest(...q),index.hitTest(...q));
    queried++;
   }
  }
  assert.equal(updates,40);assert.equal(unqueried,8);assert.equal(queried,32);
 }finally{chart.destroy();}
 const mapping=Uint32Array.of(0),registry=new SeriesRegistry().register('scatter',{build(){return [{type:'dots',coordinates:Float64Array.of(100,100),color:'red',radius:2,pointIndices:mapping}];}});
 const built=buildCachedScene(config(a.snapshot()),registry);assert.equal(built.geometry.has('a'),false);
});

test('fragmented native scatter FIFO grid obtains overlap ranks directly from masks',()=>{
 const n=4096,ring=make(n,Array.from({length:n},(_,i)=>({x:i%100,y:i%2?null:i%100})));
 const f=fixture(config(ring.snapshot())),initial=f.index(),old=f.grid,previous=f.built.scene;
 ring.appendMany([{x:42,y:5},{x:90,y:null}]);f.update(config(ring.snapshot()));
 const originalRank=RowMask.prototype.rank,originalSelect=RowMask.prototype.rowAt;
 let ranks=0,selects=0,next;
 RowMask.prototype.rank=function(row){ranks++;return originalRank.call(this,row);};
 RowMask.prototype.rowAt=function(i){selects++;return originalSelect.call(this,i);};
 try{next=f.index();}
 finally{RowMask.prototype.rank=originalRank;RowMask.prototype.rowAt=originalSelect;}
 assert.equal(ranks,2,'one direct rank per live overlap range');
 assert.equal(selects,0,'grid overlap must not perform bitmap select');
 assert.equal(f.grid.base,1);assert.notEqual(f.grid,old);
 inspect(f.grid);compare(initial,previous);compare(next,f.built.scene);
});

test('spill-only FIFO edits retain the immutable cell table but refresh the spill and duplicate ordinals',()=>{
 const n=4096,ring=make(n,Array.from({length:n},(_,i)=>({x:50,y:50,size:i})));
 const spec=()=>config(ring.snapshot(),{}, {style:{radius:1000}}),f=fixture(spec()),first=f.index(),old=f.grid,previous=f.built.scene;
 assert.equal(old.spill.length,n);
 ring.append({x:50,y:50,size:n});f.update(spec());
 const index=f.index(),grid=f.grid;
 assert.equal(grid.bins,old.bins);assert.notEqual(grid.spill,old.spill);
 assert.notEqual(grid.duplicates,old.duplicates);assert.deepEqual(grid.duplicates.ranges,[1,n+1]);
 assert.deepEqual(old.spill,Uint32Array.from({length:n},(_,i)=>i));
 assert.deepEqual(grid.spill,Uint32Array.from({length:n},(_,i)=>i+1));
 const g=previous.hitTargets[0].geometry;
 const wanted=size=>({source:{kind:'cartesian',seriesId:'a',pointIndex:n-1,point:{x:50,y:50,size}},geometry:g,distance:0});
 assert.deepEqual(first.hitTest(g.x,g.y,0),wanted(n-1));
 assert.deepEqual(index.hitTest(g.x,g.y,0),wanted(n));
 compare(first,previous);compare(index,f.built.scene);inspect(grid);
});
test('fully clipped FIFO edits share cell and spill storage but preserve new ordinal metadata',()=>{
 const n=512,ring=make(n,Array.from({length:n},(_,i)=>({x:i<32||i>=n-32?0:50,y:50,size:i})));
 const spec=()=>config(ring.snapshot(),{xAxis:{domain:[0,100],viewport:[30,70]}}),f=fixture(spec()),first=f.index(),old=f.grid,previous=f.built.scene;
 assert.equal(old.duplicates.ranges.length,6);
 ring.append({x:0,y:50,size:n});f.update(spec());
 const index=f.index(),grid=f.grid;
 assert.equal(grid.base,1);assert.equal(grid.bins,old.bins);assert.equal(grid.spill,old.spill);
 assert.equal(grid.memberships,old.memberships);assert.notEqual(grid.duplicates,old.duplicates);
 assert.deepEqual(grid.duplicates.ranges,[32,n-32,n-32,n+1]);
 assert.deepEqual(old.duplicates.ranges,[0,32,32,n-32,n-32,n]);
 const g=previous.hitTargets[32].geometry;
 const wanted=pointIndex=>({source:{kind:'cartesian',seriesId:'a',pointIndex,point:{x:50,y:50,size:n-33}},geometry:g,distance:0});
 for(const tolerance of [0,6,Number.MAX_VALUE]){
  assert.deepEqual(first.hitTest(g.x,g.y,tolerance),wanted(n-33));
  assert.deepEqual(index.hitTest(g.x,g.y,tolerance),wanted(n-34));
 }
 const clipped=previous.hitTargets[0].geometry;
 assert.equal(index.hitTest(clipped.x,clipped.y,Number.MAX_VALUE),undefined);
 compare(first,previous);compare(index,f.built.scene);inspect(grid);
});
