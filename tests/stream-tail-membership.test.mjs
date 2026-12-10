import test from 'node:test';
import assert from 'node:assert/strict';
import {RingBuffer} from '../dist/index.js';
import {indexStream,buildPackedGrid} from '../dist/hit.js';

const plot={x:0,y:0,width:128,height:128};
function point(x,y){return {kind:'point',x,y};}
function circle(x,y,radius){return {kind:'circle',x,y,radius};}
function target(g,i,offset){
 return {source:{kind:'cartesian',seriesId:'a',pointIndex:i,point:{x:offset+i,y:1}},geometry:g};
}
function range(geometry,offset=0){
 function check(i){assert.ok(Number.isInteger(i)&&i>=0&&i<geometry.length,'invalid local hit ordinal '+i);}
 return {length:geometry.length,rowAt:i=>i,rowRank:i=>i,
  geometryAt(i){check(i);return geometry[i];},at(i){check(i);return target(geometry[i],i,offset);}};
}
// Independent enumeration of closed bounding boxes against half-open
// cell intervals. This fixture uses a 128px plot and power-of-two grids,
// so cell endpoints are exact. No production packing or coverage code.
function memberships(geometry,n,offset){
 const bins=Array.from({length:n*n},()=>[]),spill=[],step=128/n;
 function axis(lo,hi){
  const cells=[];
  for(let i=0;i<n;i++)if(hi>=i*step&&(i===n-1?lo<=(i+1)*step:lo<(i+1)*step))cells.push(i);
  return cells;
 }
 for(const [i,g] of geometry.entries()){
  const r=g.radius??0,l=g.x-r,t=g.y-r,right=g.x+r,bottom=g.y+r;
  if(right<0||bottom<0||l>128||t>128)continue;
  const xs=axis(l,right),ys=axis(t,bottom),ordinal=offset+i;
  if(xs.length*ys.length>64){spill.push(ordinal);continue;}
  for(const y of ys)for(const x of xs)bins[y*n+x].push(ordinal);
 }
 return {bins,spill,total:spill.length+bins.reduce((sum,b)=>sum+b.length,0)};
}
function verify(grid,geometry,offset){
 assert.equal(grid.base,offset);
 assert.equal(grid.targets.length,geometry.length);
 assert.equal(grid.n,geometry.length===4096?16:8);
 const wanted=memberships(geometry,grid.n,offset),packed=buildPackedGrid(range(geometry,offset),plot,grid.n);
 assert.ok(packed);
 assert.equal(grid.bins.length,wanted.bins.length);
 for(const [i,bucket] of wanted.bins.entries()){
  assert.deepEqual(Array.from(grid.bins[i]??[]),bucket,'stream cell '+i);
  assert.deepEqual(Array.from(packed.ids.subarray(packed.offsets[i],packed.offsets[i+1]),v=>v+offset),bucket,'packed cell '+i);
  if(grid.bins[i]){assert.equal(grid.bins[i].byteOffset,0);assert.equal(grid.bins[i].byteLength,grid.bins[i].buffer.byteLength);}
 }
 assert.deepEqual(Array.from(grid.spill),wanted.spill);
 assert.deepEqual(Array.from(packed.ids.subarray(packed.offsets[grid.n**2]),v=>v+offset),wanted.spill);
 assert.equal(grid.memberships,wanted.total);
 for(let i=0;i<geometry.length;i++){
  assert.equal(grid.targets.rowAt(i),i);
  assert.deepEqual(grid.targets.at(i),target(geometry[i],i,offset));
 }
}
function expectedHit(geometry,offset,x,y,tolerance){
 if(x<0||y<0||x>128||y>128)return undefined;
 let best=-1,nearest=tolerance;
 for(const [i,g] of geometry.entries()){
  const r=g.radius??0;
  if(g.x+r<0||g.y+r<0||g.x-r>128||g.y-r>128)continue;
  const distance=Math.max(0,Math.hypot(x-g.x,y-g.y)-r);
  if(distance<=nearest){best=i;nearest=distance;}
 }
 return best<0?undefined:{...target(geometry[best],best,offset),distance:nearest};
}
function compare(index,geometry,source,offset){
 const fresh=indexStream('scatter',source,range(geometry,offset),plot);
 for(const [x,y,tolerance] of [[0,0,0],[64,64,0],[100,100,1],[9,9,10],[115,115,Number.MAX_VALUE],[18,116,6],[4,4,0],[36,36,0],[128,128,0],[-1,64,Number.MAX_VALUE]]){
  const wanted=expectedHit(geometry,offset,x,y,tolerance);
  assert.deepEqual(index.hitTest(x,y,tolerance),wanted);
  assert.deepEqual(fresh.index.hitTest(x,y,tolerance),wanted);
 }
}
test('stream tail edits preserve single, repeated, clipped, multi-cell and spill memberships',()=>{
 const n=4096,ring=new RingBuffer(n,{snapshotStorage:'segmented'});
 // Most points are in a distinct cell. The first six occupy buckets
 // that will disappear or receive exactly one or several tail ordinals.
 let geometry=Array.from({length:n},(_,i)=>point(64+i%7/10,64));
 geometry[0]=point(4,4);geometry[1]=point(20,20);
 geometry[2]=point(36,36);geometry[3]=circle(64,64,128);
 geometry[4]=point(-100,-100);geometry[5]=point(64,64);
 ring.appendMany(Array.from({length:n},(_,i)=>({x:i,y:1})));
 let source=ring.snapshot(),offset=0,indexed=indexStream('scatter',source,range(geometry,offset),plot);
 assert.ok(indexed.stream);verify(indexed.stream,geometry,offset);
 compare(indexed.index,geometry,source,offset);
 for(const tail of [
  [point(4,4),point(116,116),point(36,36),point(36,36),circle(64,64,128),point(-200,-200)],
  [point(18,116),circle(100,100,8),circle(64,64,128),circle(64,64,128),point(100,100)],
  [point(64,64)], [point(-200,-200)], [circle(64,64,128)]
 ]){
  const old=indexed,oldGrid=old.stream,oldGeometry=geometry,oldSource=source,oldOffset=offset,oldBins=oldGrid.bins.map(b=>b?.slice()),oldSpill=oldGrid.spill.slice();
  ring.appendMany(tail.map((_,i)=>({x:offset+n+i,y:1})));
  offset+=tail.length;
  source=ring.snapshot();geometry=geometry.slice(tail.length).concat(tail);
  indexed=indexStream('scatter',source,range(geometry,offset),plot,oldGrid);
  assert.ok(indexed.stream);
  verify(indexed.stream,geometry,offset);
  assert.deepEqual(oldGrid.bins.map(b=>b?.slice()),oldBins);assert.deepEqual(oldGrid.spill,oldSpill);
  compare(indexed.index,geometry,source,offset);compare(old.index,oldGeometry,oldSource,oldOffset);
 }
});
test('fully expired cells need no zero-length typed-array allocation',()=>{
 const n=1024,ring=new RingBuffer(n,{snapshotStorage:'segmented'});
 let geometry=Array.from({length:n},()=>point(64,64));geometry[0]=point(1,1);
 ring.appendMany(geometry.map((_,i)=>({x:i,y:1})));
 let source=ring.snapshot(),old=indexStream('scatter',source,range(geometry),plot);
 assert.ok(old.stream);assert.equal(old.stream.bins[0]?.length,1);
 ring.append({x:n,y:1});source=ring.snapshot();geometry=geometry.slice(1).concat(point(120,120));
 const Native=globalThis.Uint32Array,lengths=[];
 let indexed;
 globalThis.Uint32Array=new Proxy(Native,{construct(target,args){const a=Reflect.construct(target,args,target);lengths.push(a.length);return a;}});
 try{indexed=indexStream('scatter',source,range(geometry,1),plot,old.stream);}
 finally{globalThis.Uint32Array=Native;}
 assert.ok(indexed.stream);assert.equal(indexed.stream.bins[0],undefined);
 assert.ok(!lengths.includes(0),'empty cell allocated a zero-length array: '+lengths);
 verify(indexed.stream,geometry,1);assert.equal(old.stream.bins[0][0],0);
 assert.deepEqual(old.index.hitTest(1,1,0),{...target(point(1,1),0,0),distance:0});
 assert.equal(indexed.index.hitTest(1,1,0),undefined);
 assert.deepEqual(indexed.index.hitTest(120,120,0),{...target(point(120,120),n-1,1),distance:0});
});
