import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildScene,buildRadialScene,ColumnarData,createChartEngine,createHitIndex} from '../dist/index.js';
import {buildPackedGrid,buildStreamBuckets,indexTargets} from '../dist/hit.js';
// Published internal resource policy (hit-cache-contract.md).
const GRID_BUDGET=16777216;
import {arrayHits} from '../dist/hit-storage.js';
const plot={x:10,y:20,width:128,height:128};
function target(i,geometry){return {source:{kind:'cartesian',seriesId:'a',pointIndex:i,point:{x:i,y:0}},geometry};}
function oracle(targets,p,x,y,tolerance){
 if(x<p.x||x>p.x+p.width||y<p.y||y>p.y+p.height)return undefined;
 let best,nearest=tolerance;
 for(const item of targets){
  const g=item.geometry;
  const l=g.kind==='rect'?g.x:g.x-(g.radius??0),r=g.kind==='rect'?g.x+g.width:g.x+(g.radius??0);
  const t=g.kind==='rect'?g.y:g.y-(g.radius??0),b=g.kind==='rect'?g.y+g.height:g.y+(g.radius??0);
  if(r<p.x||l>p.x+p.width||b<p.y||t>p.y+p.height)continue;
  const d=g.kind==='rect'?Math.hypot(x-Math.min(r,Math.max(l,x)),y-Math.min(b,Math.max(t,y))):Math.max(0,Math.hypot(x-g.x,y-g.y)-(g.radius??0));
  if(d<=nearest){nearest=d;best=item;}
 }
 return best?{...best,distance:nearest}:undefined;
}
test('packed grid preserves exact clipped memberships, spill, sorted ordinals and highest cell bits',()=>{
 const data=[
  target(0,{kind:'point',x:10,y:20}),
  target(1,{kind:'point',x:138,y:148}),
  target(2,{kind:'point',x:137.5,y:147.5}),
  target(3,{kind:'rect',x:10,y:20,width:7.5,height:7.5}),
  target(4,{kind:'rect',x:10,y:20,width:8,height:7.5}),
  target(5,{kind:'circle',x:9,y:20,radius:1}),
  target(6,{kind:'point',x:9,y:20}),
  target(7,{kind:'circle',x:138,y:148,radius:2}),
  target(8,{kind:'point',x:139,y:149}),
 ];
 let reads=0;const range={...arrayHits(data),geometryAt(i){reads++;return data[i].geometry;}};
 const {ids,offsets,hasMultiCell}=buildPackedGrid(range,plot,128);
 assert.equal(reads,data.length);
 // Independently enumerate the small fixture's literal cell memberships.
 // The 128px plot has unit cells; the last cell includes its far edge.
 const expectedCells=Array.from({length:128*128},()=>[]);
 function insert(x,y,id){expectedCells[y*128+x].push(id);}
 insert(0,0,0);insert(127,127,1);insert(127,127,2);
 for(let y=0;y<8;y++)for(let x=0;x<8;x++)insert(x,y,3);
 insert(0,0,5);insert(0,1,5);
 for(const y of [126,127])for(const x of [126,127])insert(x,y,7);
 const wantedOffsets=[0],wantedIds=[];
 for(const bucket of [...expectedCells,[4]]){
  wantedIds.push(...bucket);wantedOffsets.push(wantedIds.length);
 }
 assert.deepEqual(Array.from(ids),wantedIds);
 assert.deepEqual(Array.from(offsets),wantedOffsets);
 assert.equal(hasMultiCell,true);
 const streamed=buildStreamBuckets(arrayHits(data),plot,128);
 assert.deepEqual(Array.from(streamed.bins,bucket=>Array.from(bucket??[])),expectedCells);
 assert.deepEqual(Array.from(streamed.spill),[4]);
 assert.ok(ids instanceof Uint32Array);assert.ok(offsets instanceof Uint32Array);
 assert.equal(offsets.length,128*128+2);
 const cell=(x,y)=>Array.from(ids.subarray(offsets[y*128+x],offsets[y*128+x+1]));
 assert.deepEqual(cell(0,0),[0,3,5]);
 assert.deepEqual(cell(7,7),[3]);assert.deepEqual(cell(8,7),[]);
 assert.deepEqual(cell(127,127),[1,2,7]);
 assert.deepEqual(cell(126,126),[7]);
 assert.deepEqual(Array.from(ids.subarray(offsets[128*128])),[4]);
 assert.equal(buildPackedGrid({...range,length:2**32},plot,128),undefined);
 assert.equal(buildPackedGrid(range,plot,129),undefined);
 for(const n of [1,2,16,128]){
  const packed=buildPackedGrid(arrayHits([]),plot,n);assert.equal(packed.ids.length,0);assert.ok(packed.offsets.every(x=>x===0));
 }
});
test('dense zero-distance overlap needs only the latest candidate in each sorted bucket',()=>{
 for(const n of [8,4095,4096,50000])for(const shape of ['point','circle','rect','spill']){
  const g=shape==='point'?{kind:'point',x:74,y:84}:shape==='circle'?{kind:'circle',x:74,y:84,radius:3}:shape==='rect'?{kind:'rect',x:71,y:81,width:6,height:6}:{kind:'circle',x:74,y:84,radius:1000};
  const items=Array.from({length:n},(_,i)=>target(i,g));let reads=0;
  const range={...arrayHits(items),geometryAt(i){reads++;return items[i].geometry;}};
  const index=indexTargets(range,plot);reads=0;
  for(const tolerance of [0,6,Number.MAX_VALUE]){
   const result=index.hitTest(74,84,tolerance);
   assert.deepEqual(result,{...target(n-1,g),distance:0});
   assert.equal(reads,1);reads=0;
  }
 }
});
test('packed mixed geometry agrees exactly with independently clipped brute force at cell and plot boundaries',()=>{
 let seed=0x5ca1ab1e;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
 const items=Array.from({length:6500},(_,i)=>{
  const x=plot.x-32+Math.floor(random()*193),y=plot.y-32+Math.floor(random()*193);
  const g=i%3===0?{kind:'point',x,y}:i%3===1?{kind:'circle',x,y,radius:i%13===0?100:random()*8}:{kind:'rect',x,y,width:random()*25,height:random()*40};
  return target(i,g);
 });
 const index=indexTargets(arrayHits(items),plot);
 for(let i=0;i<300;i++){
  const x=plot.x+Math.floor(random()*129),y=plot.y+Math.floor(random()*129),tolerance=[0,0.5,6,32,Number.MAX_VALUE][i%5];
  assert.deepEqual(index.hitTest(x,y,tolerance),oracle(items,plot,x,y,tolerance));
 }
 for(const x of [plot.x-1,plot.x,plot.x+plot.width,plot.x+plot.width+1])for(const y of [plot.y-1,plot.y,plot.y+plot.height,plot.y+plot.height+1])assert.deepEqual(index.hitTest(x,y,Number.MAX_VALUE),oracle(items,plot,x,y,Number.MAX_VALUE));
 for(const q of [[NaN,0,1],[0,Infinity,1],[0,0,-1],[0,0,Infinity],[0,0,null],[0,0,'1']])
  assert.throws(()=>index.hitTest(...q),{name:'RangeError',message:'Invalid hit query'});
});
test('reverse scan honors later nonzero ties, across spill and the queried cells',()=>{
 const items=Array.from({length:5000},(_,i)=>target(i,{kind:'point',x:74+(i%2?1:-1),y:84}));
 const index=indexTargets(arrayHits(items),plot);
 assert.equal(index.hitTest(74,84,1).source.pointIndex,4999);assert.equal(index.hitTest(74,84,1).distance,1);
 assert.equal(index.hitTest(74,84,0.999),undefined);
 for(const reverse of [false,true]){
  const items=Array.from({length:5000},(_,i)=>target(i,{kind:'point',x:9,y:20}));
  const point=target(5000,{kind:'point',x:74,y:84});
  const disk=target(5001,{kind:'circle',x:74,y:84,radius:1000});
  items.push(...(reverse?[disk,point]:[point,disk]));
  assert.deepEqual(indexTargets(arrayHits(items),plot).hitTest(74,84,20),{...(reverse?point:disk),distance:0});
  // A different fixture has a strictly positive tie: the disk ends at
  // y=83 and the point is at x=75. Neither may be accepted below 1px.
  const positivePoint=target(5000,{kind:'point',x:75,y:84});
  const positiveSpill=target(5001,{kind:'circle',x:74,y:-17,radius:100});
  items.splice(-2,2,...(reverse?[positiveSpill,positivePoint]:[positivePoint,positiveSpill]));
  const range=arrayHits(items),index=indexTargets(range,plot);
  const packed=buildPackedGrid(range,plot,18);
  assert.deepEqual(Array.from(packed.ids.subarray(packed.offsets[18*18])),[reverse?5000:5001]);
  const wanted={...(reverse?positivePoint:positiveSpill),distance:1};
  for(const tolerance of [1,6,Number.MAX_VALUE])assert.deepEqual(index.hitTest(74,84,tolerance),wanted);
  assert.equal(index.hitTest(74,84,1-2**-53),undefined);
 }
});
test('packed grids preserve lazy native partitions, renderer failures and source order after updates',()=>{
 const rows=Array.from({length:5200},(_,i)=>({x:i%100,y:(i*17)%100,size:i%11}));
 const data=new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y),size:Float64Array.from(rows,p=>p.size)});
 const config=(series,extra={})=>({width:800,height:500,xAxis:{domain:[0,100]},yAxis:{domain:[0,100]},hitTesting:true,series,...extra});
 const a={id:'a',kind:'scatter',data},b={id:'b',kind:'bar',data,style:{barWidth:2}};
 let fail=false,renders=0,updates=0;
 const failure=Error('renderer refused candidate');
 const chart=createChartEngine(config([a,b]),{render(){renders++;if(fail)throw failure;},destroy(){}});
 chart.on('update',()=>updates++);
 const queries=[[400,230,6],[100,100,0],[600,300,Number.MAX_VALUE]],compare=(cfg)=>{
  const fresh=buildScene(cfg);
  for(const q of queries)assert.deepEqual(chart.hitTest(...q),oracle(fresh.hitTargets,fresh.plot,...q));
 };
 try{
  compare(config([a,b]));
  const frame=chart.getFrame(),prior=chart.getScene(),oldIndex=createHitIndex(prior);
  const oldHits=queries.map(q=>oracle(prior.hitTargets,prior.plot,...q));
  fail=true;
  assert.throws(()=>chart.update(config([b,a],{orientation:'horizontal'})),e=>e===failure);
  assert.equal(chart.getFrame(),frame);assert.deepEqual(chart.getScene(),prior);
  assert.deepEqual([renders,updates],[2,0]);
  compare(config([a,b]));
  fail=false;
  for(const cfg of [config([b,a]),config([a,b],{orientation:'horizontal'}),config([a,b],{hiddenIds:['a']})]){
   chart.update(cfg);compare(cfg);
   assert.deepEqual(queries.map(q=>oldIndex.hitTest(...q)),oldHits);
  }
  assert.deepEqual([renders,updates],[5,3]);
 }finally{chart.destroy();}
});
test('packed radial grids preserve angular containment and later slice at an exact boundary',()=>{
 const data=Array.from({length:4200},(_,i)=>({id:String(i),value:1}));
 const scene=buildRadialScene({width:600,height:600,kind:'donut',data,hitTesting:true,startAngle:0});
 const index=createHitIndex(scene),[cx,cy,r,R]=scene.marks[0].coordinates;
 assert.equal(index.hitTest(cx,cy,0),undefined);
 const mid=(r+R)/2;
 for(const i of [0,1,123,2000,4199]){
  const c=scene.marks[i].coordinates,a=c[4]+c[5]/2;
  const hit=index.hitTest(cx+mid*Math.cos(a),cy+mid*Math.sin(a),0);
  assert.equal(hit.source.datumIndex,i);assert.equal(hit.distance,0);
 }
 assert.equal(index.hitTest(cx+mid,cy,0).source.datumIndex,4199);
});

