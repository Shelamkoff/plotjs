import test from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,createRegistry,buildScene,createHitIndex} from '../dist/index.js';
import {columnarSummary,visitSegmentedRowIndices} from '../dist/data.js';
import {visitSegmentedVisibleIndices} from '../dist/ring-segments.js';
import {advanceBarHits,advanceScatterHits,barHits,scatterHits,MaskedBarHitRange,MaskedScatterHitRange} from '../dist/hit-storage.js';
import {RowMask,collectRowSelection} from '../dist/row-mask.js';
import {buildCachedScene} from '../dist/scene.js';
import {carryStreamGrids,createCachedHitIndex} from '../dist/hit.js';

function withoutScalar(fn){
 const original={};
 try{
  for(const name of ['xAt','yAt','sizeAt','at']){
   original[name]=ColumnarData.prototype[name];
   ColumnarData.prototype[name]=()=>{throw Error('Unexpected scalar membership read: '+name);};
  }
  return fn();
 }finally{for(const name of Object.keys(original))ColumnarData.prototype[name]=original[name];}
}
const visible=rows=>rows.flatMap((p,i)=>p.y===null?[]:[i]);
const row=(i,pattern='dense')=>({x:i,y:pattern==='full'?i%31:pattern==='sparse'?i%107===0?i%31:null:i%7<3?null:i%2?-0:i%31,size:i%13});
function markFor(rows,kind){
 const coordinates=Float64Array.from(rows.flatMap(p=>p.y===null?[]:kind==='bar'?[p.x,p.y,2,1]:[p.x,p.y]));
 return kind==='bar'?{type:'rects',coordinates,color:'red'}:{type:'dots',coordinates,color:'red',radius:2};
}
function verify(range,rows,kind){
 const expected=visible(rows);
 assert.equal(range.length,expected.length);
 // Alternate from both ends to exercise out-of-order access, not
 // only a sequential cursor. Check exact geometry and full provenance.
 for(let j=0;j<expected.length;j++){
  const i=j%2===0?j/2:expected.length-1-(j-1)/2;
  const pointIndex=expected[i],point=rows[pointIndex],{x,y}=point;
  const geometry=kind==='bar'?{kind:'rect',x,y,width:2,height:1}:{kind:'circle',x,y,radius:2};
  assert.equal(range.rowAt(i),pointIndex);
  assert.deepEqual(range.geometryAt(i),geometry);
  const hit=range.at(i);
  assert.deepEqual(hit,{source:{kind:'cartesian',seriesId:'a',pointIndex,point},geometry});
  for(const value of [hit,hit.source,hit.source.point,hit.geometry])assert.ok(Object.isFrozen(value));
 }
 let rank=0;
 for(let i=0;i<=rows.length;i++){
  assert.equal(range.rowRank(i),rank);
  if(expected[rank]===i)rank++;
 }
}
test('Y-only segmented membership visits exact logical indices across physical boundaries and wraps',()=>{
 const n=2051,ring=new RingBuffer(n,{snapshotStorage:'segmented'});
 const rows=Array.from({length:n+1027},(_,i)=>row(i));
 ring.appendMany(rows.slice(0,n));const old=ring.snapshot();
 ring.appendMany(rows.slice(n));const current=ring.snapshot();
 for(const [data,expected] of [[old,rows.slice(0,n)],[current,rows.slice(-n)]]){
  for(const start of [0,1,1023,1024,1025,n]){
   for(const end of [start,Math.min(start+2,n),Math.min(start+1031,n),n]){
    const indices=visible(expected).filter(i=>i>=start&&i<end),actual=[];
    assert.equal(withoutScalar(()=>visitSegmentedRowIndices(data,start,end,i=>{actual.push(i);})),true);
    assert.deepEqual(actual,indices);
    for(const limit of [1,3,indices.length+1]){
     const stopped=[];
     assert.equal(withoutScalar(()=>visitSegmentedRowIndices(data,start,end,i=>{stopped.push(i);return stopped.length<limit;})),true);
     assert.deepEqual(stopped,indices.slice(0,limit));
    }
    const failure=Error('visitor refused a row'),attempted=[];
    if(indices.length){
     assert.throws(()=>withoutScalar(()=>visitSegmentedRowIndices(data,start,end,i=>{attempted.push(i);throw failure;})),e=>e===failure);
     assert.deepEqual(attempted,[indices[0]]);
     const retry=[];
     assert.equal(withoutScalar(()=>visitSegmentedRowIndices(data,start,end,i=>{retry.push(i);})),true);
     assert.deepEqual(retry,indices);
    }
   }
  }
  for(const [a,b] of [[-1,0],[0,n+1],[2,1],[.5,1],[0,NaN],[0,Infinity],[Number.MAX_SAFE_INTEGER+1,Number.MAX_SAFE_INTEGER+1]]){
   let callbacks=0;
   assert.throws(()=>visitSegmentedRowIndices(data,a,b,()=>{callbacks++;}),{name:'RangeError',message:'Invalid segmented index interval'});
   assert.equal(callbacks,0);
  }
 }
 const contiguous=new ColumnarData({x:Float64Array.of(1),y:Float64Array.of(2)});
 assert.equal(visitSegmentedRowIndices(contiguous,0,1,()=>{throw Error('Unexpected callback');}),false);
 const invalid={capacity:1024,start:1,length:1024,shift:10,mask:1023,blocks:[{x:Float64Array.of(1),y:Float64Array.of(2),size:Float64Array.of(3)}]};
 assert.throws(()=>visitSegmentedVisibleIndices(invalid,0,1,()=>{}),/Invalid segmented index extent/);
});
test('dense and sparse native hit masks and bounded run transitions avoid scalar tail reads',()=>{
 for(const kind of ['scatter','bar'])for(const pattern of ['full','dense','sparse']){
  const n=4099,ring=new RingBuffer(n,{snapshotStorage:'segmented'});
  let rows=Array.from({length:3100},(_,i)=>row(i,pattern)),cursor=rows.length;
  ring.appendMany(rows);let source=ring.snapshot(),mark=markFor(rows,kind);
  const Mask=kind==='bar'?MaskedBarHitRange:MaskedScatterHitRange,advance=kind==='bar'?advanceBarHits:advanceScatterHits,runHits=kind==='bar'?barHits:scatterHits;
  const initial=visible(rows);
  let prior=pattern==='full'?runHits(source,'a',columnarSummary(source).runs,[mark]):new Mask(source,'a',mark,collectRowSelection(source.length,initial.length,add=>initial.forEach(add)));
  if(pattern!=='full')assert.equal(prior.mask instanceof RowMask,pattern==='dense');
  verify(prior,rows,kind);
  for(const batch of [1,31,1030,17,2000,11]){
   const tail=Array.from({length:batch},(_,i)=>row(cursor+i,pattern==='sparse'?'sparse':'dense'));cursor+=batch;
   ring.appendMany(tail);const data=ring.snapshot(),nextRows=rows.concat(tail).slice(-n),nextMark=markFor(nextRows,kind);
   const next=withoutScalar(()=>advance(source,data,'a',nextMark,prior));
   assert.ok(next instanceof Mask);
   verify(next,nextRows,kind);verify(prior,rows,kind);
   source=data;rows=nextRows;mark=nextMark;prior=next;
  }
 }
});
test('segmented Scatter and Bar preserve streamed grid parity and previous query indices across gap transitions',()=>{
 const n=4099;
 for(const layout of ['scatter','overlay','grouped','stacked'])for(const orientation of ['vertical','horizontal']){
  const ring=new RingBuffer(n,{snapshotStorage:'segmented'});
  let rows=Array.from({length:n},(_,i)=>row(i,'full')),cursor=n;
  ring.appendMany(rows);
  const cfg=data=>({width:800,height:450,xAxis:{domain:[0,20000]},yAxis:{domain:[0,40]},orientation,barLayout:layout==='scatter'?'overlay':layout,hitTesting:true,series:[{id:'a',kind:layout==='scatter'?'scatter':'bar',data,style:{radius:2,barWidth:2}}]});
  const registry=createRegistry(),cache=new WeakMap();
  let current=buildCachedScene(cfg(ring.snapshot()),registry);
  for(const [batch,pattern] of [[1024,'dense'],[31,'dense'],[17,'sparse'],[n-32,'full']]){
   const old=current,oldIndex=createCachedHitIndex(old,cache),oldScene=buildScene(cfg(rows));
   const tail=Array.from({length:batch},(_,i)=>row(cursor+i,pattern));cursor+=batch;
   ring.appendMany(tail);rows=rows.concat(tail).slice(-n);
   current=buildCachedScene(cfg(ring.snapshot()),registry,old);carryStreamGrids(old,current,cache);
   const fresh=buildScene(cfg(rows)),index=createCachedHitIndex(current,cache),oracle=createHitIndex(fresh),oldOracle=createHitIndex(oldScene),p=fresh.plot;
   assert.deepEqual(current.scene,fresh);assert.deepEqual(old.scene,oldScene);
   for(const q of [[p.x,p.y,0],[p.x+p.width*.42,p.y+p.height*.64,6],[p.x+p.width/2,p.y+p.height/2,Number.MAX_VALUE]]){
    assert.deepEqual(index.hitTest(...q),oracle.hitTest(...q));
    assert.deepEqual(oldIndex.hitTest(...q),oldOracle.hitTest(...q));
   }
  }
 }
});

