import assert from 'node:assert/strict';
import test from 'node:test';
import {ColumnarData,RingBuffer} from '../dist/index.js';
import {indexTargets,indexStream,preferDirectScan} from '../dist/hit.js';
import {arrayHits} from '../dist/hit-storage.js';

const M=Number.MAX_VALUE,plot={x:0,y:0,width:256,height:256};
const q=[190,190,M];
const target=(g,i,offset=0)=>({geometry:g,source:{kind:'cartesian',seriesId:'a',pointIndex:i,point:{x:i+offset,y:0}}});
const disk=i=>i%19===0?{kind:'point',x:-1000,y:-1000}:{kind:'circle',x:200+(i%997)/100000,y:200+(i%991)/100000,radius:1+i%7};
function rangeOf(count,offset=0,make=disk){
 return arrayHits(Array.from({length:count},(_,i)=>target(make(i+offset),i,offset)));
}
function observeQuery(index,query,reads){
 const Original=globalThis.Uint32Array,add=Set.prototype.add;
 let stamps=0,sets=0,result;
 globalThis.Uint32Array=new Proxy(Original,{construct(target,args){stamps++;return Reflect.construct(target,args,target);}});
 Set.prototype.add=function(v){sets++;return add.call(this,v);};
 reads.length=0;
 try{result=index.hitTest(...query);}
 finally{globalThis.Uint32Array=Original;Set.prototype.add=add;}
 return {result,stamps,sets,reads:[...reads]};
}
test('overlap cost estimate counts only remaining unrefined cells and respects threshold',()=>{
 const n=2,length=4096,sizes=[length,length,length,length];
 let reads=0;
 const sizeAt=id=>{reads++;return sizes[id];};
 assert.equal(preferDirectScan(length,n,0,1,0,1,0,sizeAt),true);
 assert.equal(reads,3);
 assert.equal(preferDirectScan(length,n,0,1,0,1,0,sizeAt,id=>id===3),false);
 assert.equal(preferDirectScan(length,n,0,1,0,0,0,sizeAt),false);
 assert.equal(preferDirectScan(length,n,0,1,0,1,0,id=>id===0?length*10:1),false);
});
test('wide replicated grids choose one reverse scan without query deduplication allocations',()=>{
 const count=16384,raw=rangeOf(count),source=new ColumnarData({x:new Float64Array(count),y:new Float64Array(count)}),expected=indexTargets(raw,plot,0).hitTest(...q);
 const order=Array.from({length:count},(_,i)=>count-1-i);
 for(const mode of ['ordinary','stream']){
  const reads=[],range={...raw,geometryAt(i){reads.push(i);return raw.geometryAt(i);}};
  const stream=mode==='stream'?indexStream('scatter',source,range,plot):undefined,index=stream?.index??indexTargets(range,plot);
  if(stream)assert.ok(stream.stream.memberships>=3*count);
  for(let t=0;t<3;t++){
   const actual=observeQuery(index,q,reads);
   assert.deepEqual(actual.result,expected);
   assert.deepEqual(actual.reads,order,'direct scan must visit each source row once in reverse');
   assert.equal(actual.stamps,0);assert.equal(actual.sets,0);
  }
  // An empty local query and an immediate zero-distance incumbent must
  // not trigger the full scan even on a highly replicated grid.
  const miss=observeQuery(index,[190,190,.25],reads);
  assert.equal(miss.result,undefined);assert.equal(miss.reads.length,0);
  const local=observeQuery(index,[200,200,M],reads);
  assert.deepEqual(local.result,indexTargets(raw,plot,0).hitTest(200,200,M));
  assert.ok(local.reads.length<10);
 }
});
test('high replication does not disable long duplicate-run skipping',()=>{
 const count=16384,g={kind:'circle',x:200,y:200,radius:6},raw=rangeOf(count,0,()=>g),source=new ColumnarData({x:new Float64Array(count),y:new Float64Array(count)});
 for(const mode of ['ordinary','stream']){
  let reads=0;const range={...raw,geometryAt(i){reads++;return raw.geometryAt(i);}};
  const index=mode==='ordinary'?indexTargets(range,plot):indexStream('scatter',source,range,plot).index;
  reads=0;assert.deepEqual(index.hitTest(...q),indexTargets(raw,plot,0).hitTest(...q));
  assert.ok(reads<=2,'equal geometry must keep its indexed run');
 }
});
test('direct fallback excludes clipped later targets, preserves spill incumbents and exact ties',()=>{
 const count=16384,make=i=>i===count-1?{kind:'point',x:-.01,y:0}:i===count-2?{kind:'circle',x:200,y:200,radius:100}:i%19===0?{kind:'point',x:-1000,y:-1000}:{kind:'circle',x:200+(i%997)/100000,y:200+(i%991)/100000,radius:1+i%7};
 const raw=rangeOf(count,0,make),source=new ColumnarData({x:new Float64Array(count),y:new Float64Array(count)}),scan=indexTargets(raw,plot,0);
 // Test clipping independently of the scalar oracle. The outside
 // point is closer than every admitted target but may never win.
 const expected=scan.hitTest(0,0,M);
 assert.equal(expected.source.pointIndex,count-2);
 const stream=indexStream('scatter',source,raw,plot);
 assert.ok(stream.stream.spill.length>0);
 for(const index of [indexTargets(raw,plot),stream.index]){
  for(const query of [[0,0,M],[190,190,M],[200,200,0],[0,0,.01],[190,190,20],[256,256,M]])assert.deepEqual(index.hitTest(...query),scan.hitTest(...query));
  assert.equal(index.hitTest(0,0,.01),undefined);
 }
 const tieItems=[target({kind:'point',x:1,y:0},0),target({kind:'point',x:0,y:1},1),target({kind:'point',x:-.1,y:0},2)];
 assert.equal(indexTargets(arrayHits(tieItems),plot,0).hitTest(0,0,1).source.pointIndex,1);
});
test('replicated FIFO fallback uses current logical rows and leaves earlier indices intact',()=>{
 const count=16384,ring=new RingBuffer(count);
 ring.appendMany(Array.from({length:count},(_,i)=>({x:i,y:0})));
 const raw=rangeOf(count),old=indexStream('scatter',ring.snapshot(),raw,plot);
 const previous=indexTargets(raw,plot,0).hitTest(...q);
 assert.deepEqual(old.index.hitTest(...q),previous);
 ring.append({x:count,y:0});
 const nextRange=rangeOf(count,1),reads=[],range={...nextRange,geometryAt(i){reads.push(i);return nextRange.geometryAt(i);}};
 const next=indexStream('scatter',ring.snapshot(),range,plot,old.stream);
 assert.equal(next.stream.base,1);
 const expected=indexTargets(nextRange,plot,0).hitTest(...q),actual=observeQuery(next.index,q,reads);
 assert.deepEqual(actual.result,expected);assert.equal(actual.reads.length,count);assert.equal(actual.sets,0);
 assert.equal(actual.result.source.point.x,actual.result.source.pointIndex+1);
 assert.deepEqual(old.index.hitTest(...q),previous);
});
