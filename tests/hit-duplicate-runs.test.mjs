import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RingBuffer,ColumnarData,createRegistry,createHitIndex,buildScene,createChartEngine} from '../dist/index.js';
import {indexTargets,createCachedHitIndex,carryStreamGrids} from '../dist/hit.js';
import {arrayHits} from '../dist/hit-storage.js';
import {buildCachedScene} from '../dist/scene.js';
import {DuplicateRunBuilder,duplicateSkip,resumeDuplicateRuns,createDuplicateSkipper} from '../dist/hit-runs.js';

const plot={x:10,y:20,width:128,height:128};
const target=(i,geometry)=>({source:{kind:'cartesian',seriesId:'a',pointIndex:i,point:{x:i,y:0}},geometry});
const config=(data,kind='line',extra={},series={})=>({width:800,height:450,xAxis:{domain:[0,100]},yAxis:{domain:[0,100]},hitTesting:true,series:[{id:'a',kind,data,...(kind==='bubble'?{sizeDomainMax:30}:{}),...series}],...extra});
function fixture(spec){
 const registry=createRegistry(),cache=new WeakMap();let built=buildCachedScene(spec,registry);
 return {get built(){return built;},get grid(){return cache.get(built.geometry.get('a').key)?.stream;},index(){return createCachedHitIndex(built,cache);},update(next){const candidate=buildCachedScene(next,registry,built);carryStreamGrids(built,candidate,cache);built=candidate;}};
}
function oracle(items,p,x,y,tolerance){
 if(x<p.x||x>p.x+p.width||y<p.y||y>p.y+p.height)return undefined;
 let best,nearest=tolerance;
 for(const item of items){
  const g=item.geometry,r=g.kind==='circle'?g.radius:0;
  const l=g.kind==='rect'?g.x:g.x-r,right=g.kind==='rect'?g.x+g.width:g.x+r,t=g.kind==='rect'?g.y:g.y-r,b=g.kind==='rect'?g.y+g.height:g.y+r;
  if(right<p.x||l>p.x+p.width||b<p.y||t>p.y+p.height)continue;
  let d;
  if(g.kind==='rect')d=Math.hypot(Math.max(0,l-x,x-right),Math.max(0,t-y,y-b));
  else{
   const center=Math.hypot(x-g.x,y-g.y);
   if(g.kind==='point')d=center;
   else if(Number.isFinite(center))d=Math.max(0,center-r);
   else{
    const scale=Math.max(Math.abs(x),Math.abs(y),Math.abs(g.x),Math.abs(g.y),r);
    d=Math.max(0,(Math.hypot(x/scale-g.x/scale,y/scale-g.y/scale)-r/scale)*scale);
   }
  }
  if(d<=nearest){nearest=d;best=item;}
 }
 return best?{...best,distance:nearest}:undefined;
}
test('duplicate-run intervals respect exact geometry equality, threshold, signed zero and shape parameters',()=>{
 const shapes=[{kind:'point',x:0,y:1},{kind:'point',x:-0,y:1},{kind:'circle',x:0,y:1,radius:1},{kind:'circle',x:0,y:1,radius:2},{kind:'rect',x:0,y:1,width:1,height:2},{kind:'rect',x:0,y:1,width:2,height:2},{kind:'sector',x:0,y:1,innerRadius:1,outerRadius:3,startAngle:0,sweep:1},{kind:'sector',x:0,y:1,innerRadius:1,outerRadius:3,startAngle:0,sweep:2}];
 const builder=new DuplicateRunBuilder();let end=0;
 for(const [i,g] of shapes.entries())for(let j=0;j<(i===0?31:32);j++)builder.add(end++,{...g});
 const runs=builder.finish(end);
 assert.equal(runs.tailStart,end-32);assert.equal(runs.ranges.length,14);
 for(let i=0;i<31;i++)assert.equal(duplicateSkip(runs.ranges,i),0);
 for(let start=31;start<end;start+=32)for(let j=0;j<32;j++)assert.equal(duplicateSkip(runs.ranges,start+j),j);
 assert.equal(duplicateSkip(runs.ranges,end),0);
 assert.deepEqual(new DuplicateRunBuilder().finish(0),{ranges:[],tailStart:0});
 // Exclusive end can be 2^32; the absolute ordinal is not bitwise narrowed.
 const huge=new DuplicateRunBuilder();for(let i=0xffffffff-31;i<=0xffffffff;i++)huge.add(i,shapes[0]);
 assert.equal(duplicateSkip(huge.finish(0x100000000).ranges,0xffffffff),31);
});
test('ordinary dense equal-geometry nonzero hits and misses need only the latest representative',()=>{
 const cases=[
  [{kind:'point',x:74,y:84},[75,84,2],1],
  [{kind:'circle',x:74,y:84,radius:3},[78,84,2],1],
  [{kind:'rect',x:71,y:81,width:6,height:6},[78,84,2],1],
  // Spill disk covering >64 cells; query is outside its circular edge.
  [{kind:'circle',x:74,y:84,radius:50},[126,84,3],2],
  [{kind:'sector',x:74,y:84,innerRadius:3,outerRadius:8,startAngle:0,sweep:Math.PI},[74,84,4],3],
 ];
 for(const n of [64,4095,4096,50000])for(const [g,q,distance] of cases){
  const items=Array.from({length:n},(_,i)=>target(i,{...g}));let reads=0;
  const index=indexTargets({...arrayHits(items),geometryAt(i){reads++;return items[i].geometry;}},plot);reads=0;
  const hit=index.hitTest(...q);assert.equal(hit.source.pointIndex,n-1);assert.equal(hit.distance,distance);assert.ok(reads<=2,'reads '+reads);
  reads=0;assert.equal(index.hitTest(q[0],q[1],distance/2),undefined);assert.ok(reads<=2,'miss reads '+reads);
 }
});
test('mixed duplicate groups preserve exact distance and later ties across cells and spill',()=>{
 let seed=0x9b3c;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
 const items=[];
 for(let run=0;run<120;run++){
  const x=plot.x-20+Math.floor(random()*170),y=plot.y-20+Math.floor(random()*170);
  const g=run%3===0?{kind:'point',x,y}:run%3===1?{kind:'circle',x,y,radius:run%13===0?70:random()*8}:{kind:'rect',x,y,width:random()*30,height:random()*20};
  const count=1+Math.floor(random()*85);
  for(let j=0;j<count;j++)items.push(target(items.length,{...g}));
 }
 const index=indexTargets(arrayHits(items),plot);
 for(let i=0;i<200;i++){
  const q=[plot.x+random()*plot.width,plot.y+random()*plot.height,[0,.5,6,40,Number.MAX_VALUE][i%5]];
  assert.deepEqual(index.hitTest(...q),oracle(items,plot,...q));
 }
 const tie=Array.from({length:5000},(_,i)=>target(i,{kind:'point',x:i<2500?73:75,y:84}));
 assert.equal(indexTargets(arrayHits(tie),plot).hitTest(74,84,1).source.pointIndex,4999);
});
test('extreme binary64 values retain later duplicate ties under the corrected radial rounding policy',()=>{
 for(const [p,g,q] of [
  [{x:-8e307,y:-8e307,width:1.6e308,height:1.6e308},{kind:'circle',x:8e307,y:8e307,radius:8e307},[-8e307,-8e307,Number.MAX_VALUE]],
  [{x:0,y:0,width:1e-300,height:1e-300},{kind:'point',x:Number.MIN_VALUE,y:Number.MIN_VALUE},[0,0,1e-300]],
  [{x:-1,y:-1,width:2,height:2},{kind:'point',x:-0,y:0},[Number.MIN_VALUE,0,Number.MIN_VALUE]],
 ]){
  const items=Array.from({length:4096},(_,i)=>target(i,{...g}));
  const index=indexTargets(arrayHits(items),p);
  // Independently rounded Decimal value of 8e307 * (2*sqrt(2)-1),
  // treating the input 8e307 as its exact binary64 value.
  const expected=g.kind==='circle'?{...items.at(-1),distance:1.462741699796952e308}:oracle(items,p,...q);
  assert.deepEqual(index.hitTest(...q),expected);
 }
});
test('dense FIFO contour and disk runs carry stable metadata and accelerate positive-distance queries',()=>{
 for(const kind of ['line','step-line','area','scatter','bubble']){
  const n=5000,ring=new RingBuffer(n),row=i=>({x:50,y:50,size:kind==='bubble'?30:i});
  ring.appendMany(Array.from({length:n},(_,i)=>row(i)));const spec=()=>config(ring.snapshot(),kind);
  const f=fixture(spec()),before=f.index(),prior=f.built.scene,seed=f.grid;
  const g=prior.hitTargets.at(-1).geometry,q=[g.x+(g.kind==='circle'?g.radius:0)+1,g.y,2];
  for(let j=0;j<3;j++){ring.append(row(n+j));f.update(spec());assert.equal(f.grid,seed);}
  const index=f.index(),grid=f.grid;
  assert.deepEqual(grid.duplicates.ranges,[3,n+3]);assert.equal(grid.duplicates.tailStart,3);
  const expected=oracle(f.built.scene.hitTargets,f.built.scene.plot,...q);
  const original=grid.targets.geometryAt;let reads=0;
  grid.targets.geometryAt=function(i){reads++;return original.call(this,i);};
  try{assert.deepEqual(index.hitTest(...q),expected);assert.ok(reads<=3,kind+' reads '+reads);}finally{grid.targets.geometryAt=original;}
  assert.deepEqual(before.hitTest(...q),oracle(prior.hitTargets,prior.plot,...q));
 }
});
test('singleton changes invalidate equality even when the retained bucket coverage is unchanged',()=>{
 for(const kind of ['line','step-line','area']){
  const n=512,ring=new RingBuffer(n);
  ring.appendMany(Array.from({length:n},(_,i)=>({x:50,y:i===2||i===n-2?null:50,size:i})));
  const spec=()=>config(ring.snapshot(),kind,{}, {style:{radius:3}}),f=fixture(spec());const old=f.index(),previous=f.built.scene;
  ring.append({x:50,y:50,size:n});f.update(spec());const index=f.index();
  const scene=f.built.scene,g=scene.hitTargets[0].geometry;
  assert.equal(g.kind,'circle');assert.equal(scene.hitTargets.at(-2).geometry.kind,'point');
  for(const q of [[g.x+2,g.y,0],[g.x+4,g.y,2],[g.x,g.y,0],[g.x+4,g.y,Number.MAX_VALUE]]){
   assert.deepEqual(index.hitTest(...q),oracle(scene.hitTargets,scene.plot,...q));
   assert.deepEqual(old.hitTest(...q),oracle(previous.hitTargets,previous.plot,...q));
  }
  // Old groups cannot claim the changed singleton as an equal point.
  assert.equal(duplicateSkip(f.grid.duplicates.ranges,f.grid.base),0);
 }
});
test('a short final run grows across many FIFO commits and retains exact tie provenance',()=>{
 const n=512,ring=new RingBuffer(n);
 ring.appendMany(Array.from({length:n},(_,i)=>({x:i===n-1?50:0,y:i===n-1?50:0,size:i})));
 const spec=()=>config(ring.snapshot()),f=fixture(spec());f.index();
 for(let j=0;j<40;j++){ring.append({x:50,y:50,size:n+j});f.update(spec());f.index();}
 const grid=f.grid;assert.deepEqual(grid.duplicates.ranges.at(-2),n-1);assert.deepEqual(grid.duplicates.ranges.at(-1),n+40);
 const g=f.built.scene.hitTargets.at(-1).geometry,index=f.index(),original=grid.targets.geometryAt;let reads=0;
 grid.targets.geometryAt=function(i){reads++;return original.call(this,i);};
 try{const hit=index.hitTest(g.x+1,g.y,2);assert.equal(hit.source.pointIndex,n-1);assert.equal(hit.source.point.size,n+39);assert.ok(reads<=2);}finally{grid.targets.geometryAt=original;}
});
test('seeded resume metadata contains every qualifying interval and no stale ordinals',()=>{
 let seed=0xdea1;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
 for(let trial=0;trial<250;trial++){
  const g=i=>({kind:'point',x:i,y:i}),n=200,geometries=Array.from({length:n},(_,i)=>g(Math.floor(i/40)));
  let builder=new DuplicateRunBuilder();geometries.forEach((v,i)=>builder.add(i,v));const old=builder.finish(n);
  assert.deepEqual(old,referencePointRuns(geometries,0));
  const base=Math.floor(rand()*n),next=geometries.slice(base),firstChanged=rand()<.5,lastChanged=rand()<.5;
  if(firstChanged)next[0]=g(-1);if(lastChanged)next[next.length-1]=g(-2);
  builder=resumeDuplicateRuns(old,base,next.length,firstChanged,lastChanged,next.at(-1));
  for(let i=0;i<40;i++){const value=rand()<.9?next.at(-1):g(i+10);builder.add(base+next.length,value);next.push(value);}
  const runs=builder.finish(base+next.length);
  assert.deepEqual(runs,referencePointRuns(next,base));
 }
});

