import test from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,createRegistry,buildScene} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {columnarSummary} from '../dist/data.js';
import {FragmentedContourHitRange,rankHitRows} from '../dist/hit-storage.js';

// A genuinely fragmented local block with multi-vertex Step Line runs.
// Keep diagnostics scalar-sized even when a whole hit mapping is broken.
const rows=Array.from({length:1025},(_,i)=>({x:i,y:i%4===0?null:i%3}));
const config=data=>({width:800,height:450,xAxis:{domain:[0,2000]},yAxis:{domain:[0,4]},hitTesting:true,
 series:[{id:'a',kind:'step-line',step:'middle',data}]});
function fixture(){
 const ring=new RingBuffer(rows.length,{snapshotStorage:'segmented'});ring.appendMany(rows);
 const data=ring.snapshot();assert.equal(columnarSummary(data).runs,undefined);
 const at=ColumnarData.prototype.at,Native=globalThis.Uint32Array,allocations=[];
 let reads=0,built;
 ColumnarData.prototype.at=function(i){reads++;return at.call(this,i);};
 globalThis.Uint32Array=new Proxy(Native,{construct(target,args){const a=Reflect.construct(target,args,target);allocations.push(a.length);return a;}});
 try{built=buildCachedScene(config(data),createRegistry());}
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
 const {range}=fixture();
 assert.equal(range.length,768);assert.ok(range instanceof FragmentedContourHitRange);
 assert.equal(range.rowAt(0),1);
 assert.equal(range.rowAt(1),2);
 assert.equal(range.rowAt(3),5);
 assert.equal(rankHitRows(range,0),0);
 assert.equal(rankHitRows(range,4),3);
 assert.equal(rankHitRows(range,5),3);
 const oracle=buildScene(config(rows)).hitTargets;
 for(const i of [0,1,2,3,767]){
  assert.deepEqual(range.geometryAt(i),oracle[i].geometry,'geometry at ordinal '+i);
  assert.deepEqual(range.at(i),oracle[i],'source at ordinal '+i);
 }
});
