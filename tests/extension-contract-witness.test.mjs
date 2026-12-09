import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildScene,createChartEngine,createRegistry} from '../dist/index.js';

const data=[{x:1,y:2},{x:3,y:4}];
const config={width:400,height:300,hitTesting:true,series:[{id:'custom',kind:'custom',data}]};
const original=[80,80,10,20,120,100,20,10];
const mapping=Uint32Array.of(0,1);
function fixture(){
 let coordinates=Float64Array.from(original),measurement={},builds=0,renders=0,updates=0,disposed=0;
 const registry=createRegistry().register('custom',{
  measure(){return measurement;},
  build(){builds++;return [{type:'rects',coordinates,color:'red',pointIndices:mapping}];}
 });
 const chart=createChartEngine(config,{render(){renders++;},destroy(){disposed++;}},registry);
 chart.on('update',()=>updates++);
 return {chart,registry,setMeasurement(value){measurement=value;},setCoordinates(value){coordinates=Float64Array.from(value);},get coordinates(){return coordinates;},counts(){return {builds,renders,updates,disposed};}};
}
function expectedTarget(i,rect){const [x,y,width,height]=rect;return {source:{kind:'cartesian',seriesId:'custom',pointIndex:i,point:data[i]},geometry:{kind:'rect',x,y,width,height}};}

test('every extension rectangle is validated before rendering; a late invalid rectangle cannot change committed geometry or hits',()=>{
 const f=fixture(),{chart}=f;
 try{
  const frame=chart.getFrame(),scene=chart.getScene();
  const targets=[expectedTarget(0,original.slice(0,4)),expectedTarget(1,original.slice(4))];
  const query=[130,105,0],hit={...targets[1],distance:0};
  assert.deepEqual(scene.marks[0].coordinates,Float64Array.from(original));
  assert.deepEqual(scene.hitTargets,targets);assert.deepEqual(chart.hitTest(...query),hit);
  for(const tail of [[120,100,-1,10],[120,100,20,-1],[120,100,0,0],[Number.MAX_VALUE,100,Number.MAX_VALUE,10],[120,Number.MAX_VALUE,20,Number.MAX_VALUE]]){
   f.setCoordinates([...original.slice(0,4),...tail]);
   assert.throws(()=>buildScene(config,f.registry),{name:'RangeError',message:/Invalid rectangle extent/});
   assert.throws(()=>chart.update({...config,width:480}),{name:'RangeError',message:/Invalid rectangle extent/});
   assert.equal(chart.getFrame(),frame);assert.deepEqual(chart.getScene(),scene);
   assert.equal(chart.getHitTargetCount(),2);assert.deepEqual(chart.getHitTargetAt(1),targets[1]);
   assert.deepEqual(chart.hitTest(...query),hit);
   assert.equal(f.counts().renders,1);assert.equal(f.counts().updates,0);assert.equal(f.counts().disposed,0);
  }
  // Single-axis zero extents are legal. Preserve those inputs and allow
  // a valid update after every rejected candidate.
  const next=[80,80,0,20,160,100,20,0];f.setCoordinates(next);
  chart.update({...config,width:480});
  assert.notEqual(chart.getFrame(),frame);assert.equal(chart.getFrame().width,480);
  assert.deepEqual(chart.getScene().marks[0].coordinates,Float64Array.from(next));
  assert.deepEqual(chart.getScene().hitTargets,[expectedTarget(0,next.slice(0,4)),expectedTarget(1,next.slice(4))]);
  assert.deepEqual(chart.hitTest(170,100,0),{...expectedTarget(1,next.slice(4)),distance:0});
  assert.equal(chart.hitTest(...query),undefined);
  f.coordinates.fill(999);
  assert.deepEqual(chart.getScene().marks[0].coordinates,Float64Array.from(next));
  assert.deepEqual(scene.marks[0].coordinates,Float64Array.from(original));
  assert.deepEqual(f.counts(),{builds:12,renders:2,updates:1,disposed:0});
 }finally{chart.destroy();}
 assert.equal(f.counts().disposed,1);
});

test('invalid extension measurements reject before geometry construction and successful measurement controls the public scale',()=>{
 const f=fixture(),{chart}=f;
 try{
  const frame=chart.getFrame(),scene=chart.getScene(),hit=chart.hitTest(130,105,0);
  const cases=[
   [{xPadding:-1},/Invalid X padding/], [{yPadding:NaN},/Invalid Y padding/],
   [{xPadding:10000},/X padding exhausts/], [{yPadding:10000},/Y padding exhausts/],
   [{yValues:[Infinity]},/Expected a finite number/]
  ];
  for(const [measurement,message] of cases){
   f.setMeasurement(measurement);
   assert.throws(()=>chart.update({...config,width:480}),{name:'RangeError',message});
   assert.deepEqual(f.counts(),{builds:1,renders:1,updates:0,disposed:0});
   assert.equal(chart.getFrame(),frame);assert.deepEqual(chart.getScene(),scene);assert.deepEqual(chart.hitTest(130,105,0),hit);
  }
  f.setMeasurement({yValues:[-10,10],xPadding:10,yPadding:20});chart.update(config);
  const recovered=chart.getScene();assert.deepEqual(recovered.yScale.domain,[-10,10]);
  assert.deepEqual(recovered.xScale.range,[recovered.plot.x+10,recovered.plot.x+recovered.plot.width-10]);
  assert.deepEqual(recovered.yScale.range,[recovered.plot.y+recovered.plot.height-20,recovered.plot.y+20]);
  assert.deepEqual(f.counts(),{builds:2,renders:2,updates:1,disposed:0});
 }finally{chart.destroy();}
});