// These fixtures have point geometry with x=y=label. Reconstruct runs
// from the actual input labels, not from either production run builder
// or its previous metadata. The contract threshold is 32.
function referencePointRuns(points,base){
 const ranges=[];let start=0;
 for(let i=1;i<=points.length;i++){
  if(i<points.length&&points[i].x===points[start].x)continue;
  if(i-start>=32)ranges.push(base+start,base+i);
  if(i===points.length)return {ranges,tailStart:base+start};
  start=i;
 }
 return {ranges,tailStart:base};
}
function referenceSkip(ranges,id){
 for(let i=0;i<ranges.length;i+=2)if(ranges[i]<=id&&id<ranges[i+1])return id-ranges[i];
 return 0;
}
test('bulk duplicate resume exactly matches independent geometry runs at both boundaries',()=>{
 let seed=0x5ca92;const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
 const g=i=>({kind:'point',x:i,y:i});
 for(let trial=0;trial<180;trial++){
  const widths=Array.from({length:64},(_,i)=>trial===0?32:trial===1?40:1+Math.floor(rand()*96));
  const length=widths.reduce((sum,n)=>sum+n,0),origin=trial%3===0?0x100000000-length:trial*7;
  const builder=new DuplicateRunBuilder(),points=[];let end=origin;
  for(const [i,width] of widths.entries())for(let j=0;j<width;j++){const point=g(i);points.push(point);builder.add(end++,point);}
  const old=builder.finish(end),saved=referencePointRuns(points,origin);assert.deepEqual(old,saved);
  const removals=[0,1,7,8,31,32,length-1,...Array.from({length:8},()=>Math.floor(rand()*length))];
  for(const removed of removals)for(const firstChanged of [false,true])for(const lastChanged of [false,true]){
   const last=lastChanged?g(-1):g(63),base=origin+removed,retained=end-base;
   const actual=resumeDuplicateRuns(old,base,retained,firstChanged,lastChanged,last),expected=points.slice(removed);
   if(firstChanged&&retained>1)expected[0]=g(-3);
   expected[retained-1]=last;
   const tail=Math.min(40,0x100000000-end);
   for(let j=0;j<tail;j++){const next=j<35?last:g(-2);expected.push(next);actual.add(end+j,next);}
   assert.deepEqual(actual.finish(end+tail),referencePointRuns(expected,base));
  }
  assert.deepEqual(old,saved);
 }
});
test('bulk duplicate resume skips expired prefix without reading every interval',()=>{
 const groups=10000,width=40,end=groups*width,base=9500*width,values=[];
 for(let i=0;i<groups;i++)values.push(i*width,(i+1)*width);
 Object.freeze(values);let reads=0;
 const ranges=new Proxy(values,{get(target,key,receiver){if(typeof key==='string'&&/^\d+$/.test(key))reads++;return Reflect.get(target,key,receiver);}});
 const old={ranges,tailStart:end-width},last={kind:'point',x:0,y:0};
 const actual=resumeDuplicateRuns(old,base,end-base,false,false,last).finish(end);
 assert.deepEqual(actual.ranges,values.slice(9500*2));
 assert.ok(reads<1200,'expired intervals must not be copied or scanned: '+reads);
 assert.notEqual(actual.ranges,values);
});

