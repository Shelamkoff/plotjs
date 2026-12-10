import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RingBuffer} from '../dist/index.js';
import {snapshotPosition} from '../dist/ring-buffer.js';
import {buildBucketDirectory} from '../dist/hit-directory.js';
import {buildPackedGrid,buildStreamBuckets,indexStream,indexTargets} from '../dist/hit.js';

const plot={x:0,y:0,width:128,height:128},END=2**32;
const point=(x,y)=>({kind:'point',x,y});
const circle=(x,y,radius)=>({kind:'circle',x,y,radius});
const rect=(x,y,width,height)=>({kind:'rect',x,y,width,height});
function box(g){
 if(g.kind==='point')return [g.x,g.y,g.x,g.y];
 if(g.kind==='rect')return [g.x,g.y,g.x+g.width,g.y+g.height];
 return [g.x-g.radius,g.y-g.radius,g.x+g.radius,g.y+g.radius];
}
function range(items){
 return {length:items.length,rowAt:i=>i,rowRank:i=>i,geometryAt(i){
  assert.ok(Number.isInteger(i)&&i>=0&&i<items.length,'out-of-range geometry ordinal '+i);
  return items[i].geometry;
 },at(i){
  assert.ok(Number.isInteger(i)&&i>=0&&i<items.length,'out-of-range hit ordinal '+i);
  return {source:{kind:'cartesian',seriesId:'a',pointIndex:i,point:{x:items[i].id,y:1}},geometry:items[i].geometry};
 }};
}
// The test uses dyadic integer-aligned coordinates. Enumerate cell
// intervals directly: cells are half-open except for the final closed
// edge, and the clipped bounding rectangle is closed. No coverage code,
// normalized projection, or production packing helper is used.
function membership(items,n,base=0){
 const bins=Array.from({length:n*n},()=>[]),spill=[],size=128/n;
 function axes(lo,hi){
  const found=[];
  for(let i=0;i<n;i++)if(hi>=i*size&&(i===n-1?lo<=(i+1)*size:lo<(i+1)*size))found.push(i);
  return found;
 }
 let multi=false;
 for(const [i,{geometry:g}] of items.entries()){
  const [x0,y0,x1,y1]=box(g);
  if(x1<0||y1<0||x0>128||y0>128)continue;
  const xs=axes(x0,x1),ys=axes(y0,y1);
  if(xs.length*ys.length>64){spill.push(base+i);continue;}
  if(xs.length*ys.length>1)multi=true;
  for(const y of ys)for(const x of xs)bins[y*n+x].push(base+i);
 }
 return {bins,spill,multi,total:spill.length+bins.reduce((sum,b)=>sum+b.length,0)};
}
function compareBuckets(actual,wanted){
 assert.equal(actual.bins.length,wanted.bins.length);
 for(let i=0;i<wanted.bins.length;i++){
  const bucket=actual.bins[i];
  assert.deepEqual(Array.from(bucket??[]),wanted.bins[i],'cell '+i);
  if(bucket){assert.equal(bucket.byteOffset,0);assert.equal(bucket.byteLength,bucket.buffer.byteLength);}
 }
 assert.deepEqual(Array.from(actual.spill),wanted.spill);
 if('memberships' in actual)assert.equal(actual.memberships,wanted.total);
}
function expectedHit(items,x,y,tolerance){
 if(x<0||y<0||x>128||y>128)return undefined;
 let best=-1,nearest=tolerance;
 for(const [i,{geometry:g}] of items.entries()){
  const [l,t,r,b]=box(g);
  if(r<0||b<0||l>128||t>128)continue;
  const d=g.kind==='rect'?Math.hypot(Math.max(l-x,0,x-r),Math.max(t-y,0,y-b)):
   Math.max(0,Math.hypot(x-g.x,y-g.y)-(g.radius??0));
  if(d<=nearest){best=i;nearest=d;}
 }
 return best<0?undefined:{...range(items).at(best),distance:nearest};
}
test('exact cell boundaries, 64-membership limit and clipping agree with independent interval enumeration',()=>{
 let cases=0,exact64=0,spilled=0;
 for(const n of [1,2,4,8,16,32,64,128]){
  const size=128/n,geometries=[
   point(-.25,0),point(128.25,128),point(0,0),point(128,128),
   point(size,2*size),point(size-.25,Math.min(128,2*size)),point(size+.25,Math.min(128,2*size)),
   rect(-size,-size,size,size),rect(128,128,0,0),rect(128+.25,0,0,1),
   rect(size,size,size,size),rect(0,0,7*size,7*size),rect(0,0,8*size,7*size),
   circle(64,64,0),circle(64,64,size/2),circle(0,0,128),
   circle(-size,0,size),circle(-size,0,size-.25),circle(128+size,128,size),
   rect(-size,64,size+size/2,size/2)
  ];
  const items=geometries.map((geometry,id)=>({geometry,id})),r=range(items),wanted=membership(items,n);
  const packed=buildPackedGrid(r,plot,n),direct=buildStreamBuckets(r,plot,n);
  assert.ok(packed&&direct);
  compareBuckets(direct,wanted);
  const groups=wanted.bins.concat([wanted.spill]),offsets=[0],ids=[];
  for(const bucket of groups){ids.push(...bucket);offsets.push(ids.length);}
  assert.deepEqual(Array.from(packed.offsets),offsets);assert.deepEqual(Array.from(packed.ids),ids);
  assert.equal(packed.hasMultiCell,wanted.multi);
  if(n>=16){
   assert.equal(wanted.bins.filter(bucket=>bucket.includes(11)).length,64);
   assert.ok(wanted.spill.includes(12));exact64++;spilled++;
  }
  for(const index of [indexTargets(r,plot),indexTargets(r,plot,0)])for(const [x,y,t] of [
   [0,0,0],[128,128,0],[size,size,0],[64,64,0],[-.25,0,128],[128,0,0],[127,127,0]
  ])assert.deepEqual(index.hitTest(x,y,t),expectedHit(items,x,y,t));
  cases++;
 }
 assert.equal(cases,8);assert.equal(exact64,4);assert.equal(spilled,4);
});

