import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,createRegistry,buildScene} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {pathReuse,pathTransition} from '../dist/path-transition.js';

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
