import { test } from 'node:test';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
import { buildScene, createRegistry, createChartEngine, createHitIndex, NO_POINT } from '../dist/index.js';
import { createChart } from '../dist/canvas.js';
const point = (x,y) => ({x,y});
const series = (kind,data,extra={}) => ({id:'s',kind,data,...extra});
const spec = (s,extra={}) => ({width:640,height:320,series:[s],...extra});
const sample = spec(series('line',[point(0,1),point(1,2)]));
function canvasFixture() {
  const ctx=new Proxy({fillStyle:'#000000',font:'10px sans-serif'},{get(t,k){return k in t?t[k]:(()=>{});},set(t,k,v){if(v!=='invalid-paint'&&v!=='invalid-font')t[k]=v;return true;}});
  return {width:300,height:150,getContext(){return ctx;}};
}
test('area includes baseline and separates gaps, even below zero',()=>{
  const s=buildScene(spec(series('area',[point(0,-2),point(1,3),point(2,null),point(3,4)],{baseline:10})));
  assert.deepEqual(s.yScale.domain,[-2,10]);
  const [fill,line,dot]=s.marks;
  assert.equal(fill.type,'polygon');assert.equal(line.type,'polyline');assert.equal(dot.type,'dots');
  assert.deepEqual([...fill.coordinates],[s.xScale.map(0),s.yScale.map(10),s.xScale.map(0),s.yScale.map(-2),s.xScale.map(1),s.yScale.map(3),s.xScale.map(1),s.yScale.map(10)]);
  assert.throws(()=>buildScene(spec(series('area',[point(2,1),point(1,2)]))),/order/i);
  assert.deepEqual(buildScene(spec(series('area',[point(0,null)]))).yScale.domain,[0,1]);
});
test('bar geometry includes baseline and does not clip edge bars',()=>{
  const s=buildScene(spec(series('bar',[point(0,-3),point(1,0),point(2,7)],{style:{barWidth:20}})));
  assert.deepEqual(s.yScale.domain,[-3,7]);const m=s.marks[0],base=s.yScale.map(0);assert.equal(m.type,'rects');
  assert.deepEqual([...m.coordinates],[s.plot.x,base,20,s.yScale.map(-3)-base,s.xScale.map(1)-10,base,20,0,s.plot.x+s.plot.width-20,s.yScale.map(7),20,base-s.yScale.map(7)]);
  assert.throws(()=>buildScene(spec(series('bar',[point(1,2)],{style:{barWidth:1000}}))),/padding/i);
});
test('registry captures callback and scene detaches plugin buffer',()=>{
  const buffer=new Float64Array([1,2]);const d={build(){return [{type:'dots',coordinates:buffer,color:'red',radius:1}];}};
  const r=createRegistry().register('custom',d);d.build=()=>[];
  const s=buildScene(spec(series('custom',[point(1,2)])),r);buffer[0]=99;
  assert.equal(s.marks[0].coordinates[0],1);
});
test('invalid plugin measurements and rectangle extents fail',()=>{
  for(const [measurement,message] of [[{yValues:[Infinity]},'Expected a finite number'],
   [{xPadding:-1},'Invalid X padding'],[{xPadding:10000},'X padding exhausts plot width']]){
    let built=0;
    const r=createRegistry().register('custom',{measure(){return measurement;},build(){built++;return [];}});
    assert.throws(()=>buildScene(spec(series('custom',[])),r),{name:'RangeError',message});
    assert.equal(built,0);
  }
  const r=createRegistry().register('custom',{build(){return [{type:'rects',coordinates:new Float64Array([0,0,-1,2]),color:'red'}];}});
  assert.throws(()=>buildScene(spec(series('custom',[])),r),{name:'RangeError',message:'Invalid rectangle extent'});
});
test('generic engine owns renderer, snapshots scene and rejects reentry',()=>{
  let chart,disposed=0,fail=false;
  const renderer={render(){if(chart){assert.throws(()=>chart.destroy(),/busy/i);assert.throws(()=>chart.update(sample),/busy/i);if(fail)throw new Error('device');}},destroy(){disposed++;}};
  chart=createChartEngine(sample,renderer);
  const snapshot=chart.getScene();snapshot.marks[0].coordinates[0]=123;
  assert.notEqual(chart.getScene().marks[0].coordinates[0],123);
  chart.update({...sample,width:800});fail=true;assert.throws(()=>chart.update(sample),/device/);assert.equal(chart.getScene().width,800);
  chart.destroy();chart.destroy();assert.equal(disposed,1);assert.throws(()=>chart.getScene(),/destroyed/i);
});
test('invalid initial chart fails before rendering and releases its renderer once',()=>{
  let rendered=0,disposed=0;
  assert.throws(()=>createChartEngine({...sample,width:1},{render(){rendered++;},destroy(){disposed++;}}),RangeError);
  assert.equal(rendered,0,'invalid initial scene reached renderer');
  assert.equal(disposed,1);
});
test('canvas ownership and invalid paint failure are recoverable',()=>{
  const canvas=canvasFixture();assert.throws(()=>createChart(canvas,{...sample,theme:{background:'invalid-paint'}}),/paint/i);assert.equal(canvas.width,300);
  const chart=createChart(canvas,sample);assert.throws(()=>createChart(canvas,sample),/owned/i);
  assert.throws(()=>chart.update({...sample,width:800,theme:{font:'invalid-font'}}),/font/i);assert.equal(canvas.width,640);assert.equal(chart.getScene().width,640);
  chart.destroy();createChart(canvas,sample).destroy();
});
test('canvas renders filled area and rectangle marks, not accidental scatter paths',()=>{
  const calls=[];
  const ctx=new Proxy({}, {get(t,k){return k in t?t[k]:(...args)=>calls.push([k,...args]);},set(t,k,v){t[k]=v;return true;}});
  const canvas={width:1,height:1,getContext(){return ctx;}};
  const chart=createChart(canvas,spec(series('area',[point(0,-1),point(1,2)])));
  assert.ok(calls.some(c=>c[0]==='closePath'));assert.ok(calls.some(c=>c[0]==='fill'));assert.ok(!calls.some(c=>c[0]==='arc'));
  calls.length=0;chart.update(spec(series('bar',[point(0,-1),point(1,2)])));
  const rects=calls.filter(c=>c[0]==='fillRect');const coords=chart.getScene().marks[0].coordinates;
  assert.deepEqual(rects.slice(1).map(c=>c.slice(1)),[[...coords.slice(0,4)],[...coords.slice(4)]]);
  chart.destroy();
});
test('format callbacks cannot reenter an update, and cleanup failures are terminal',()=>{
  const renderer={render(){},destroy(){throw Error('cleanup');}};
  const chart=createChartEngine(sample,renderer);
  chart.update({...sample,xAxis:{format(n){assert.throws(()=>chart.update(sample),/busy/);assert.throws(()=>chart.destroy(),/busy/);return String(n);}}});
  assert.throws(()=>chart.destroy(),/cleanup/);chart.destroy();assert.throws(()=>chart.getScene(),/destroyed/);
});
test('non-Float64 plugin buffers do not become valid by copying',()=>{
  const r=createRegistry().register('array',{build(){return [{type:'dots',coordinates:[1,2],radius:1,color:'red'}];}});
  assert.throws(()=>buildScene(spec(series('array',[])),r),/coordinate buffer/);
});
test('same-paint sentinel values remain valid',()=>{
  const canvas=canvasFixture();
  createChart(canvas,{...sample,theme:{background:'#010203',foreground:'#040506',font:'10px sans-serif'}}).destroy();
});


