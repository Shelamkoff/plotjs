import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RingBuffer,ColumnarData,createRegistry,createChartEngine,buildScene,createHitIndex} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {createCachedHitIndex,carryStreamGrids} from '../dist/hit.js';
const config=(data,extra={},series={})=>({width:800,height:400,hitTesting:true,xAxis:{domain:[0,100]},yAxis:{domain:[0,100]},series:[{id:'a',kind:'line',data,...series}],...extra});
const row=i=>({x:i%100,y:(i*17)%100,size:i});
const make=(n,rows=Array.from({length:n},(_,i)=>row(i)))=>{const ring=new RingBuffer(n);ring.appendMany(rows);return ring;};
function fixture(spec){
 const registry=createRegistry(),cache=new WeakMap();let built=buildCachedScene(spec,registry);
 return {get built(){return built;},cache,index(){return createCachedHitIndex(built,cache);},update(next){const candidate=buildCachedScene(next,registry,built);carryStreamGrids(built,candidate,cache);built=candidate;},get grid(){return cache.get(built.geometry.get('a')?.key)?.stream;}};
}
function compare(index,scene,queries){const fresh=createHitIndex(scene);for(const q of queries)assert.deepEqual(index.hitTest(...q),fresh.hitTest(...q));}
function queries(scene){const p=scene.plot;return [[p.x,p.y,0],[p.x+p.width/2,p.y+p.height/2,100],[p.x+p.width,p.y+p.height,0],[p.x-1,p.y,100],[p.x,p.y,Number.MAX_VALUE],...scene.hitTargets.slice(0,20).map(t=>[t.geometry.x,t.geometry.y,0])];}
test('FIFO stream reuses untouched grid cells, rebases indices, and leaves previous index intact',()=>{
 const ring=make(4096),f=fixture(config(ring.snapshot())),first=f.index(),old=f.grid,previous=f.built.scene;
 assert.ok(old);ring.appendMany([row(4096),row(4097),row(4098)]);f.update(config(ring.snapshot()));
 assert.equal(f.grid,old); // lazy seed, not yet advanced
 const next=f.index(),current=f.grid;assert.notEqual(current,old);assert.equal(current.base,old.base+3);
 assert.ok(current.bins.some((bin,i)=>bin&&bin===old.bins[i]));
 assert.ok(current.bins.filter((bin,i)=>bin!==old.bins[i]).length<current.bins.length/2);
 compare(next,f.built.scene,queries(f.built.scene));compare(first,previous,queries(previous));
});
test('gaps, circle to point and point to circle at both retained boundaries',()=>{
 const rows=Array.from({length:300},(_,i)=>i===2||i===298?{x:i%100,y:null}:row(i));
 const ring=make(300,rows),f=fixture(config(ring.snapshot()));f.index();const old=f.grid;
 ring.append({x:1,y:5,size:999});f.update(config(ring.snapshot()));const index=f.index(),next=f.grid;
 assert.ok(old);assert.equal(next.base,1);assert.equal(f.built.scene.hitTargets[0].geometry.kind,'circle');
 assert.equal(f.built.scene.hitTargets.at(-2).geometry.kind,'point');
 compare(index,f.built.scene,queries(f.built.scene));
 // The old final singleton became a line point, and the old second vertex became a singleton.
 for(const t of [f.built.scene.hitTargets[0],f.built.scene.hitTargets.at(-2)])compare(index,f.built.scene,[[t.geometry.x+2,t.geometry.y,0],[t.geometry.x,t.geometry.y,0]]);
});
test('unqueried updates carry lazy seed; reverse, foreign, cleared, changed keys and small ranges rebuild',()=>{
 const ring=make(1024),initial=ring.snapshot(),f=fixture(config(initial));f.index();const old=f.grid;
 for(let j=0;j<4;j++){ring.append(row(j));f.update(config(ring.snapshot()));assert.equal(f.grid,old);}
 f.index();assert.equal(f.grid.base,4);const after=ring.snapshot();
 for(const [data,extra,series] of [[initial,{},{}],[after,{orientation:'horizontal'},{}],[after,{},{style:{radius:8}}],[make(1024).snapshot(),{},{}],[new ColumnarData({x:Float64Array.of(1,2),y:Float64Array.of(3,4)}),{},{}]]){
  f.update(config(data,extra,series));assert.equal(f.grid,undefined);compare(f.index(),f.built.scene,queries(f.built.scene));
 }
 ring.clear();ring.appendMany(Array.from({length:1024},(_,i)=>row(i)));f.update(config(ring.snapshot()));assert.equal(f.grid,undefined);f.index();assert.equal(f.grid.base,0);
});
test('grid growth, all missing overlap, and huge circle spill keep results equivalent',()=>{
 const ring=make(4096,Array.from({length:128},(_,i)=>row(i))),f=fixture(config(ring.snapshot()));f.index();const old=f.grid;
 ring.appendMany(Array.from({length:3000},(_,i)=>row(i)));f.update(config(ring.snapshot()));const index=f.index();assert.ok(f.grid.n>old.n*2);assert.equal(f.grid.base,0);compare(index,f.built.scene,queries(f.built.scene));
 const gap=make(512,[...Array.from({length:256},(_,i)=>row(i)),...Array.from({length:256},(_,i)=>({x:i%100,y:null}))]);
 const g=fixture(config(gap.snapshot(),{},{style:{radius:1000}}));g.index();gap.appendMany(Array.from({length:256},(_,i)=>i%2?{x:i%100,y:null}:row(i)));g.update(config(gap.snapshot(),{},{style:{radius:1000}}));const idx=g.index();compare(idx,g.built.scene,queries(g.built.scene));
});
test('seeded mixed streams publish every model and preserve lazy hit queries across updates',()=>{
 let seed=873042;const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
 const failure=Error('render failed'),a=make(700),b=make(500),renderer={fail:false,render(){if(this.fail)throw failure;},destroy(){}},snapshot=()=>({id:'b',kind:'line',data:b.snapshot()});
 let spec=config(a.snapshot());const chart=createChartEngine(spec,renderer);
 let updates=0,unqueried=0,queried=0,eventFrame;
 chart.on('update',event=>{updates++;eventFrame=event.frame;});
 try{
  for(let trial=0;trial<160;trial++){
   for(const ring of [a,b])ring.appendMany(Array.from({length:Math.floor(rand()*20)+1},()=>({x:Math.floor(rand()*10)*10,y:rand()<.22?null:Math.floor(rand()*10)*10})));
   const next=config(a.snapshot(),{orientation:trial%30<15?'horizontal':'vertical'});next.series.push(snapshot());if(trial%3===0)next.series.reverse();if(trial%11===0)next.hiddenIds=['b'];
   const beforeFrame=chart.getFrame();
   if(trial%13===0){renderer.fail=true;assert.throws(()=>chart.update(next),error=>error===failure);renderer.fail=false;assert.deepEqual(chart.getScene(),buildScene(spec));assert.equal(chart.getFrame(),beforeFrame);assert.equal(updates,trial);}
   chart.update(next);spec=next;
   const scene=buildScene(spec),frame=chart.getFrame();
   assert.deepEqual(chart.getScene(),scene);
   assert.notEqual(frame,beforeFrame);assert.equal(updates,trial+1);assert.equal(eventFrame,frame);
   assert.equal(frame.navigation.orientation,next.orientation);assert.deepEqual(frame.legend.map(item=>[item.id,item.visible]),next.series.map(item=>[item.id,!next.hiddenIds?.includes(item.id)]));
   assert.deepEqual(frame.navigation,scene.navigation);assert.deepEqual(frame.plot,scene.plot);
   // Unqueried frames are part of the lazy-grid workload, not skipped
   // model assertions. Keep the existing random query sequence intact.
   if(trial%5===0){unqueried++;}else{
    const p=scene.plot,full=createHitIndex(scene);
    for(const q of [...queries(scene),...Array.from({length:12},()=>[p.x+rand()*p.width,p.y+rand()*p.height,rand()*60])])assert.deepEqual(chart.hitTest(...q),full.hitTest(...q));
    queried++;
   }
  }
  assert.equal(updates,160);assert.equal(unqueried,32);assert.equal(queried,128);
 }finally{chart.destroy();}
});
test('append-only and empty-gap overlap with an eligible replacement, viewport clipping and changed plot',()=>{
 const ring=make(2000,Array.from({length:200},(_,i)=>row(i))),f=fixture(config(ring.snapshot(),{xAxis:{domain:[0,100],viewport:[30,70]}}));f.index();const old=f.grid;
 ring.appendMany([row(205),row(206)]);f.update(config(ring.snapshot(),{xAxis:{domain:[0,100],viewport:[30,70]}}));f.index();assert.equal(f.grid.base,0);assert.ok(f.grid.bins.some((bin,i)=>bin&&bin===old.bins[i]));
 compare(f.index(),f.built.scene,queries(f.built.scene));
 ring.append(row(207));f.update(config(ring.snapshot(),{width:900,xAxis:{domain:[0,100],viewport:[30,70]}}));assert.equal(f.grid,undefined);compare(f.index(),f.built.scene,queries(f.built.scene));
 const gapped=make(512,[...Array.from({length:256},(_,i)=>row(i)),...Array.from({length:256},(_,i)=>({x:i%100,y:null}))]),g=fixture(config(gapped.snapshot()));g.index();const previous=g.grid;
 gapped.appendMany(Array.from({length:256},(_,i)=>row(i)));g.update(config(gapped.snapshot()));assert.equal(g.grid,previous);compare(g.index(),g.built.scene,queries(g.built.scene));assert.equal(g.grid.base,0);assert.notEqual(g.grid.bins,previous.bins);
});
test('spill arrays are copied only on change and preserve old query results',()=>{
 const ring=make(512,Array.from({length:512},(_,i)=>i%2?{x:i%100,y:null}:row(i))),spec=()=>config(ring.snapshot(),{},{style:{radius:1000}}),f=fixture(spec()),before=f.index(),scene=f.built.scene,old=f.grid;
 // 256 hits gives a 4x4 grid (no spill); grow to enough cells for the spill rule.
 const large=make(4096,Array.from({length:4096},(_,i)=>i%2?{x:i%100,y:null}:row(i))),ls=()=>config(large.snapshot(),{},{style:{radius:1000}}),g=fixture(ls()),first=g.index(),prior=g.built.scene,grid=g.grid;
 assert.equal(grid.spill.length,2048);large.appendMany([row(1),{x:2,y:null}]);g.update(ls());const next=g.index();assert.equal(g.grid.spill.length,2048);assert.notEqual(g.grid.spill,grid.spill);compare(next,g.built.scene,queries(g.built.scene));compare(first,prior,queries(prior));
 assert.equal(old.spill.length,0);compare(before,scene,queries(scene));
});

