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
// The closest radius-seven disk to (190,190) is absolute row 6:
// both coordinates are minimal among eligible radius-seven disks.
// A forward enumeration of the fixture independently confirms this winner.
function wideWinner(offset=0){
 const geometry={kind:'circle',x:200.00006,y:200.00006,radius:7};
 return {...target(geometry,6-offset,offset),distance:Math.hypot(190-geometry.x,190-geometry.y)-7};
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
 sizes[3]=length-1;reads=0;
 assert.equal(preferDirectScan(length,n,0,1,0,1,0,sizeAt),false,'one membership below threshold');
 assert.equal(reads,3);
 sizes[3]=length+1;reads=0;
 assert.equal(preferDirectScan(length,n,0,1,0,1,0,sizeAt),true,'one membership above threshold');
 assert.equal(reads,3);
 sizes[3]=length;
 assert.equal(preferDirectScan(length,n,0,1,0,1,0,sizeAt,id=>id===3),false);
 assert.equal(preferDirectScan(length,n,0,1,0,0,0,sizeAt),false);
 assert.equal(preferDirectScan(length,n,0,1,0,1,0,id=>id===0?length*10:1),false);
});
test('wide replicated grids choose one reverse scan without query deduplication allocations',()=>{
 const count=16384,raw=rangeOf(count),source=new ColumnarData({x:new Float64Array(count),y:new Float64Array(count)}),expected=wideWinner();
 assert.deepEqual(indexTargets(raw,plot,0).hitTest(...q),expected);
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
  const last={...target({kind:'circle',x:200.00431,y:200.00527,radius:4},16383),distance:0};
  assert.deepEqual(local.result,last);
  assert.deepEqual(indexTargets(raw,plot,0).hitTest(200,200,M),last);
  assert.ok(local.reads.length<10);
 }
});
test('high replication does not disable long duplicate-run skipping',()=>{
 const count=16384,g={kind:'circle',x:200,y:200,radius:6},raw=rangeOf(count,0,()=>g),source=new ColumnarData({x:new Float64Array(count),y:new Float64Array(count)});
 for(const mode of ['ordinary','stream']){
  let reads=0;const range={...raw,geometryAt(i){reads++;return raw.geometryAt(i);}};
  const index=mode==='ordinary'?indexTargets(range,plot):indexStream('scatter',source,range,plot).index;
  const expected={...target(g,count-1),distance:Math.hypot(10,10)-6};
  reads=0;assert.deepEqual(index.hitTest(...q),expected);
  assert.deepEqual(indexTargets(raw,plot,0).hitTest(...q),expected);
  assert.ok(reads<=2,'equal geometry must keep its indexed run');
 }
});
test('direct fallback excludes clipped later targets, preserves spill incumbents and exact ties',()=>{
 const count=16384,make=i=>i===count-1?{kind:'point',x:-.01,y:0}:i===count-2?{kind:'circle',x:200,y:200,radius:100}:i%19===0?{kind:'point',x:-1000,y:-1000}:{kind:'circle',x:200+(i%997)/100000,y:200+(i%991)/100000,radius:1+i%7};
 const raw=rangeOf(count,0,make),source=new ColumnarData({x:new Float64Array(count),y:new Float64Array(count)}),scan=indexTargets(raw,plot,0);
 // Test clipping independently of the scalar oracle. The outside
 // point is closer than every admitted target but may never win.
 const spill=target({kind:'circle',x:200,y:200,radius:100},count-2);
 const positive={...spill,distance:Math.hypot(200,200)-100},zero={...spill,distance:0};
 const stream=indexStream('scatter',source,raw,plot);
 assert.ok(stream.stream.spill.length>0);
 const queries=[[[0,0,M],positive],[[190,190,M],zero],[[200,200,0],zero],
  [[0,0,.01],undefined],[[190,190,20],zero],[[256,256,M],zero]];
 for(const index of [scan,indexTargets(raw,plot),stream.index]){
  for(const [query,expected] of queries)assert.deepEqual(index.hitTest(...query),expected);
 }
 const tieItems=[target({kind:'point',x:1,y:0},0),target({kind:'point',x:0,y:1},1),target({kind:'point',x:-.1,y:0},2)];
 assert.equal(indexTargets(arrayHits(tieItems),plot,0).hitTest(0,0,1).source.pointIndex,1);
});
test('replicated FIFO fallback uses current logical rows and leaves earlier indices intact',()=>{
 const count=16384,ring=new RingBuffer(count);
 ring.appendMany(Array.from({length:count},(_,i)=>({x:i,y:0})));
 const raw=rangeOf(count),old=indexStream('scatter',ring.snapshot(),raw,plot);
 const previous=wideWinner();
 assert.deepEqual(indexTargets(raw,plot,0).hitTest(...q),previous);
 assert.deepEqual(old.index.hitTest(...q),previous);
 ring.append({x:count,y:0});
 const nextRange=rangeOf(count,1),reads=[],range={...nextRange,geometryAt(i){reads.push(i);return nextRange.geometryAt(i);}};
 const next=indexStream('scatter',ring.snapshot(),range,plot,old.stream);
 assert.equal(next.stream.base,1);
 const expected=wideWinner(1),actual=observeQuery(next.index,q,reads);
 assert.deepEqual(indexTargets(nextRange,plot,0).hitTest(...q),expected);
 assert.deepEqual(actual.result,expected);assert.equal(actual.reads.length,count);assert.equal(actual.sets,0);
 assert.equal(actual.result.source.point.x,actual.result.source.pointIndex+1);
 assert.deepEqual(old.index.hitTest(...q),previous);
});