test('custom mark buffers and pick mappings work across realms and remain detached',()=>{
 const coordinatesFor=type=>({polyline:[100,100,150,150],dots:[100,100,150,150],circles:[100,100,4,150,150,5],rects:[100,100,4,7,150,150,5,8],polygon:[100,100,150,100,150,150]})[type];
 const foreign=runInNewContext('({Float64Array,Uint32Array})');
 for(const orientation of ['vertical','horizontal'])for(const type of ['polyline','dots','circles','rects','polygon']){
  const values=coordinatesFor(type),conf=spec(series('foreign',[point(0,1),point(1,2)]),{hitTesting:true,orientation});
  const base={type,color:'red',...(type==='polyline'?{lineWidth:1}:type==='dots'?{radius:2}:{})};
  const getMark=(coordinates,indices)=>({...base,coordinates,...(type==='polygon'?{}:{pointIndices:indices})});
  const make=mark=>buildScene(conf,createRegistry().register('foreign',{build(){return [mark]}}));
  const baseline=make(getMark(Float64Array.from(values),Uint32Array.of(0,NO_POINT)));
  for(const [CoordinateArray,MappingArray] of [[foreign.Float64Array,Uint32Array],[Float64Array,foreign.Uint32Array],[foreign.Float64Array,foreign.Uint32Array]]){
   const buffer=CoordinateArray.from([9,...values,9]),mapping=MappingArray.of(99,0,NO_POINT,99);
   const coords=buffer.subarray(1,-1),indices=mapping.subarray(1,-1);
   const scene=make(getMark(coords,indices));
   assert.deepEqual(scene.marks,baseline.marks);
   assert.deepEqual(scene.hitTargets,baseline.hitTargets);
   assert.ok(scene.marks[0].coordinates instanceof Float64Array);
   assert.notEqual(scene.marks[0].coordinates.buffer,buffer.buffer);
   buffer.fill(9);mapping.fill(99);
   assert.deepEqual(scene.marks,baseline.marks);
   assert.deepEqual(scene.hitTargets,baseline.hitTargets);
   const target=scene.hitTargets[0];
   if(target){
    const {x,y}=target.geometry;
    assert.deepEqual(createHitIndex(scene).hitTest(x,y,0)?.source,target.source);
   }
  }
 }
});

test('custom foreign mark buffers require genuine declared typed array kinds',()=>{
 const foreign=runInNewContext('({Float32Array,Float64Array,Uint8Array,Uint32Array})');
 const conf=spec(series('foreign',[point(0,1)]),{hitTesting:true});
 const build=(coordinates,pointIndices)=>buildScene(conf,createRegistry().register('foreign',{build(){return [{type:'dots',color:'red',radius:2,coordinates,pointIndices}]}}));
 for(const coordinates of [foreign.Float32Array.of(100,100),[100,100],{0:100,1:100,length:2,[Symbol.toStringTag]:'Float64Array'},Object.create(Float64Array.prototype),new Proxy(foreign.Float64Array.of(100,100),{})]){
  assert.throws(()=>build(coordinates,Uint32Array.of(0)),/Invalid coordinate buffer/);
 }
 for(const indices of [foreign.Uint8Array.of(0),[0],{0:0,length:1,[Symbol.toStringTag]:'Uint32Array'},Object.create(Uint32Array.prototype),new Proxy(foreign.Uint32Array.of(0),{})]){
  assert.throws(()=>build(Float64Array.of(100,100),indices),/Invalid pointIndices/);
 }
});
