import {test} from 'node:test';
import assert from 'node:assert/strict';
import {solveViewportZoom,solveViewportPan,solveViewportPinch} from '../dist/index.js';

// In data space the original window is [32,96], with 2 pixels per
// data unit, and the virtual anchor at pixel 64 is exactly 64.
// A returned preview range is a translation of the original [0,128].
// Successive translations of 16,32,80 pixels yield errors 16,16,48
// for the three proposed windows, independently of any PlotJS scale.
const axis=Object.freeze({kind:'linear',fullDomain:Object.freeze([0,128]),domain:Object.freeze([32,96]),range:Object.freeze([0,128])});
const cases=[
 {name:'zoom',target:64,solve:options=>solveViewportZoom(axis,2,{position:64,...options}),windows:[[48,80],[52,84],[56,88]]},
 {name:'pan',target:112,solve:options=>solveViewportPan(axis,{sourcePosition:64,targetPosition:112,...options}),windows:[[8,72],[16,80],[24,88]]},
 {name:'pinch',target:80,solve:options=>solveViewportPinch(axis,2,{sourcePosition:64,targetPosition:80,...options}),windows:[[44,76],[48,80],[52,84]]}
];
const ranges=[[16,144],[32,160],[80,208]];
function evaluate(c,{tolerance=0,maxPasses=3,previews=ranges}={}){
 const calls=[];
 const result=c.solve({nextRange:axis.range,tolerance,maxPasses,previewRange:viewport=>{
  const i=calls.length;
  assert.ok(Object.isFrozen(viewport));
  assert.ok(i<previews.length,'unexpected additional preview');
  assert.deepEqual(viewport,c.windows[i]);calls.push(viewport);
  return previews[i];
 }});
 return {result,calls};
}
for(const c of cases){
 test(c.name+' preserves the earliest best evaluated candidate despite equal and worse subsequent errors',()=>{
  const {result,calls}=evaluate(c);
  assert.deepEqual(calls,c.windows);
  // Independently project the original anchor onto each returned range.
  const errors=calls.map(([a,b],i)=>Math.abs(ranges[i][0]+128*(64-a)/(b-a)-c.target));
  assert.deepEqual(errors,[16,16,48]);
  assert.deepEqual(result,{viewport:c.windows[0],pixelError:16,converged:false,passes:3});
  assert.ok(Object.isFrozen(result)&&Object.isFrozen(result.viewport));
 });
 test(c.name+' treats tolerance as inclusive and stops without evaluating another candidate',()=>{
  const {result,calls}=evaluate(c,{tolerance:16});
  assert.deepEqual(calls,[c.windows[0]]);
  assert.deepEqual(result,{viewport:c.windows[0],pixelError:16,converged:true,passes:1});
 });
 test(c.name+' obeys the actual preview budget and discards a previously evaluated result when a later preview cancels',()=>{
  for(const maxPasses of [1,2]){
   const {result,calls}=evaluate(c,{maxPasses});
   assert.deepEqual(calls,c.windows.slice(0,maxPasses));
   assert.deepEqual(result,{viewport:c.windows[0],pixelError:16,converged:false,passes:maxPasses});
  }
  const {result,calls}=evaluate(c,{previews:[ranges[0],undefined]});
  assert.equal(result,undefined);assert.deepEqual(calls,c.windows.slice(0,2));
  assert.deepEqual(axis.domain,[32,96]);assert.deepEqual(axis.fullDomain,[0,128]);assert.deepEqual(axis.range,[0,128]);
 });
}