const count=4096;
function item(id){
 const geometry=id===0?circle(0,0,70):id===1?point(4,4):id===2?point(5,5):
  id===3?point(-1,-1):id===4?rect(8,8,8,8):id>=count-64?circle(69,64,4):
  point(96+(id%16)/4,96+(Math.floor(id/16)%16)/4);
 return {id,geometry};
}
function duplicateOracle(items,base){
 const ranges=[];let start=0;
 for(let i=1;i<=items.length;i++){
  if(i<items.length&&JSON.stringify(items[i].geometry)===JSON.stringify(items[start].geometry))continue;
  if(i-start>=32)ranges.push(base+start,base+i);
  if(i===items.length)return {ranges,tailStart:base+start};
  start=i;
 }
 throw new Error('Empty fixture');
}
function verify(stream,items,base){
 assert.equal(stream.base,base);assert.equal(stream.n,16);
 const wanted=membership(items,16,base);compareBuckets(stream,wanted);
 assert.deepEqual(stream.duplicates,duplicateOracle(items,base));
 for(const b of [...stream.bins,stream.spill])if(b)for(let i=0;i<b.length;i++){
  assert.ok(b[i]>=base&&b[i]<base+items.length&&b[i]<END);
  if(i)assert.ok(b[i-1]<b[i]);
 }
}
function query(index,items){
 const expected=expectedHit(items,64,64,1);
 assert.equal(expected.distance,1);assert.equal(expected.source.pointIndex,count-1);
 assert.deepEqual(index.hitTest(64,64,1),expected);
 assert.deepEqual(index.hitTest(64,64,Number.MAX_VALUE),expected);
 assert.equal(index.hitTest(64,64,1-2**-53),undefined);
 assert.equal(index.hitTest(64,64,0),undefined);
 for(const q of [[0,0,0],[5,5,0],[8,8,0],[16,16,0],[128,128,0]])
  assert.deepEqual(index.hitTest(...q),expectedHit(items,...q));
}
function detached(old){
 const {source,targets,...rest}=old;
 return {...rest,position:snapshotPosition(source),length:targets.length};
}
test('consistent live and detached streaming grids admit the last uint32 ordinal and rebuild only on overflow',()=>{
 let cases=0;
 for(const storage of ['contiguous','segmented'])for(const useDetached of [false,true]){
  const ring=new RingBuffer(count,{snapshotStorage:storage});
  let items=Array.from({length:count},(_,i)=>item(i));
  ring.appendMany(items.map(({id})=>({x:id,y:1})));
  const cold=indexStream('scatter',ring.snapshot(),range(items),plot);
  assert.ok(cold.stream);
  const initialItems=items.slice(),initialIndex=cold.index;
  // Move every numeric membership and duplicate interval together,
  // preserving a valid grid. No billions of ingestions or inconsistent
  // base-only fabricated seed is necessary.
  const base=END-count-2,old=cold.stream,shift=b=>Uint32Array.from(b,v=>v+base);
  const bins=old.bins.map(b=>b===undefined?undefined:shift(b));
  let previous={...old,base,bins,spill:shift(old.spill),directory:buildBucketDirectory(bins),
   duplicates:{ranges:old.duplicates.ranges.map(v=>v+base),tailStart:old.duplicates.tailStart+base}};
  verify(previous,items,base);query(initialIndex,initialItems);
  let historic=[];
  for(let step=1;step<=5;step++){
   const saved={bins:previous.bins.map(b=>b?.slice()),spill:previous.spill.slice(),duplicates:structuredClone(previous.duplicates)};
   const prior=previous,appended=item(count+step-1);
   ring.append({x:appended.id,y:1});items=items.slice(1).concat(appended);
   const next=indexStream('scatter',ring.snapshot(),range(items),plot,useDetached?detached(prior):prior);
   assert.ok(next.stream);
   const wantedBase=step<=2?base+step:step-3;
   verify(next.stream,items,wantedBase);query(next.index,items);
   if(step===1)assert.equal(next.stream.spill.length,0,'expired spill ordinal must disappear');
   if(step===2){
    assert.equal(next.stream.base+count,END);
    assert.ok(next.stream.bins.some(b=>b?.at(-1)===END-1));
    assert.equal(next.stream.duplicates.ranges.at(-1),END);
    assert.deepEqual(Array.from(next.stream.bins[0]??[]),[base+2],'the last retained cell ordinal at the base is inclusive');
   }
   if(step===3)assert.equal(next.stream.base,0,'overflow must rebuild before uint32 wrap');
   assert.deepEqual(prior.bins,saved.bins);assert.deepEqual(prior.spill,saved.spill);assert.deepEqual(prior.duplicates,saved.duplicates);
   for(const [index,source] of historic)query(index,source);
   historic.push([next.index,items.slice()]);previous=next.stream;cases++;
  }
  query(initialIndex,initialItems);
 }
 assert.equal(cases,20);
});
