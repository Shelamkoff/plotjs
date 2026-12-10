import assert from 'node:assert/strict';
import test from 'node:test';
import {ColumnarData,RingBuffer} from '../dist/index.js';
import {indexTargets,indexStream} from '../dist/hit.js';
import {arrayHits} from '../dist/hit-storage.js';
import {buildDenseCell,DenseCells} from '../dist/hit-dense.js';
// Documented cell admission and per-index resource bounds, not implementation constants.
const MIN_CELL=4096,MAX_CELL=262144;

const M=Number.MAX_VALUE,pad=t=>t===0?0:t*(1+2**-20)+Number.MIN_VALUE;
const plot={x:0,y:0,width:256,height:256};
const cluster=i=>({kind:'point',x:200+(i%997)/100000,y:200+(i%991)/100000});
function makeRange(count,offset=0,observe=()=>{}){
 const raw=arrayHits(Array.from({length:count},(_,i)=>({source:{kind:'cartesian',seriesId:'a',pointIndex:i,point:{x:i+offset,y:0}},geometry:cluster(i+offset)})));
 return {...raw,geometryAt(i){observe();return raw.geometryAt(i);}};
}
function run(gs,tree,x,y,tolerance,base){
 let best=-1,nearest=tolerance;
 const visited=new Set();
 tree.visit(x,y,nearest,pad,ordinal=>{
  const i=ordinal-base;
  assert.ok(Number.isInteger(i)&&i>=0&&i<gs.length,'unexpected ordinal '+ordinal);
  assert.ok(!visited.has(i),'duplicate ordinal '+ordinal);
  visited.add(i);
  const g=gs[i],d=Math.hypot(x-g.x,y-g.y);
  if(d<nearest||d===nearest&&i>best){best=i;nearest=d;}
  return nearest;
 });
 return {best,nearest};
}
// Exhaustive mathematical reference, with selection and tie resolution
// independent of the tree's visitor and traversal order.
function pointOracle(gs,x,y,tolerance){
 const distances=gs.map(g=>Math.hypot(x-g.x,y-g.y));
 const minimum=Math.min(...distances);
 return minimum<=tolerance?{best:distances.lastIndexOf(minimum),nearest:minimum}:{best:-1,nearest:tolerance};
}
function literalHit(ordinal,offset,x,y){
 const geometry=cluster(ordinal);
 return {source:{kind:'cartesian',seriesId:'a',pointIndex:ordinal-offset,point:{x:ordinal,y:0}},
  geometry,distance:Math.hypot(x-geometry.x,y-geometry.y)};
}
test('dense point refinement preserves rounded distances and later ties at extreme scales',()=>{
 const count=MIN_CELL,base=0x100000000-count;
 let seed=0x5ca7a9;const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
 const ids=Uint32Array.from({length:count+2},(_,i)=>i===0||i===count+1?0:base+i-1),original=ids.slice();
 for(const exponent of [-1060,-1020,-400,0,400,900])for(const kind of ['cluster','line','random','duplicates']){
  const scale=2**exponent,gs=Array.from({length:count},(_,i)=>{
   const p=kind==='cluster'?cluster(i):kind==='line'?{x:i%997,y:0}:kind==='duplicates'?{x:i%7,y:i%11}:{x:rand()*128-64,y:rand()*128-64};
   return {kind:'point',x:p.x*scale,y:p.y*scale};
  });
  const tree=buildDenseCell(ids,1,count+1,base,{geometryAt:i=>gs[i]});
  assert.ok(tree);
  for(let t=0;t<64;t++){
   const p=gs[Math.floor(rand()*count)],x=t%3===0?p.x:(rand()*512-128)*scale,y=t%3===0?p.y:(rand()*512-128)*scale;
   // Cross every tolerance with exact-member and off-member queries.
   const tolerance=[0,Number.MIN_VALUE,scale,6*scale,40*scale,M][Math.floor(t/3)%6];
   assert.deepEqual(run(gs,tree,x,y,tolerance,base),pointOracle(gs,x,y,tolerance),kind+' '+exponent+' '+t);
  }
  assert.deepEqual(ids,original,'building and querying a tree must preserve its source bucket');
 }
});
test('refinement rejects unsupported or uniform cells, observes the two-scan threshold and caps attempts',()=>{
 const count=MIN_CELL,ids=Uint32Array.from({length:count},(_,i)=>i);
 const reader={geometryAt:cluster};
 const mixed={geometryAt:i=>i===count/2?{kind:'sector',x:200,y:200,innerRadius:0,outerRadius:1,startAngle:0,sweep:1}:cluster(i)};
 assert.equal(buildDenseCell(ids,0,count,0,mixed),undefined);
 assert.equal(buildDenseCell(ids,0,count,0,{geometryAt:()=>({kind:'point',x:1,y:1})}),undefined);
 let rejectedReads=0;
 const rejected={geometryAt(i){rejectedReads++;return cluster(i);}};
 const oversized=Uint32Array.from({length:MAX_CELL+1},(_,i)=>i);
 assert.equal(buildDenseCell(ids,0,count-1,0,rejected),undefined);
 assert.equal(buildDenseCell(oversized,0,MAX_CELL+1,0,rejected),undefined);
 assert.equal(rejectedReads,0,'out-of-policy buckets must be rejected before inspecting geometry');
 const cache=new DenseCells();
 cache.record(0,ids,0,count,0,reader);assert.equal(cache.get(0),undefined);
 cache.record(0,ids,0,count,0,reader);assert.ok(cache.get(0));
 let calls=0;const observed={geometryAt:i=>{calls++;return mixed.geometryAt(i);}};
 cache.record(1,ids,0,count,0,observed);cache.record(1,ids,0,count,0,observed);assert.equal(cache.get(1),undefined);
 const previous=calls;cache.record(1,ids,0,count,0,observed);assert.equal(calls,previous);
 for(const id of [2,3,4]){cache.record(id,ids,0,count,0,reader);cache.record(id,ids,0,count,0,reader);}
 assert.ok(cache.get(2));assert.ok(cache.get(3));assert.equal(cache.get(4),undefined);
});
test('packed and stream indexes refine only after repeated costly queries and preserve exact results',()=>{
 const count=16384,q=[190,190,M];
 for(const mode of ['ordinary','stream']){
  let reads=0;const range=makeRange(count,0,()=>reads++),source=new ColumnarData({x:new Float64Array(count),y:new Float64Array(count)});
  const expected=literalHit(0,0,q[0],q[1]);
  assert.deepEqual(indexTargets(range,plot,0).hitTest(...q),expected);
  const index=mode==='ordinary'?indexTargets(range,plot):indexStream('scatter',source,range,plot).index;
  reads=0;assert.deepEqual(index.hitTest(...q),expected);assert.equal(reads,count);
  reads=0;assert.deepEqual(index.hitTest(...q),expected);assert.ok(reads>=2*count);
  reads=0;assert.deepEqual(index.hitTest(...q),expected);assert.ok(reads<count/10,'refinement must skip most candidates');
  const scan=indexTargets(range,plot,0);
  // Row zero is the origin of the cluster; row 500 exactly matches
  // both .005 offsets. The independent enumeration of the far corner
  // fixture selects row 990, not necessarily the last row.
  for(const [x,y,t,ordinal] of [[200,200,0,0],[200.005,200.005,1,500],[.25,.25,M,0],[201,201,M,990]]){
   const wanted=literalHit(ordinal,0,x,y);
   assert.deepEqual(scan.hitTest(x,y,t),wanted);
   assert.deepEqual(index.hitTest(x,y,t),wanted);
  }
  assert.equal(index.hitTest(190,190,expected.distance*(1-2**-52)),undefined);
  assert.deepEqual(index.hitTest(190,190,expected.distance),expected);
 }
});
test('a warmed refinement belongs to its own FIFO index, not a later snapshot',()=>{
 const count=16384,q=[190,190,M],ring=new RingBuffer(count);
 ring.appendMany(Array.from({length:count},(_,i)=>({x:i,y:0})));
 const oldRange=makeRange(count),old=indexStream('scatter',ring.snapshot(),oldRange,plot);
 const expected=literalHit(0,0,q[0],q[1]);
 assert.deepEqual(indexTargets(oldRange,plot,0).hitTest(...q),expected);
 assert.deepEqual(old.index.hitTest(...q),expected);assert.deepEqual(old.index.hitTest(...q),expected);
 assert.deepEqual(old.index.hitTest(...q),expected);
 ring.append({x:count,y:0});
 let reads=0;const range=makeRange(count,1,()=>reads++),next=indexStream('scatter',ring.snapshot(),range,plot,old.stream);
 assert.equal(next.stream.base,1);
 // The old winner expired: absolute row 1 is now local row 0.
 const current=literalHit(1,1,q[0],q[1]);
 assert.deepEqual(indexTargets(range,plot,0).hitTest(...q),current);
 reads=0;assert.deepEqual(next.index.hitTest(...q),current);assert.equal(reads,count);
 assert.deepEqual(next.index.hitTest(...q),current);
 reads=0;assert.deepEqual(next.index.hitTest(...q),current);assert.ok(reads<count/10);
 assert.deepEqual(old.index.hitTest(...q),expected);
});
