import assert from 'node:assert/strict';
import test from 'node:test';
import {ColumnarData,RingBuffer} from '../dist/index.js';
import {indexTargets,indexStream} from '../dist/hit.js';
import {arrayHits} from '../dist/hit-storage.js';
import {buildDenseCell,DenseCells,DENSE_CELL_MIN,DENSE_CELL_MAX} from '../dist/hit-dense.js';

const M=Number.MAX_VALUE,pad=t=>t===0?0:t*(1+2**-20)+Number.MIN_VALUE;
const plot={x:0,y:0,width:256,height:256};
const cluster=i=>({kind:'point',x:200+(i%997)/100000,y:200+(i%991)/100000});
function makeRange(count,offset=0,observe=()=>{}){
 const raw=arrayHits(Array.from({length:count},(_,i)=>({source:{kind:'cartesian',seriesId:'a',pointIndex:i,point:{x:i+offset,y:0}},geometry:cluster(i+offset)})));
 return {...raw,geometryAt(i){observe();return raw.geometryAt(i);}};
}
function run(gs,tree,x,y,tolerance,base){
 let best=-1,nearest=tolerance;
 function consider(ordinal){
  const i=ordinal-base,g=gs[i],d=Math.hypot(x-g.x,y-g.y);
  if(d<nearest||d===nearest&&i>best){best=i;nearest=d;}
  return nearest;
 }
 if(tree)tree.visit(x,y,nearest,pad,consider);
 else for(let i=gs.length-1;i>=0;i--){consider(i+base);if(best>=0&&nearest===0)break;}
 return {best,nearest};
}
test('dense point refinement preserves rounded distances and later ties at extreme scales',()=>{
 const count=DENSE_CELL_MIN,base=0x100000000-count;
 let seed=0x5ca7a9;const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
 const ids=Uint32Array.from({length:count+2},(_,i)=>i===0||i===count+1?0:base+i-1);
 for(const exponent of [-1060,-1020,-400,0,400,900])for(const kind of ['cluster','line','random','duplicates']){
  const scale=2**exponent,gs=Array.from({length:count},(_,i)=>{
   const p=kind==='cluster'?cluster(i):kind==='line'?{x:i%997,y:0}:kind==='duplicates'?{x:i%7,y:i%11}:{x:rand()*128-64,y:rand()*128-64};
   return {kind:'point',x:p.x*scale,y:p.y*scale};
  });
  const tree=buildDenseCell(ids,1,count+1,base,{geometryAt:i=>gs[i]});
  assert.ok(tree);
  for(let t=0;t<64;t++){
   const p=gs[Math.floor(rand()*count)],x=t%3===0?p.x:(rand()*512-128)*scale,y=t%3===0?p.y:(rand()*512-128)*scale;
   const tolerance=[0,Number.MIN_VALUE,scale,6*scale,40*scale,M][t%6];
   assert.deepEqual(run(gs,tree,x,y,tolerance,base),run(gs,null,x,y,tolerance,base),kind+' '+exponent+' '+t);
  }
 }
});
test('refinement rejects unsupported or uniform cells, observes the two-scan threshold and caps attempts',()=>{
 const count=DENSE_CELL_MIN,ids=Uint32Array.from({length:count},(_,i)=>i);
 const reader={geometryAt:cluster};
 const mixed={geometryAt:i=>i===count/2?{kind:'sector',x:200,y:200,innerRadius:0,outerRadius:1,startAngle:0,sweep:1}:cluster(i)};
 assert.equal(buildDenseCell(ids,0,count,0,mixed),undefined);
 assert.equal(buildDenseCell(ids,0,count,0,{geometryAt:()=>({kind:'point',x:1,y:1})}),undefined);
 assert.equal(buildDenseCell(ids,0,count-1,0,reader),undefined);
 assert.equal(buildDenseCell(ids,0,DENSE_CELL_MAX+1,0,reader),undefined);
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
  const expected=indexTargets(range,plot,0).hitTest(...q);
  const index=mode==='ordinary'?indexTargets(range,plot):indexStream('scatter',source,range,plot).index;
  reads=0;assert.deepEqual(index.hitTest(...q),expected);assert.equal(reads,count);
  reads=0;assert.deepEqual(index.hitTest(...q),expected);assert.ok(reads>=2*count);
  reads=0;assert.deepEqual(index.hitTest(...q),expected);assert.ok(reads<count/10,'refinement must skip most candidates');
  const scan=indexTargets(range,plot,0);
  for(const query of [[200,200,0],[200.005,200.005,1],[.25,.25,M],[201,201,M]])assert.deepEqual(index.hitTest(...query),scan.hitTest(...query));
 }
});
test('a warmed refinement belongs to its own FIFO index, not a later snapshot',()=>{
 const count=16384,q=[190,190,M],ring=new RingBuffer(count);
 ring.appendMany(Array.from({length:count},(_,i)=>({x:i,y:0})));
 const oldRange=makeRange(count),old=indexStream('scatter',ring.snapshot(),oldRange,plot);
 const expected=indexTargets(oldRange,plot,0).hitTest(...q);
 old.index.hitTest(...q);old.index.hitTest(...q);
 assert.deepEqual(old.index.hitTest(...q),expected);
 ring.append({x:count,y:0});
 let reads=0;const range=makeRange(count,1,()=>reads++),next=indexStream('scatter',ring.snapshot(),range,plot,old.stream);
 assert.equal(next.stream.base,1);
 const current=indexTargets(range,plot,0).hitTest(...q);
 reads=0;assert.deepEqual(next.index.hitTest(...q),current);assert.equal(reads,count);
 next.index.hitTest(...q);
 reads=0;assert.deepEqual(next.index.hitTest(...q),current);assert.ok(reads<count/10);
 assert.deepEqual(old.index.hitTest(...q),expected);
});
