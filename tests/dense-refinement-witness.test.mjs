import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RingBuffer} from '../dist/index.js';
import {buildDenseCell} from '../dist/hit-dense.js';
import {indexTargets,indexStream} from '../dist/hit.js';

const END=2**32,M=Number.MAX_VALUE;
const point=(x,y)=>({kind:'point',x,y});
const rect=(x,y,width,height)=>({kind:'rect',x,y,width,height});
const circle=(x,y,radius)=>({kind:'circle',x,y,radius});
const transpose=g=>g.kind==='rect'?{...g,x:g.y,y:g.x,width:g.height,height:g.width}:{...g,x:g.y,y:g.x};

function shape(i,count){
 if(i===1)return rect(20,-1,100,2);
 if(i===count-2)return rect(-64,-1,63,2);
 if(i===count-1)return point(1,0);
 if(i%2===0){const x=-(40+i%113);return rect(x,-1,-x-2,2);}
 return rect(2+i%13,-1,1+i%11,2);
}
test('dense refinement retains exact sparse absolute ordinals, extended bounds and positive ties on either split axis',()=>{
 const count=4096,base=END-2*count;
 const ids=Uint32Array.from({length:count+2},(_,i)=>i===0||i===count+1?0:base+2*i-1);
 const original=ids.slice();
 for(const horizontal of [false,true]){
  const members=Array.from({length:count},(_,i)=>horizontal?transpose(shape(i,count)):shape(i,count));
  const indexOf=ordinal=>{
   const index=(ordinal-base-1)/2;
   assert.ok(Number.isInteger(index)&&index>=0&&index<count,'nonmember absolute ordinal '+ordinal);
   return index;
  };
  const reader={geometryAt(local){return members[indexOf(base+local)];}};
  const tree=buildDenseCell(ids,1,count+1,base,reader);
  assert.ok(tree);assert.equal(tree.pointOnly,false);
  assert.deepEqual(ids,original,'partitioning may not mutate the source bucket');
  const all=new Set();
  tree.visit(0,0,M,d=>d,ordinal=>{
   indexOf(ordinal);assert.ok(!all.has(ordinal));all.add(ordinal);return M;
  });
  assert.equal(all.size,count);
  assert.deepEqual([...all].sort((a,b)=>a-b),Array.from(ids.slice(1,-1)));
  function query(x,tolerance,wanted,maxVisits=count){
   // Every rectangle contains the perpendicular coordinate zero,
   // so each exact distance is a one-dimensional interval gap.
   // Integral or half-integral endpoints need no rounding padding.
   const exactDistance=g=>{
    const start=horizontal?g.y:g.x,end=start+(g.kind==='rect'?(horizontal?g.height:g.width):0);
    return x<start?start-x:x>end?x-end:0;
   };
   let oracle=-1,expected=tolerance;
   for(const [i,g] of members.entries()){
    const d=exactDistance(g);if(d<=expected){oracle=i;expected=d;}
   }
   assert.equal(oracle,wanted,'independent fixture witness');
   let best=-1,nearest=tolerance,visits=0;
   const seen=new Set(),[qx,qy]=horizontal?[0,x]:[x,0];
   tree.visit(qx,qy,tolerance,d=>d,ordinal=>{
    const i=indexOf(ordinal);assert.ok(!seen.has(ordinal));seen.add(ordinal);visits++;
    const d=exactDistance(members[i]);
    if(d<nearest||d===nearest&&i>best){best=i;nearest=d;}
    return nearest;
   });
   assert.deepEqual([best,nearest],[oracle,expected],JSON.stringify({horizontal,x,tolerance}));
   assert.ok(visits<=maxVisits,'failed to prune distant bounds: '+visits);
  }
  query(0,1,count-1); // Equal lower bounds; later positive-distance hit.
  query(0,.5,-1);
  query(-1,0,count-2); // Right edge of a rectangle far from its origin.
  query(120,0,1); // Extended bound must follow its ID during partition.
  query(120,M,1,512); // Tighten the search after the exact incumbent.
  assert.deepEqual(ids,original);
 }
});

