import test from 'node:test';
import assert from 'node:assert/strict';
import {RingBuffer,createRegistry,buildScene,createHitIndex} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {indexStream,buildPackedGrid,createCachedHitIndex,carryStreamGrids} from '../dist/hit.js';

function spec(data,kind){
 return {width:800,height:450,xAxis:{domain:[0,100],viewport:[15,85]},yAxis:{domain:[0,100],viewport:[15,85]},hitTesting:true,series:[{id:'a',kind,data,...(kind==='bubble'?{sizeDomainMax:30}:{}),style:{radius:kind==='bubble'?65:3,barWidth:12}}]};
}
const row=(i,kind)=>({x:(i*17%997)/10,y:i%19===0||kind==='line'&&i%11<3?null:(i*31%991)/10,size:i%30+1});
function verify(grid,plot,rows){
 // The fresh packed builder is a membership-parity reference, not an
 // independent oracle. Independently certify the exact current row
 // sequence, including source values, signed zero, size and logical indices.
 const visible=rows.flatMap((p,i)=>p.y===null?[]:[i]);
 assert.equal(grid.targets.length,visible.length);
 for(const [ordinal,pointIndex] of visible.entries()){
  assert.equal(grid.targets.rowAt(ordinal),pointIndex);
  const hit=grid.targets.at(ordinal);
  assert.deepEqual(hit.source,{kind:'cartesian',seriesId:'a',pointIndex,point:rows[pointIndex]});
 }
 const packed=buildPackedGrid(grid.targets,plot,grid.n),cells=grid.n**2;
 assert.ok(packed);
 let total=0;
 for(let id=0;id<=cells;id++){
  const bucket=id===cells?grid.spill:grid.bins[id],expected=Uint32Array.from(packed.ids.subarray(packed.offsets[id],packed.offsets[id+1]),v=>v+grid.base);
  assert.deepEqual(bucket??new Uint32Array(0),expected);
  total+=expected.length;
 }
 assert.equal(grid.memberships,total);
}
function compare(index,scene){
 const oracle=createHitIndex(scene),p=scene.plot;
 for(let i=0;i<12;i++){
  const q=[p.x+p.width*(i*17%100)/100,p.y+p.height*(i*31%100)/100,[0,1,6,Number.MAX_VALUE][i%4]];
  assert.deepEqual(index.hitTest(...q),oracle.hitTest(...q));
 }
}
test('large live expiry discovers affected cells and spill without rereading expired geometry',()=>{
 const n=8193;
 for(const kind of ['scatter','bar','bubble','line']){
  const ring=new RingBuffer(n,{snapshotStorage:'segmented'}),registry=createRegistry();
  let rows=Array.from({length:n},(_,i)=>row(i,kind)),cursor=n;
  ring.appendMany(rows);
  let source=ring.snapshot(),built=buildCachedScene(spec(source,kind),registry);
  let indexed=indexStream(kind==='line'?'line':'scatter',source,built.hits,built.scene.plot);
  assert.ok(indexed.stream);
  for(const batch of [7,1200,31,1100]){
   const old=indexed.stream,oldIndex=indexed.index,oldRows=rows,oldScene=buildScene(spec(rows,kind)),savedBins=old.bins.map(b=>b?.slice()),savedSpill=old.spill.slice();
   const removed=rows.slice(0,batch).filter(p=>p.y!==null).length;
   const expiredReads=[];
   const targets=old.targets;
   const observed={...old,targets:{
    length:targets.length,rowAt:i=>targets.rowAt(i),at:i=>targets.at(i),
    geometryAt(i){if(i<removed)expiredReads.push(i);return targets.geometryAt(i);}
   }};
   const tail=Array.from({length:batch},(_,i)=>row(cursor+i,kind));cursor+=batch;
   ring.appendMany(tail);rows=rows.concat(tail).slice(-n);
   source=ring.snapshot();built=buildCachedScene(spec(source,kind),registry,built);
   indexed=indexStream(kind==='line'?'line':'scatter',source,built.hits,built.scene.plot,observed);
   assert.ok(indexed.stream);
   assert.equal(indexed.stream.base,old.base+removed,'absolute hit base advances by expired visible rows, not all source rows');
   if(removed>=Math.max(32,old.bins.length))assert.deepEqual(expiredReads,[],'large live expiry read old geometry');
   else assert.deepEqual(expiredReads,Array.from({length:removed},(_,i)=>i),'small live expiry must read each expired geometry exactly once');
   verify(indexed.stream,built.scene.plot,rows);
   verify(old,oldScene.plot,oldRows);
   assert.deepEqual(old.bins.map(b=>b?.slice()),savedBins);assert.deepEqual(old.spill,savedSpill);
   compare(indexed.index,buildScene(spec(rows,kind)));compare(oldIndex,oldScene);
  }
 }
});
test('prefix counts survive appended-only, clipped, partially expired and fully expired buckets',()=>{
 const n=4099,ring=new RingBuffer(n,{snapshotStorage:'segmented'}),registry=createRegistry(),cache=new WeakMap();
 const make=(i,phase)=>({x:phase===0?20:phase===1?80:phase===2?50:0,y:i%3===0?null:phase===0?20:phase===1?80:phase===2?50:0});
 let rows=Array.from({length:3075},(_,i)=>make(i,i<1024?0:1));
 ring.appendMany(rows);
 let built=buildCachedScene(spec(ring.snapshot(),'scatter'),registry);
 let index=createCachedHitIndex(built,cache);
 for(const [batch,phase] of [[512,2],[512,3],[1024,2],[1024,1],[32,0],[1,3]]){
  const before=built,oldIndex=index,oldRows=rows,oldScene=buildScene(spec(rows,'scatter')),oldGrid=cache.get(before.geometry.get('a').key).stream;
  const oldBins=oldGrid.bins.map(b=>b?.slice()),oldSpill=oldGrid.spill.slice();
  const tail=Array.from({length:batch},(_,i)=>make(i,phase));
  ring.appendMany(tail);rows=rows.concat(tail).slice(-n);
  built=buildCachedScene(spec(ring.snapshot(),'scatter'),registry,before);
  carryStreamGrids(before,built,cache);index=createCachedHitIndex(built,cache);
  const grid=cache.get(built.geometry.get('a').key).stream;
  assert.ok(grid);verify(grid,built.scene.plot,rows);verify(oldGrid,oldScene.plot,oldRows);
  assert.deepEqual(oldGrid.bins.map(b=>b?.slice()),oldBins);assert.deepEqual(oldGrid.spill,oldSpill);
  compare(index,buildScene(spec(rows,'scatter')));compare(oldIndex,oldScene);
 }
});