test('fragmented native scatter and bar picks preserve independently projected geometry through segmented FIFO updates',()=>{
 const n=2051,insets={left:64,right:64,top:64,bottom:64};
 const point=i=>({x:i,y:i%7<3?null:i%2?-0:i%31,size:i%13});
 const all=Array.from({length:n+1061},(_,i)=>point(i));
 for(const layout of ['scatter','overlay','grouped','stacked'])for(const orientation of ['vertical','horizontal']){
  const horizontal=orientation==='horizontal',scatter=layout==='scatter';
  const cfg=data=>({width:1152,height:1152,insets,orientation,hitTesting:true,
   barLayout:scatter?'overlay':layout,xAxis:{domain:[0,8192],viewport:[0,8192]},yAxis:{domain:[-32,32],viewport:[-32,32]},
   series:[{id:'a',kind:scatter?'scatter':'bar',data,style:{radius:1/32,barWidth:1/16},...(!scatter?{baseline:0}:{})}]});
  // Fixed dyadic projections: category slots are 1/8px apart.
  // Nonoverlapping marks make zero-tolerance expected hits unambiguous.
  function expected(rows){
   const hits=[];
   for(const [pointIndex,p] of rows.entries()){
    if(p.y===null)continue;
    const category=64+p.x/8,value=horizontal?576+16*p.y:576-16*p.y;
    const geometry=scatter?
     {kind:'circle',x:horizontal?value:category,y:horizontal?category:value,radius:1/32}:
     horizontal?{kind:'rect',x:Math.min(576,value),y:category-1/32,width:Math.abs(value-576),height:1/16}:
     {kind:'rect',x:category-1/32,y:Math.min(576,value),width:1/16,height:Math.abs(value-576)};
    hits.push({source:{kind:'cartesian',seriesId:'a',pointIndex,point:p},geometry});
   }
   return hits;
  }
  function verifyFrame(scene,index,rows){
   assert.deepEqual(scene.plot,{x:64,y:64,width:1024,height:1024});
   const hits=expected(rows);
   assert.deepEqual(scene.hitTargets,hits);
   for(const hit of [hits[0],hits[Math.floor(hits.length/2)],hits.at(-1)]){
    const g=hit.geometry,x=scatter?g.x:g.x+g.width/2,y=scatter?g.y:g.y+g.height/2;
    assert.deepEqual(index.hitTest(x,y,0),{...hit,distance:0});
   }
   const missing=rows.find(p=>p.y===null),category=64+missing.x/8;
   assert.equal(index.hitTest(horizontal?576:category,horizontal?category:576,0),undefined);
   assert.equal(index.hitTest(63,576,Number.MAX_VALUE),undefined);
   return hits;
  }
  const ring=new RingBuffer(n,{snapshotStorage:'segmented'}),registry=createRegistry(),cache=new WeakMap();
  ring.appendMany(all.slice(0,n));
  let rows=all.slice(0,n),current=buildCachedScene(cfg(ring.snapshot()),registry),index=createCachedHitIndex(current,cache);
  verifyFrame(current.scene,index,rows);
  for(const end of [n+31,n+1061]){
   const old=current,oldIndex=index,oldRows=rows;
   const start=oldRows.at(-1).x+1;
   ring.appendMany(all.slice(start,end));rows=all.slice(end-n,end);
   current=buildCachedScene(cfg(ring.snapshot()),registry,old);carryStreamGrids(old,current,cache);
   index=createCachedHitIndex(current,cache);
   verifyFrame(current.scene,index,rows);verifyFrame(old.scene,oldIndex,oldRows);
   const expired=expected(oldRows)[0],g=expired.geometry;
   const x=scatter?g.x:g.x+g.width/2,y=scatter?g.y:g.y+g.height/2;
   assert.deepEqual(oldIndex.hitTest(x,y,0),{...expired,distance:0});
   assert.equal(index.hitTest(x,y,0),undefined,'evicted source row may not remain pickable');
  }
 }
});