const count=16384,plot={x:0,y:0,width:256,height:256};
function fixtureGeometry(id){
 if(id%count===count-1)return circle(197,196,1);
 if(id%2===0){const x=193+(id%31)/64;return rect(x,195,196-x,2);}
 return rect(196,195,1+(id%31)/64,2);
}
function range(offset){
 let reads=0;
 const geometries=Array.from({length:count},(_,i)=>fixtureGeometry(i+offset));
 function at(i){
  assert.ok(Number.isInteger(i)&&i>=0&&i<count,'unexpected local ordinal '+i);
  return {source:{kind:'cartesian',seriesId:'a',pointIndex:i,point:{x:i+offset,y:0}},geometry:geometries[i]};
 }
 return {length:count,rowAt:i=>i,rowRank:i=>i,at,geometryAt(i){reads++;return at(i).geometry;},
  get reads(){return reads;},reset(){reads=0;}};
}
function literalHit(id,offset,distance){
 return {source:{kind:'cartesian',seriesId:'a',pointIndex:id-offset,point:{x:id,y:0}},
  geometry:fixtureGeometry(id),distance};
}
function warm(index,items,offset){
 // All shapes lie within one 8px cell. No duplicate-run or spill
 // admission can hide an incorrect dense-tree query. The warm query
 // has a positive distance of exactly two for every rectangle.
 const latest=offset+count-1,lastRect=latest%count===count-1?latest-1:latest;
 const expected=literalHit(lastRect,offset,2);
 items.reset();assert.deepEqual(index.hitTest(196,193,M),expected);assert.equal(items.reads,count);
 items.reset();assert.deepEqual(index.hitTest(196,193,M),expected);
 assert.ok(items.reads>=2*count,'second costly query must construct a refinement');
}
function verify(index,items,offset){
 const latest=offset+count-1,lastRect=latest%count===count-1?latest-1:latest;
 const left=latest-latest%62;
 assert.ok(left>=offset);
 items.reset();assert.deepEqual(index.hitTest(192,196,1),literalHit(left,offset,1));
 assert.ok(items.reads<count/3,'warm tree must prune strictly farther subtrees');
 assert.equal(index.hitTest(192,196,1-2**-53),undefined);
 assert.deepEqual(index.hitTest(196,193,2),literalHit(lastRect,offset,2));
 assert.equal(index.hitTest(196,193,2-2**-52),undefined);
 // Both branches contain the query. A zero incumbent cannot skip
 // the later-painted exact tie in a different subtree.
 for(const tolerance of [0,1,M])assert.deepEqual(index.hitTest(196,196,tolerance),literalHit(latest,offset,0));
 assert.equal(index.hitTest(-1,196,M),undefined);
}
test('warmed packed and FIFO refinements preserve later zero-distance ties and current source provenance',()=>{
 const raw=range(0),ordinary=indexTargets(raw,plot);
 warm(ordinary,raw,0);verify(ordinary,raw,0);
 for(const snapshotStorage of ['contiguous','segmented']){
  const ring=new RingBuffer(count,{snapshotStorage});
  ring.appendMany(Array.from({length:count},(_,i)=>({x:i,y:0})));
  const prior=range(0),old=indexStream('scatter',ring.snapshot(),prior,plot);
  assert.ok(old.stream);assert.equal(old.stream.n,32);assert.equal(old.stream.spill.length,0);
  assert.equal(old.stream.memberships,count);assert.equal(old.stream.hasMultiCell,false);
  assert.deepEqual(old.stream.duplicates.ranges,[]);
  warm(old.index,prior,0);verify(old.index,prior,0);
  ring.append({x:count,y:0});
  const next=range(1),current=indexStream('scatter',ring.snapshot(),next,plot,old.stream);
  assert.ok(current.stream);assert.equal(current.stream.base,1);
  warm(current.index,next,1);verify(current.index,next,1);
  verify(old.index,prior,0);
 }
});
