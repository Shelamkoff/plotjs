import test from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,createRegistry} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {columnarSummary} from '../dist/data.js';
import {FragmentedContourHitRange,rankHitRows} from '../dist/hit-storage.js';

// A genuinely fragmented local block with multi-vertex Step Line runs.
// Keep diagnostics scalar-sized even when a whole hit mapping is broken.
const rows=Array.from({length:1025},(_,i)=>({x:i,y:i%4===0?null:i%3}));
const config=(data,orientation,step)=>({
 width:orientation==='horizontal'?192:2112,height:orientation==='horizontal'?2112:192,
 insets:{left:32,right:32,top:32,bottom:32},orientation,
 xAxis:{domain:[0,2048],viewport:[0,2048]},yAxis:{domain:[0,4],viewport:[0,4]},hitTesting:true,
 series:[{id:'a',kind:'step-line',step,data}]});
function fixture(orientation='vertical',step='middle'){
 const ring=new RingBuffer(rows.length,{snapshotStorage:'segmented'});ring.appendMany(rows);
 const data=ring.snapshot();assert.equal(columnarSummary(data).runs,undefined);
 const at=ColumnarData.prototype.at,Native=globalThis.Uint32Array,allocations=[];
 let reads=0,built;
 ColumnarData.prototype.at=function(i){reads++;return at.call(this,i);};
 globalThis.Uint32Array=new Proxy(Native,{construct(target,args){const a=Reflect.construct(target,args,target);allocations.push(a.length);return a;}});
 try{built=buildCachedScene(config(data,orientation,step),createRegistry());}
 finally{ColumnarData.prototype.at=at;globalThis.Uint32Array=Native;}
 return {built,reads,allocations,range:built.hits.slice(0,built.hits.length)};
}
test('fragmented native hit admission and lazy record witness',()=>{
 const {built,reads,allocations,range}=fixture();
 assert.equal(built.hits.length,768);
 assert.ok(range instanceof FragmentedContourHitRange,'expected packed range');
 assert.equal(reads,0,'no eager source records');
 assert.equal(allocations.length,2,'no temporary Step pick mappings');
 assert.equal(allocations[0],256);assert.equal(allocations[1],256);
 assert.equal(range.descriptorBytes,2048);
});
test('fragmented native source ordinal, gap rank and Step stride witness',()=>{
 // Every fourth row is a gap and each visible run has length three.
 // The expected projections are 1 px/X unit and 32 px/Y unit.
 // No fresh production scene, scale, sampling or hit builder serves
 // as the expected-value oracle for packed provenance.
 const selected=Array.from({length:256},(_,j)=>[4*j+1,4*j+2,4*j+3]).flat();
 let checked=0;
 for(const orientation of ['vertical','horizontal'])for(const step of ['before','after','middle']){
  const {range,built}=fixture(orientation,step);
  assert.equal(range.length,768);assert.ok(range instanceof FragmentedContourHitRange);
  assert.deepEqual(built.scene.plot,{x:32,y:32,width:orientation==='horizontal'?128:2048,height:orientation==='horizontal'?2048:128});
  const target=i=>{
   const pointIndex=selected[i],point=rows[pointIndex],x=orientation==='horizontal'?32+32*point.y:32+point.x,
    y=orientation==='horizontal'?32+point.x:160-32*point.y;
   return {source:{kind:'cartesian',seriesId:'a',pointIndex,point},geometry:{kind:'point',x,y}};
  };
  function verify(i){
   const wanted=target(i),record=range.at(i);
   assert.equal(range.rowAt(i),wanted.source.pointIndex,'source ordinal '+i);
   assert.deepEqual(range.geometryAt(i),wanted.geometry,'geometry at ordinal '+i);
   assert.deepEqual(record,wanted,'record at ordinal '+i);
   assert.ok(Object.isFrozen(record)&&Object.isFrozen(record.source)&&Object.isFrozen(record.source.point)&&Object.isFrozen(record.geometry));
   checked++;
  }
  // Exercise forward/backward locality hints and discontinuous lookups.
  for(let i=0;i<selected.length;i++)verify(i);
  for(let i=selected.length-1;i>=0;i--)verify(i);
  for(const i of [0,767,3,762,1,511,2,384,0])verify(i);
  let count=0;
  for(let row=0;row<=rows.length;row++){
   assert.equal(rankHitRows(range,row),count,'exclusive rank at row '+row);
   if(selected[count]===row)count++;
  }
  assert.equal(count,768);
  for(const i of [-1,768,.5,NaN,Infinity]){
   for(const read of [()=>range.at(i),()=>range.rowAt(i),()=>range.geometryAt(i)])
    assert.throws(read,{name:'RangeError',message:'Invalid contour hit ordinal'});
  }
  for(const row of [-1,1026,.5,NaN,Infinity])
   assert.throws(()=>range.rowRank(row),{name:'RangeError',message:'Invalid contour row rank'});
 }
 assert.equal(checked,6*(2*768+9));
});