test('latest central or spill zero hit avoids dedup scratch and earlier geometry reads',()=>{
 const count=16384,queries=[[200,200,0],[200,200,1],[200,200,M]];
 for(const newestSpill of [false,true]){
  const raw=rangeOf(count,0,i=>{
   if(i===count-1)return {kind:'point',x:250,y:250};
   if(i===count-2)return {kind:'point',x:-1000,y:-1000};
   if(i===count-3)return {kind:'circle',x:200,y:200,radius:newestSpill?100:6};
   if(i===count-4)return {kind:'circle',x:200,y:200,radius:newestSpill?6:100};
   return disk(i);
  });
  const source=new ColumnarData({x:new Float64Array(count),y:new Float64Array(count)});
  const scan=indexTargets(raw,plot,0);
  for(const mode of ['ordinary','stream']){
   const reads=[],range={...raw,geometryAt(i){reads.push(i);return raw.geometryAt(i);}};
   const stream=mode==='stream'?indexStream('scatter',source,range,plot):undefined,index=stream?.index??indexTargets(range,plot);
   if(stream){assert.ok(stream.stream.memberships>=3*count);assert.ok(stream.stream.spill.length>0);}
   for(const query of queries){
    const expected={...target({kind:'circle',x:200,y:200,radius:newestSpill?100:6},count-3),distance:0};
    const actual=observeQuery(index,query,reads);
    assert.deepEqual(scan.hitTest(...query),expected);
    assert.deepEqual(actual.result,expected);
    assert.deepEqual(actual.reads,[count-3]);assert.equal(actual.stamps+actual.sets,0);
   }
  }
 }
});
test('positive latest probe is reused and cannot hide an earlier exact hit',()=>{
 const count=16384,query=[200,200,6];
 for(const newestSpill of [false,true]){
  const raw=rangeOf(count,0,i=>{
   if(i===count-1)return newestSpill?{kind:'circle',x:100,y:100,radius:100}:{kind:'circle',x:202,y:202,radius:1};
   if(i===count-2)return {kind:'circle',x:200,y:200,radius:newestSpill?6:100};
   return disk(i);
  });
  const source=new ColumnarData({x:new Float64Array(count),y:new Float64Array(count)});
  const expected={...target({kind:'circle',x:200,y:200,radius:newestSpill?6:100},count-2),distance:0};
  assert.deepEqual(indexTargets(raw,plot,0).hitTest(...query),expected);
  for(const mode of ['ordinary','stream']){
   const reads=[],range={...raw,geometryAt(i){reads.push(i);return raw.geometryAt(i);}};
   const index=mode==='ordinary'?indexTargets(range,plot):indexStream('scatter',source,range,plot).index;
   const actual=observeQuery(index,query,reads);
   assert.deepEqual(actual.result,expected);
   assert.equal(actual.reads.filter(i=>i===count-1).length,1);
   assert.equal(actual.reads[0],count-1);
  }
 }
});
test('zero-hit probe rebases absolute FIFO ordinals and retains the old index',()=>{
 const count=16384,ring=new RingBuffer(count),query=[200,200,M];
 ring.appendMany(Array.from({length:count},(_,i)=>({x:i,y:0})));
 const make=i=>i%2===0?{kind:'circle',x:200+(i%997)/100000,y:200+(i%991)/100000,radius:1+i%7}:{kind:'circle',x:200+(i%997)/100000,y:200+(i%991)/100000,radius:100};
 // A majority of multi-cell ordinary disks is needed for the replicated lane.
 const row=i=>i%11===0?make(i|1):{kind:'circle',x:200+(i%997)/100000,y:200+(i%991)/100000,radius:1+i%7};
 const oldRange=rangeOf(count,0,row),old=indexStream('scatter',ring.snapshot(),oldRange,plot),previous=indexTargets(oldRange,plot,0).hitTest(...query);
 assert.ok(old.stream.memberships>=3*count);
 ring.append({x:count,y:0});
 const nextRange=rangeOf(count,1,row),reads=[],range={...nextRange,geometryAt(i){reads.push(i);return nextRange.geometryAt(i);}};
 const next=indexStream('scatter',ring.snapshot(),range,plot,old.stream),expected=indexTargets(nextRange,plot,0).hitTest(...query);
 assert.equal(next.stream.base,1);
 const actual=observeQuery(next.index,query,reads);
 assert.deepEqual(actual.result,expected);assert.deepEqual(actual.reads,[count-1]);assert.equal(actual.stamps+actual.sets,0);
 assert.equal(actual.result.source.point.x,count);
 assert.deepEqual(old.index.hitTest(...query),previous);
});

