import {test} from 'node:test';
import assert from 'node:assert/strict';
import {solveViewportZoom,solveViewportPan,solveViewportPinch} from '../dist/index.js';

// Independent worked examples: the ordinary affine windows are
// translations of [32,96] on [0,128]. Logarithmic windows are powers
// of two with original exponents [4,12] on [0,16]. The first physical
// range [0,128] is translated by 16 pixels on every preview.
// No PlotJS scale, navigation helper or solver computes expectations.
const cases=[
 {kind:'linear',full:[0,128],domain:[32,96],zoom:[[48,80],[52,84]],pan:[[16,80],[24,88]],pinch:[[40,72],[44,76]],
  exterior:{zoom:[32,64],pan:[40,104],pinch:[32,64]}},
 {kind:'time',full:[-128,0],domain:[-96,-32],zoom:[[-80,-48],[-76,-44]],pan:[[-112,-48],[-104,-40]],pinch:[[-88,-56],[-84,-52]],
  exterior:{zoom:[-96,-64],pan:[-88,-24],pinch:[-96,-64]}},
 {kind:'category',full:[-.5,127.5],domain:[31.5,95.5],zoom:[[47.5,79.5],[51.5,83.5]],pan:[[15.5,79.5],[23.5,87.5]],pinch:[[39.5,71.5],[43.5,75.5]],
  exterior:{zoom:[31.5,63.5],pan:[39.5,103.5],pinch:[31.5,63.5]}},
 {kind:'log',full:[1,65536],domain:[16,4096],zoom:[[64,1024],[64*Math.SQRT2,1024*Math.SQRT2]],pan:[[4,1024],[8,2048]],pinch:[[32,512],[32*Math.SQRT2,512*Math.SQRT2]],
  exterior:{zoom:[16,256],pan:[32,8192],pinch:[16,256]}}
];
function axisOf(c){
 return Object.freeze({kind:c.kind,fullDomain:Object.freeze(c.full.slice()),domain:Object.freeze(c.domain.slice()),range:Object.freeze([0,128])});
}
function bounds(actual,expected,kind){
 assert.equal(actual.length,2);assert.ok(Object.isFrozen(actual));
 for(let i=0;i<2;i++){
  if(kind==='log')assert.ok(Math.abs(actual[i]-expected[i])<=expected[i]*2e-13,JSON.stringify({actual,expected}));
  else assert.equal(actual[i],expected[i]);
 }
}
function residual(actual,expected,kind){
 if(kind==='log')assert.ok(Math.abs(actual-expected)<=1e-10,JSON.stringify({actual,expected}));
 else assert.equal(actual,expected);
}
function solve(operation,axis,options,exterior=false){
 if(operation==='zoom')return solveViewportZoom(axis,2,{position:exterior?-16:64,...options});
 const positions=exterior?{sourcePosition:-16,targetPosition:-32}:{sourcePosition:64,targetPosition:96};
 return operation==='pan'?solveViewportPan(axis,{...positions,...options}):solveViewportPinch(axis,2,{...positions,...options});
}
for(const c of cases)for(const operation of ['zoom','pan','pinch']){
 test(c.kind+' '+operation+' evaluates independently derived windows after a layout translation',()=>{
  const axis=axisOf(c),seen=[];
  const result=solve(operation,axis,{nextRange:axis.range,previewRange(viewport){
   assert.ok(seen.length<2,'unexpected additional candidate');
   bounds(viewport,c[operation][seen.length],c.kind);seen.push(viewport);
   return [16,144];
  }});
  assert.equal(seen.length,2);assert.equal(result.passes,2);
  assert.equal(result.converged,true);assert.ok(Object.isFrozen(result));
  bounds(result.viewport,c[operation][1],c.kind);residual(result.pixelError,0,c.kind);
  // A one-pass solve must return the actual first candidate, whose
  // old virtual anchor was translated by exactly 16 pixels.
  const limited=solve(operation,axis,{nextRange:axis.range,maxPasses:1,previewRange:()=>[16,144]});
  bounds(limited.viewport,c[operation][0],c.kind);residual(limited.pixelError,16,c.kind);
  assert.equal(limited.converged,false);assert.equal(limited.passes,1);
  assert.deepEqual(axis.domain,c.domain);assert.deepEqual(axis.fullDomain,c.full);
 });
 test(c.kind+' '+operation+' distinguishes a clamped wheel anchor from a virtual exterior drag anchor',()=>{
  const axis=axisOf(c),seen=[];
  const result=solve(operation,axis,{nextRange:axis.range,previewRange(viewport){seen.push(viewport);return axis.range;}},true);
  assert.equal(seen.length,1);assert.equal(result.passes,1);
  bounds(result.viewport,c.exterior[operation],c.kind);
  residual(result.pixelError,operation==='zoom'?16:0,c.kind);
  assert.equal(result.converged,operation!=='zoom');
  assert.deepEqual(axis.domain,c.domain);
 });
}
test('time quantizes endpoints but scores the continuous virtual anchor, with positive-infinity ties',()=>{
 const axis=Object.freeze({kind:'time',fullDomain:Object.freeze([-16,16]),domain:Object.freeze([-3,1]),range:Object.freeze([0,100])});
 const opts={nextRange:axis.range,previewRange:()=>axis.range};
 // A 37.5-pixel cursor represents -1.5 ms, not the integer -1.
 // Zoom proposes [-2.25,-0.25], quantizes to [-2,0], then
 // projects the original -1.5 ms to 25 pixels (error 12.5).
 assert.deepEqual(solveViewportZoom(axis,2,{...opts,position:37.5}),
  {viewport:[-2,0],pixelError:12.5,converged:false,passes:1});
 // The midpoint tie above is useful for the quantization contract, but
 // its absolute residual is symmetric under rounding -1.5 to -1.
 // At 31.25 pixels the virtual anchor is -1.75 ms; the unrounded
 // window [-2.375,-0.375] quantizes to [-2,0]. Its projected anchor
 // is 12.5 pixels, not the 0 pixels of an integer-rounded anchor.
 assert.deepEqual(solveViewportZoom(axis,2,{...opts,position:31.25}),
  {viewport:[-2,0],pixelError:18.75,converged:false,passes:1});
 // Pinch proposes [-2.5,-0.5]. Both endpoints round toward +Infinity.
 // The virtual source remains -1.5 ms, yielding 25 instead of 50.
 assert.deepEqual(solveViewportPinch(axis,2,{...opts,sourcePosition:37.5,targetPosition:50}),
  {viewport:[-2,0],pixelError:25,converged:false,passes:1});
 assert.deepEqual(solveViewportPan(axis,{...opts,sourcePosition:50,targetPosition:37.5}),
  {viewport:[-2,2],pixelError:12.5,converged:false,passes:1});
 let calls=0;
 assert.deepEqual(solveViewportPan(axis,{...opts,sourcePosition:50,targetPosition:62.5,previewRange(){calls++;return axis.range;}}),
  {viewport:[-3,1],pixelError:12.5,converged:false,passes:0});
 assert.equal(calls,0);assert.deepEqual(axis.domain,[-3,1]);
});

test('wheel zoom preserves sub-millisecond anchors at large epoch offsets',()=>{
 const base=8_000_000_000_000_000;
 const axis={kind:'time',fullDomain:[base,base+8],domain:[base,base+8],range:[0,80]};
 // The cursor is 2.75 ms past the origin. Integer endpoints [1,5]
 // put it 1.75 ms into a 4 ms window, at pixel 35.
 const result=solveViewportZoom(axis,2,{position:27.5,nextRange:axis.range,previewRange:()=>axis.range});
 assert.deepEqual(result,{viewport:[base+1,base+5],pixelError:7.5,converged:false,passes:1});
});

test('pan measures the residual before rounding a large absolute pixel coordinate',()=>{
 const base=1e16;
 const axis={kind:'linear',fullDomain:[-8,8],domain:[0,8],range:[base,base+8]};
 // Source value 2 lands halfway across the new six-pixel range.
 // Its offset is 3, one pixel short of the requested offset of 4.
 const result=solveViewportPan(axis,{sourcePosition:base+2,targetPosition:base+4,
  nextRange:axis.range,previewRange:()=>[base,base+6],maxPasses:1});
 assert.deepEqual(result,{viewport:[-2,6],pixelError:1,converged:false,passes:1});
});