test('high-churn overlapping replacement falls back to fresh buckets and preserves tie order',()=>{
 const ring=make(4096,Array.from({length:4096},()=>({x:5,y:5}))),f=fixture(config(ring.snapshot()));f.index();const old=f.grid;
 ring.appendMany(Array.from({length:3000},()=>({x:5,y:5})));f.update(config(ring.snapshot()));assert.equal(f.grid,old);
 const index=f.index(),scene=f.built.scene;assert.equal(f.grid.base,0);assert.notEqual(f.grid.bins,old.bins);const p=scene.hitTargets[0].geometry;
 assert.equal(index.hitTest(p.x,p.y,0).source.pointIndex,4095);compare(index,scene,[[p.x,p.y,0],[p.x+50,p.y,100]]);
});
test('fragmented native lines without run metadata still have exact incremental index provenance',()=>{
 const ring=make(32772,Array.from({length:32772},(_,i)=>i%2?{x:i%100,y:null}:row(i))),f=fixture(config(ring.snapshot()));f.index();const old=f.grid;
 ring.appendMany([row(3),{x:8,y:null}]);f.update(config(ring.snapshot()));assert.equal(f.grid,old);const index=f.index();assert.equal(f.grid.base,1);compare(index,f.built.scene,queries(f.built.scene));
 assert.throws(()=>index.hitTest(NaN,1),/Invalid hit query/);assert.throws(()=>index.hitTest(1,1,-1),/Invalid hit query/);
});
