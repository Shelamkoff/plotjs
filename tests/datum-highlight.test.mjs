import {test} from 'node:test';
import assert from 'node:assert/strict';
import {datumMarker} from '../dist/datum-highlight.js';
const frame={width:400,height:300,plot:{x:50,y:20,width:300,height:240}};
const at=(kind,values)=>datumMarker({kind,...values},frame);
test('highlight anchors point and circle centers without snapping offscreen geometry to edges',()=>{
 assert.deepEqual(at('point',{x:50,y:20}),{position:{x:50,y:20},radius:5});
 assert.deepEqual(at('circle',{x:200,y:140,radius:14}),{position:{x:200,y:140},radius:5});
 for(const g of [{kind:'point',x:49,y:20},{kind:'circle',x:49,y:140,radius:10},{kind:'circle',x:200,y:140,radius:0},{kind:'point',x:NaN,y:20},{kind:'point',x:Infinity,y:20}]){
  assert.equal(datumMarker(g,frame),undefined);
 }
});
test('bar highlight uses visible rectangle intersection and never highlights an empty intersection',()=>{
 assert.deepEqual(at('rect',{x:30,y:0,width:40,height:100}),{position:{x:60,y:60},radius:5});
 assert.deepEqual(at('rect',{x:340,y:250,width:40,height:100}),{position:{x:345,y:255},radius:5});
 assert.deepEqual(at('rect',{x:0,y:0,width:Number.MAX_VALUE,height:Number.MAX_VALUE}),{position:{x:200,y:140},radius:5});
 for(const g of [{x:10,y:20,width:40,height:100},{x:350,y:20,width:1,height:100},{x:50,y:20,width:0,height:1},{x:50,y:20,width:1,height:-1}]){
  assert.equal(at('rect',g),undefined);
 }
});
test('radial highlight uses annular midpoint and angular bisector including full sectors',()=>{
 for(const [inner,outer,start,sweep] of [[0,100,0,Math.PI/2],[50,100,Math.PI,Math.PI/2],[20,80,0,2*Math.PI],[10,100,5,1.5]]){
  const g={kind:'sector',x:200,y:140,innerRadius:inner,outerRadius:outer,startAngle:start,sweep};
  const m=datumMarker(g,frame),r=inner+(outer-inner)/2,a=start+sweep/2;
  assert.deepEqual(m,{position:{x:200+r*Math.cos(a),y:140+r*Math.sin(a)},radius:5});
 }
 assert.equal(at('sector',{x:200,y:140,innerRadius:10,outerRadius:100,startAngle:0,sweep:0}),undefined);
});
test('invalid or unrepresentable chart rectangles never produce nonfinite marker attributes',()=>{
 const g={kind:'point',x:0,y:0};
 for(const f of [{...frame,width:Infinity},{...frame,height:0},{...frame,plot:{x:Number.MAX_VALUE,y:0,width:1,height:1}},{...frame,plot:{x:0,y:0,width:Number.MIN_VALUE,height:1}},{...frame,plot:{x:0,y:0,width:Infinity,height:1}}]){
  assert.equal(datumMarker(g,f),undefined);
 }
 assert.deepEqual(datumMarker(g,{width:2,height:2,plot:{x:0,y:0,width:2,height:2}}),{position:{x:0,y:0},radius:.5});
});
