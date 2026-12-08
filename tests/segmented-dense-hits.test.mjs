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
function verify(range,rows){
 const expected=visible(rows);
 assert.equal(range.length,expected.length);
 for(let i=0;i<expected.length;i++){
  assert.equal(range.rowAt(i),expected[i]);
  assert.deepEqual(range.at(i).source,{kind:'cartesian',seriesId:'a',pointIndex:expected[i],point:rows[expected[i]]});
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
    const stopped=[];
    withoutScalar(()=>visitSegmentedRowIndices(data,start,end,i=>{stopped.push(i);return stopped.length<3;}));
    assert.deepEqual(stopped,indices.slice(0,3));
   }
  }
  for(const [a,b] of [[-1,0],[0,n+1],[2,1],[.5,1],[0,NaN]])assert.throws(()=>visitSegmentedRowIndices(data,a,b,()=>{}),RangeError);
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
  for(const batch of [1,31,1030,17,2000,11]){
   const tail=Array.from({length:batch},(_,i)=>row(cursor+i,pattern==='sparse'?'sparse':'dense'));cursor+=batch;
   ring.appendMany(tail);const data=ring.snapshot(),nextRows=rows.concat(tail).slice(-n),nextMark=markFor(nextRows,kind);
   const next=withoutScalar(()=>advance(source,data,'a',nextMark,prior));
   assert.ok(next instanceof Mask);
   verify(next,nextRows);verify(prior,rows);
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
