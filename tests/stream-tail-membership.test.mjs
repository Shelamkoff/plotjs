import test from 'node:test';
import assert from 'node:assert/strict';
import {RingBuffer} from '../dist/index.js';
import {indexStream,buildPackedGrid} from '../dist/hit.js';

const plot={x:0,y:0,width:128,height:128};
function point(x,y){return {kind:'point',x,y};}
function circle(x,y,radius){return {kind:'circle',x,y,radius};}
function range(geometry){
 return {length:geometry.length,rowAt:i=>i,rowRank:i=>i,geometryAt:i=>geometry[i],at:i=>({source:{kind:'cartesian',seriesId:'a',pointIndex:i,point:{x:i,y:1}},geometry:geometry[i]})};
}
function verify(grid){
 const packed=buildPackedGrid(grid.targets,plot,grid.n),cells=grid.n**2;
 assert.ok(packed);
 let total=0;
 for(let id=0;id<=cells;id++){
  const actual=id===cells?grid.spill:grid.bins[id],expected=Uint32Array.from(packed.ids.subarray(packed.offsets[id],packed.offsets[id+1]),v=>v+grid.base);
  assert.deepEqual(actual??new Uint32Array(0),expected);
  total+=expected.length;
 }
 assert.equal(grid.memberships,total);
}
function compare(index,geometry,source){
 const fresh=indexStream('scatter',source,range(geometry),plot);
 for(const [x,y,tolerance] of [[0,0,0],[64,64,0],[100,100,1],[9,9,10],[115,115,Number.MAX_VALUE],[18,116,6]]){
  assert.deepEqual(index.hitTest(x,y,tolerance),fresh.index.hitTest(x,y,tolerance));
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
 let source=ring.snapshot(),indexed=indexStream('scatter',source,range(geometry),plot);
 assert.ok(indexed.stream);verify(indexed.stream);
 for(const tail of [
  [point(4,4),point(116,116),point(36,36),point(36,36),circle(64,64,128),point(-200,-200)],
  [point(18,116),circle(100,100,8),circle(64,64,128),circle(64,64,128),point(100,100)],
  [point(64,64)], [point(-200,-200)], [circle(64,64,128)]
 ]){
  const old=indexed,oldGrid=old.stream,oldGeometry=geometry,oldSource=source,oldBins=oldGrid.bins.map(b=>b?.slice()),oldSpill=oldGrid.spill.slice();
  ring.appendMany(tail.map((_,i)=>({x:i,y:1})));
  source=ring.snapshot();geometry=geometry.slice(tail.length).concat(tail);
  indexed=indexStream('scatter',source,range(geometry),plot,oldGrid);
  assert.ok(indexed.stream);assert.ok(indexed.stream.base>oldGrid.base);
  verify(indexed.stream);
  assert.deepEqual(oldGrid.bins.map(b=>b?.slice()),oldBins);assert.deepEqual(oldGrid.spill,oldSpill);
  compare(indexed.index,geometry,source);compare(old.index,oldGeometry,oldSource);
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
 try{indexed=indexStream('scatter',source,range(geometry),plot,old.stream);}
 finally{globalThis.Uint32Array=Native;}
 assert.ok(indexed.stream);assert.equal(indexed.stream.bins[0],undefined);
 assert.ok(!lengths.includes(0),'empty cell allocated a zero-length array: '+lengths);
 verify(indexed.stream);assert.equal(old.stream.bins[0][0],0);
});