test('packed construction rejects excessive membership budgets before allocating ordinal storage; coarsened queries stay exact',()=>{
 const n=4200,items=Array.from({length:n},(_,i)=>target(i,{kind:'rect',x:10+(i*17%100),y:20+(i*31%100),width:7.5,height:7.5}));
 const range=arrayHits(items),limit=n*2;
 assert.equal(buildPackedGrid(range,plot,128,undefined,limit),undefined);
 assert.equal(buildStreamBuckets(range,plot,128,undefined,limit),undefined);
 assert.equal(buildPackedGrid({length:GRID_BUDGET+1},plot,128),undefined);
 const original=globalThis.Uint32Array,allocations=[];
 globalThis.Uint32Array=new Proxy(original,{construct(target,args){if(typeof args[0]==='number')allocations.push(args[0]);return Reflect.construct(target,args);}});
 let index;
 try{index=indexTargets(range,plot,limit);}finally{globalThis.Uint32Array=original;}
 assert.ok(allocations.includes(n));assert.ok(allocations.every(size=>size<=limit+1));
 assert.equal(allocations.filter(size=>size===n).length,1,'coverage scratch must be shared between retries');
 for(let i=0;i<80;i++){
  const q=[plot.x+(i*17%129),plot.y+(i*31%129),[0,1,6,100][i%4]];
  assert.deepEqual(index.hitTest(...q),oracle(items,plot,...q));
 }
});
test('exact scan fallback performs no construction reads or typed-buffer allocations and keeps clipping and ties',()=>{
 const items=[
  target(0,{kind:'rect',x:10,y:20,width:2,height:2}),
  target(1,{kind:'circle',x:74,y:84,radius:5}),
  target(2,{kind:'point',x:81,y:84}),
  target(3,{kind:'circle',x:89,y:84,radius:3}),
  target(4,{kind:'point',x:9,y:20}),
  target(5,{kind:'point',x:9,y:20}),
  target(6,{kind:'point',x:81,y:84})
 ];
 let reads=0;const range={...arrayHits(items),geometryAt(i){reads++;return items[i].geometry;}};
 const original=globalThis.Uint32Array;let allocations=0;
 globalThis.Uint32Array=new Proxy(original,{construct(target,args){allocations++;return Reflect.construct(target,args);}});
 try{
  const index=indexTargets(range,plot,items.length-1);
  assert.equal(reads,0);
  assert.throws(()=>index.hitTest(NaN,1),/Invalid hit query/);
  assert.equal(index.hitTest(9,20,100),undefined);assert.equal(reads,0);
  for(const q of [[10,20,0],[10,20,100],[74,84,0],[81,84,0],[85,84,5],[100,100,Number.MAX_VALUE],[138,148,1]]){
   assert.deepEqual(index.hitTest(...q),oracle(items,plot,...q));
  }
  assert.equal(allocations,0);
 }finally{globalThis.Uint32Array=original;}
});
test('invalid and outside-plot chart queries never construct a lazy hit grid',()=>{
 const data=new ColumnarData({x:Float64Array.from({length:5000},(_,i)=>i),y:new Float64Array(5000).fill(1)});
 const chart=createChartEngine({width:800,height:450,xAxis:{domain:[0,5000]},yAxis:{domain:[0,2]},hitTesting:true,series:[{id:'a',kind:'scatter',data}]},{render(){},destroy(){}});
 const original=globalThis.Uint32Array;let allocations=0;
 globalThis.Uint32Array=new Proxy(original,{construct(target,args){allocations++;return Reflect.construct(target,args);}});
 try{
  assert.throws(()=>chart.hitTest(NaN,20),/Invalid hit query/);
  assert.throws(()=>chart.hitTest(100,100,-1),/Invalid hit query/);
  assert.throws(()=>chart.hitTest(100,100,null),/Invalid hit query/);
  assert.equal(chart.hitTest(-1,20,Number.MAX_VALUE),undefined);
  assert.equal(allocations,0);
  chart.hitTest(300,200,6);assert.ok(allocations>0);
 }finally{globalThis.Uint32Array=original;chart.destroy();}
});