test('query-local duplicate cursor preserves half-open intervals, gaps and arbitrary ordinal order',()=>{
 let seed=0x5ca83f;const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
 const cases=[[],[0,32],[0,32,64,96],[0,32,32,64],[0xffffffff-31,0x100000000]];
 for(let trial=0;trial<100;trial++){
  const ranges=[],groups=2+Math.floor(rand()*64);
  let end=trial%3===0?0xffffffff-20000:0;
  for(let k=0;k<groups;k++){const start=end+Math.floor(rand()*100);end=start+32+Math.floor(rand()*64);ranges.push(start,end);}
  cases.push(ranges);
 }
 for(const values of cases){
  const ranges=Object.freeze(values),skip=createDuplicateSkipper(ranges);
  const from=ranges[0]??0,end=ranges.at(-1)??0;
  const ids=[0,0xffffffff,0x100000000,...ranges.flatMap(v=>[v-1,v,v+1]),...Array.from({length:100},()=>Math.floor(from+rand()*(end-from+100)))];
  for(const order of [ids,ids.toSorted((a,b)=>a-b),ids.toSorted((a,b)=>b-a)])for(const id of order){const expected=referenceSkip(ranges,id);assert.equal(skip(id),expected);assert.equal(duplicateSkip(ranges,id),expected);}
 }
});
test('query-local duplicate cursor reuses both interval and gap bounds instead of searching each ordinal',()=>{
 const values=Object.freeze(Array.from({length:2000},(_,i)=>Math.floor(i/2)*128+(i%2?32:0)));
 let reads=0;
 const ranges=new Proxy(values,{get(target,key,receiver){if(typeof key==='string'&&/^\d+$/.test(key))reads++;return Reflect.get(target,key,receiver);}});
 const skip=createDuplicateSkipper(ranges);
 for(let id=127999;id>=0;id--)assert.equal(skip(id),id%128<32?id%128:0);
 assert.ok(reads<30000,'expected interval and gap locality: '+reads);
 // Separate query cursors have independent mutable locality hints.
 const a=createDuplicateSkipper(values),b=createDuplicateSkipper(values);
 for(let id=31;id>=0;id--){
  assert.equal(a(id),id);assert.equal(b(127999-id),0);
 }
});
