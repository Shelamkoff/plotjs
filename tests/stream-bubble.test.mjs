import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,LinearScale,buildScene,createChartEngine,createHitIndex,createRegistry,SeriesRegistry} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {carryStreamGrids,createCachedHitIndex} from '../dist/hit.js';

const row=i=>({x:(i*17%997)/10,y:i%97===96?null:(i*37%991)/100-5,size:i%97===96?-1:i%31});
const config=(data,extra={},series={})=>({width:800,height:450,xAxis:{domain:[0,100]},yAxis:{domain:[-10,15]},hitTesting:true,series:[{id:'a',kind:'bubble',data,sizeDomainMax:30,...series}],...extra});
const recorder=()=>({scene:undefined,fail:false,render(scene){if(this.fail)throw Error('device');this.scene=scene;},destroy(){}});
function countMaps(fn){let count=0;const original=LinearScale.prototype.map;LinearScale.prototype.map=function(value){count++;return original.call(this,value);};try{fn();return count;}finally{LinearScale.prototype.map=original;}}
function queries(scene){const p=scene.plot;return [[p.x,p.y,0],[p.x+p.width/2,p.y+p.height/2,6],[p.x+p.width,p.y+p.height,Number.MAX_VALUE],[p.x-1,p.y,100],...(scene.hitTargets??[]).slice(-5).map(t=>[t.geometry.x,t.geometry.y,0])];}
function compare(index,scene,qs=queries(scene)){const fresh=createHitIndex(scene);for(const q of qs)assert.deepEqual(index.hitTest(...q),fresh.hitTest(...q));}
function equivalent(chart,cfg){const expected=buildScene(cfg);assert.deepEqual(chart.getScene(),expected);if(cfg.hitTesting)compare(chart,expected);return expected;}
function fixture(spec){
 const registry=createRegistry(),cache=new WeakMap();let built=buildCachedScene(spec,registry);
 return {get built(){return built;},get grid(){return cache.get(built.geometry.get('a')?.key)?.stream;},index(){return createCachedHitIndex(built,cache);},update(next){const candidate=buildCachedScene(next,registry,built);carryStreamGrids(built,candidate,cache);built=candidate;}};
}
test('bubble FIFO projects only new visible disks, retaining exact radii and rebased mappings',()=>{
 for(const orientation of ['vertical','horizontal'])for(const hitTesting of [false,true]){
  const n=3000,ring=new RingBuffer(n);ring.appendMany(Array.from({length:n},(_,i)=>row(i)));
  const extra={orientation,hitTesting},initial=config(ring.snapshot(),extra),r=recorder(),chart=createChartEngine(initial,r),old=r.scene;
  const buffer=old.marks[0].coordinates.slice();
  ring.appendMany([row(n),{x:1,y:null,size:-1},{x:2,y:3,size:0},row(n+3)]);
  const next=config(ring.snapshot(),extra);
  const incremental=countMaps(()=>chart.update(next)),full=countMaps(()=>buildScene(next));assert.ok(incremental<full/20,incremental+' vs '+full);
  assert.notEqual(r.scene.marks[0].coordinates,old.marks[0].coordinates);
  assert.deepEqual(old.marks[0].coordinates,buffer);equivalent(chart,next);assert.deepEqual(old,buildScene(initial));chart.destroy();
 }
});
test('bubble gap/zero/underflow transitions reuse marks while source indices rebase; empty and recovered windows',()=>{
 for(const orientation of ['vertical','horizontal'])for(const hitTesting of [true,false]){
  const ring=new RingBuffer(6);ring.appendMany([{x:1,y:null,size:-1},{x:2,y:2,size:-0},{x:3,y:3,size:Number.MIN_VALUE},{x:4,y:4,size:Number.MAX_VALUE},{x:5,y:null},{x:6,y:6,size:0}]);
  const extra={orientation,hitTesting},series={sizeDomainMax:Number.MAX_VALUE,style:{radius:1e-100}},spec=()=>config(ring.snapshot(),extra,series),r=recorder(),chart=createChartEngine(spec(),r),old=r.scene;
  for(const p of [{x:7,y:null,size:-2},{x:8,y:2,size:0},{x:9,y:3,size:Number.MIN_VALUE}]){
   ring.append(p);chart.update(spec());assert.equal(r.scene.marks[0],old.marks[0]);equivalent(chart,spec());
  }
  if(hitTesting){assert.equal(old.hitTargets[0].source.pointIndex,3);assert.equal(r.scene.hitTargets[0].source.pointIndex,0);}
  ring.append({x:10,y:null});chart.update(spec());assert.equal(r.scene.marks.length,0);equivalent(chart,spec());
  ring.append({x:11,y:5,size:Number.MAX_VALUE});chart.update(spec());equivalent(chart,spec());chart.destroy();
 }
});
test('automatic maximum changes invalidate geometry and grid even when axis projections are unchanged',()=>{
 const n=400,ring=new RingBuffer(n);
 ring.appendMany(Array.from({length:n},(_,i)=>({x:i%100,y:i%10,size:i===0?60:1+i%30})));
 const spec=()=>config(ring.snapshot(),{}, {sizeDomainMax:undefined}),f=fixture(spec()),before=f.index(),old=f.grid,previous=f.built.scene;
 assert.equal(old.kind,'scatter');
 ring.append({x:10,y:2,size:30});f.update(spec());
 assert.equal(f.grid,undefined); // expired maximum 60 -> 30, same pixel padding
 assert.deepEqual(f.built.scene.xScale.range,previous.xScale.range);assert.deepEqual(f.built.scene.yScale.range,previous.yScale.range);
 const index=f.index();assert.equal(f.grid.base,0);compare(before,previous);compare(index,f.built.scene);
 const old2=f.grid;ring.append({x:20,y:3,size:29});f.update(spec());assert.equal(f.grid,old2);
 compare(f.index(),f.built.scene);assert.ok(f.grid.base>0);
 ring.append({x:30,y:4,size:100});f.update(spec());assert.equal(f.grid,undefined);compare(f.index(),f.built.scene);
});
test('packed bubble buckets share untouched cells, preserve older queries and respect skipped commits and dense ties',()=>{
 const n=5000,ring=new RingBuffer(n);ring.appendMany(Array.from({length:n},(_,i)=>row(i)));
 const spec=()=>config(ring.snapshot()),f=fixture(spec()),before=f.index(),old=f.grid,previous=f.built.scene;
 assert.equal(old.kind,'scatter');assert.ok(old.bins.some(b=>b instanceof Uint32Array));
 for(let j=0;j<3;j++){ring.append(row(n+j));f.update(spec());assert.equal(f.grid,old);}
 const next=f.index(),grid=f.grid;
 assert.ok(grid.base>0);assert.ok(grid.bins.some((b,i)=>b&&b===old.bins[i]));compare(before,previous);compare(next,f.built.scene);
 const dense=new RingBuffer(4096);dense.appendMany(Array.from({length:4096},(_,i)=>({x:50,y:5,size:30})));
 const g=fixture(config(dense.snapshot())),first=g.index(),prior=g.built.scene,point=prior.hitTargets.at(-1).geometry;
 dense.append({x:50,y:5,size:30});g.update(config(dense.snapshot()));assert.equal(g.index().hitTest(point.x,point.y,0).source.pointIndex,4095);
 compare(first,prior);compare(g.index(),g.built.scene);
});
test('bubble geometry revalidates invalid new sizes, circle extents and incompatible style/limit/domain changes atomically',()=>{
 const ring=new RingBuffer(200);ring.appendMany(Array.from({length:200},(_,i)=>row(i)));
 const r=recorder(),cfg=config(ring.snapshot()),chart=createChartEngine(cfg,r),saved=chart.getScene(),q=[300,200,100],hit=chart.hitTest(...q);
 ring.append({x:10,y:2,size:31});assert.throws(()=>chart.update(config(ring.snapshot())),/exceeds sizeDomainMax/);assert.deepEqual(chart.getScene(),saved);assert.deepEqual(chart.hitTest(...q),hit);
 const next=config(ring.snapshot(),{}, {sizeDomainMax:40});r.fail=true;assert.throws(()=>chart.update(next),/device/);assert.deepEqual(chart.getScene(),saved);
 r.fail=false;chart.update(next);equivalent(chart,next);
 ring.append({x:20,y:3,size:1});const changed=config(ring.snapshot(),{orientation:'horizontal'},{sizeDomainMax:40,style:{radius:8}});
 chart.update(changed);equivalent(chart,changed);
 ring.append({x:30,y:4,size:-1});assert.throws(()=>chart.update(config(ring.snapshot(),{orientation:'horizontal'},{sizeDomainMax:40,style:{radius:8}})),/finite and nonnegative/);
 assert.deepEqual(chart.getScene(),buildScene(changed));chart.destroy();
 const extreme=new RingBuffer(6);extreme.appendMany([{x:0,y:1,size:1},{x:1e-300,y:2,size:1}]);
 const extra={xAxis:{domain:[0,Number.MAX_VALUE],viewport:[0,1e-300]}},s=()=>config(extreme.snapshot(),extra,{sizeDomainMax:1});
 const c=createChartEngine(s(),recorder()),old=c.getScene();extreme.append({x:Number.MAX_VALUE,y:3,size:1});
 assert.throws(()=>buildScene(s()),/Unrepresentable viewport projection/);assert.throws(()=>c.update(s()),/Unrepresentable viewport projection/);assert.deepEqual(c.getScene(),old);c.destroy();
});
test('bubble incremental time/log projection and invalidation on foreign or reverse sources stay exact',()=>{
 const ring=new RingBuffer(20);ring.appendMany([{x:20,y:10,size:10},{x:40,y:20,size:2},{x:70,y:null},{x:30,y:10,size:0}]);
 const extra={orientation:'horizontal',xAxis:{scale:'time',domain:[0,100],viewport:[15,80]},yAxis:{domain:[0,100]},yAxes:[{id:'secondary',scale:'log',domain:[1,1000]}]},series={yAxis:'secondary'};
 const r=recorder(),initial=ring.snapshot(),spec=data=>config(data,extra,series),chart=createChartEngine(spec(initial),r);
 ring.append({x:25,y:50,size:15});chart.update(spec(ring.snapshot()));equivalent(chart,spec(ring.snapshot()));
 const foreign=new RingBuffer(3);foreign.appendMany([{x:30,y:40,size:3},{x:40,y:50,size:4}]);
 for(const data of [initial,foreign.snapshot(),new ColumnarData({x:Float64Array.of(10,20),y:Float64Array.of(3,4),size:Float64Array.of(3,5)}),ring.snapshot()]){chart.update(spec(data));equivalent(chart,spec(data));}
 chart.destroy();
 const registry=new SeriesRegistry().register('bubble',{build(){return [];}});
 assert.equal(buildCachedScene(config(ring.snapshot()),registry).geometry.has('a'),false);
});
test('seeded bubble FIFO updates preserve full parity through changes in domain, style, orientation, gaps and old snapshots',()=>{
 let seed=0xb0bb1e;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
 for(const n of [1,2,7,32,180]){
  const ring=new RingBuffer(n),foreign=new RingBuffer(n);foreign.append(row(42));let saved=ring.snapshot();
  const r=recorder(),chart=createChartEngine(config(saved),r);
  for(let i=0;i<100;i++){
   if(random()<.04)ring.clear();else ring.appendMany(Array.from({length:Math.floor(random()*Math.min(n*2,15))},()=>({x:Math.floor(random()*100),y:random()<.25?null:Math.floor(random()*20)-10,size:random()<.2?0:Math.floor(random()*31)})));
   const data=random()<.05?foreign.snapshot():random()<.08?saved:ring.snapshot();
   const cfg=config(data,{orientation:i%20<10?'vertical':'horizontal',hitTesting:i%13!==0,width:i%31===0?900:800},{sizeDomainMax:i%23<12?30:undefined,style:{radius:i%17===0?8:3}});
   chart.update(cfg);equivalent(chart,cfg);if(random()<.1)saved=ring.snapshot();
  }
  chart.destroy();
 }
});