test('zero tolerance without an incumbent is an exact miss on both grid strategies',()=>{
 for(const count of [64,16384]){
  const raw=rangeOf(count,0,i=>({kind:'point',x:200+i%31/100,y:200+i%37/100}));
  const source=new ColumnarData({x:new Float64Array(count),y:new Float64Array(count)});
  // Both coordinates equal 200 exactly at multiples of 31*37=1147.
  // The last such row is 0 or 16058, not the first matching point.
  const winner=count===64?0:16058;
  const expected={...target({kind:'point',x:200,y:200},winner),distance:0};
  for(const index of [indexTargets(raw,plot,0),indexTargets(raw,plot),indexStream('scatter',source,raw,plot).index]){
   assert.equal(index.hitTest(190,190,0),undefined);
   assert.equal(index.hitTest(200.003,200.004,0),undefined);
   assert.deepEqual(index.hitTest(200,200,0),expected);
  }
 }
});

test('packed fast miss cannot exclude a neighboring padded-window candidate',()=>{
 const count=16384,raw=rangeOf(count,0,i=>i===count-1?{kind:'point',x:192,y:191}:disk(i));
 const reads=[],range={...raw,geometryAt(i){reads.push(i);return raw.geometryAt(i);}};
 const index=indexTargets(range,plot),scan=indexTargets(raw,plot,0);
 const miss=observeQuery(index,[190,190,.25],reads);
 assert.equal(miss.result,undefined);assert.equal(miss.reads.length,0);assert.equal(miss.stamps,0);
 const distance=Math.hypot(192-190,191-190),query=[190,190,distance];
 const expected={...target({kind:'point',x:192,y:191},count-1),distance};
 assert.deepEqual(scan.hitTest(...query),expected);
 assert.deepEqual(index.hitTest(...query),expected);
 assert.equal(index.hitTest(190,190,distance*(1-2**-52)),undefined);
 for(const q of [[200,200,0],[200,200,M],[190,190,M],[NaN,190,1]]){
  if(Number.isNaN(q[0]))assert.throws(()=>index.hitTest(...q),/Invalid hit query/);
  else assert.deepEqual(index.hitTest(...q),scan.hitTest(...q));
 }
});
