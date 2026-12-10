import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,createRegistry,buildScene} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {pathReuse,pathTransition,pathToken,pathCoreCount,recordPathReuse,recordPathTransition} from '../dist/path-transition.js';

const rows=Array.from({length:1200},(_,i)=>({x:i/100,y:i%10,size:1+i%30}));
const columns=new ColumnarData({x:Float64Array.from(rows,r=>r.x),y:Float64Array.from(rows,r=>r.y),size:Float64Array.from(rows,r=>r.size)});
const make=(series,extra={})=>({width:800,height:450,xAxis:{domain:[0,20]},yAxis:{domain:[0,10]},series,...extra});
const spec=(kind,data,extra={})=>({id:'s',kind,data,...(kind==='bubble'?{sizeDomainMax:30}:{}),...extra});
test('only reusable native engine geometry receives renderer path admission',()=>{
 const registry=createRegistry(),ring=new RingBuffer(rows.length);ring.appendMany(rows);
 for(const kind of ['line','step-line','area','scatter','bubble','bar']){
  const standalone=buildScene(make([spec(kind,columns)]));
  for(const mark of standalone.marks)assert.equal(pathReuse(mark),undefined);
  const immutable=buildCachedScene(make([spec(kind,columns)]),registry);
  for(const mark of immutable.scene.marks)assert.equal(pathReuse(mark),kind==='bar'?undefined:'identity');
  const same=buildCachedScene(make([spec(kind,columns,{label:'updated'})]),registry,immutable);
  for(let i=0;i<same.scene.marks.length;i++)assert.equal(same.scene.marks[i],immutable.scene.marks[i]);
  const stream=buildCachedScene(make([spec(kind,ring.snapshot())]),registry);
  for(const mark of stream.scene.marks)assert.equal(pathReuse(mark),kind==='bar'?undefined:'fifo');
  const mutable=buildCachedScene(make([spec(kind,rows)]),registry);
  for(const mark of mutable.scene.marks)assert.equal(pathReuse(mark),undefined);
 }
});
test('FIFO-ineligible culling and sampling retain exact-identity admission only',()=>{
 const registry=createRegistry(),ring=new RingBuffer(rows.length);ring.appendMany(rows);
 for(const extra of [{viewportCulling:true},{sampling:{algorithm:'min-max',maxPointsPerSegment:100}}]){
  const cfg=make([spec('line',ring.snapshot(),extra)],{xAxis:{domain:[0,20],viewport:[1,9]}});
  const first=buildCachedScene(cfg,registry);
  for(const mark of first.scene.marks)assert.equal(pathReuse(mark),mark.coordinates.length>=64?'identity':undefined);
 }
});
test('native FIFO admission follows new geometry, not public snapshots or custom mark names',()=>{
 const ring=new RingBuffer(rows.length);ring.appendMany(rows);
 const registry=createRegistry();
 const cfg=()=>make([spec('scatter',ring.snapshot())]);
 const first=buildCachedScene(cfg(),registry);ring.appendMany([{x:12,y:5,size:2},{x:12.01,y:6,size:3}]);
 const next=buildCachedScene(cfg(),registry,first);
 assert.equal(pathReuse(next.scene.marks[0]),'fifo');assert.ok(pathTransition(next.scene.marks[0]));
 assert.equal(pathReuse(buildScene(cfg()).marks[0]),undefined);
 const custom=createRegistry();
 custom.register('custom-scatter',{build(){return [{type:'dots',coordinates:new Float64Array(2048),radius:1,color:'red'}];}});
 const built=buildCachedScene(make([spec('custom-scatter',columns)]),custom);
 assert.equal(pathReuse(built.scene.marks[0]),undefined);
});

test('path reuse admits exactly 64 coordinates and never admits unsupported mark types',()=>{
 for(const count of [62,64,66]){
  for(const fifo of [false,true]){
   const mark={type:'dots',radius:2,color:'red',coordinates:new Float64Array(count)};
   assert.equal(pathReuse(mark),undefined);recordPathReuse(mark,fifo);
   assert.equal(pathReuse(mark),count>=64?(fifo?'fifo':'identity'):undefined);
   const copy={...mark,coordinates:mark.coordinates.slice()};
   assert.equal(pathReuse(copy),undefined);
  }
 }
 for(const type of ['rects','sector']){
  const mark={type,coordinates:new Float64Array(64),color:'red'};
  recordPathReuse(mark,true);assert.equal(pathReuse(mark),undefined);
 }
});
test('native path transition records detached predecessor identity and exact core spans',()=>{
 const coordinates=Float64Array.from({length:64},(_,i)=>i);
 const prior={type:'dots',color:'red',radius:2,coordinates};
 const next={...prior,coordinates:Float64Array.from({length:66},(_,i)=>i+6)};
 assert.equal(pathCoreCount(prior),32);assert.equal(pathCoreCount(next),33);
 recordPathTransition(next,prior,3,29);
 const proof=pathTransition(next),token=pathToken(prior);
 assert.ok(Object.isFrozen(proof));assert.ok(Object.isFrozen(token));
 assert.deepEqual(Object.keys(token),[]);
 assert.deepEqual(proof,{previous:token,expired:3,retained:29});
 assert.equal(proof.previous,token);assert.notEqual(token,prior);assert.notEqual(token,coordinates);
 assert.equal(pathTransition(prior),undefined);
 for(const [mark,expired,retained] of [[next,2,29],[next,3,28],[next,-1,33],[next,32,0],[next,3,29.5],[prior,0,32],[{...next,color:'blue'},3,29],[{...next,radius:3},3,29]]){
  assert.throws(()=>recordPathTransition(mark,prior,expired,retained),{name:'Error',message:'Invalid native path transition'});
 }
 assert.equal(pathTransition(next),proof);
 // Polygon closure vertices are not part of the retained core.
 const polygon={type:'polygon',color:'red',coordinates:new Float64Array(12)};
 const changed={...polygon,coordinates:new Float64Array(14)};
 assert.equal(pathCoreCount(polygon),4);assert.equal(pathCoreCount(changed),5);
 recordPathTransition(changed,polygon,1,3);
 assert.deepEqual(pathTransition(changed),{previous:pathToken(polygon),expired:1,retained:3});
});
