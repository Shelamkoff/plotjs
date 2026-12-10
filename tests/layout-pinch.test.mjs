import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildScene,prepareViewportLayout,solveViewportPan,solveViewportPinch} from '../dist/index.js';

const close=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,JSON.stringify({a,b,tol}));
const axis={kind:'linear',fullDomain:[0,100],domain:[20,80],range:[0,100]};
const opts={sourcePosition:50,targetPosition:65,nextRange:axis.range,previewRange:()=>axis.range};
test('pinch combines magnification and midpoint translation in one bounded immutable viewport',()=>{
 const result=solveViewportPinch(axis,2,opts);
 close(result.viewport[0],30.5);close(result.viewport[1],60.5);close(result.pixelError,0);
 assert.equal(result.converged,true);assert.equal(result.passes,1);
 assert.ok(Object.isFrozen(result)&&Object.isFrozen(result.viewport));
 assert.deepEqual(solveViewportPinch(axis,1,opts),solveViewportPan(axis,opts));
 const out=solveViewportPinch(axis,.5,opts);
 assert.deepEqual(out.viewport,[0,100]);close(out.pixelError,15);assert.equal(out.converged,false);
 const still=solveViewportPinch(axis,1,{...opts,targetPosition:50,previewRange(){throw Error('must not preview');}});
 assert.deepEqual(still,{viewport:[20,80],pixelError:0,converged:true,passes:0});
});
test('pinch midpoint follows actual automatic insets on both orientations',()=>{
 for(const orientation of ['vertical','horizontal']){
  const spec={width:600,height:400,orientation,series:[{id:'p',kind:'line',data:[{x:0,y:0},{x:10,y:10}]}],
   xAxis:{domain:[0,10],ticks:5,format:v=>v>=9?'wide':'short'},axisLabelLayout:{autoInsets:true,measure:label=>label==='wide'?{width:200,height:120}:{width:20,height:12}}};
  const old=buildScene(spec),logical=s=>orientation==='horizontal'?s.yScale:s.xScale;
  const sourcePosition=logical(old).map(4),targetPosition=sourcePosition+20,prepared=prepareViewportLayout(spec);
  let calls=0;
  const result=solveViewportPinch(old.navigation.x,2,{sourcePosition,targetPosition,nextRange:old.navigation.x.range,previewRange:viewport=>{calls++;return prepared.preview(viewport).navigation.x.range;}});
  assert.equal(result.converged,true);assert.equal(result.passes,2);assert.equal(calls,2);
  const next=buildScene({...spec,xAxis:{...spec.xAxis,viewport:result.viewport}});
  assert.notDeepEqual(next.plot,old.plot);close(logical(next).map(4),targetPosition);
  close(next.navigation.x.domain[1]-next.navigation.x.domain[0],5);
 }
});
test('transformed pinch handles log, time, category and virtual exterior midpoints',()=>{
 for(const [kind,fullDomain,domain] of [
  ['linear',[0,100],[30,70]],['log',[1,1e8],[100,10000]],
  ['time',[0,10000000],[3000000,7000000]],['category',[-.5,99.5],[29.5,69.5]]
 ]){
  const a={kind,fullDomain,domain,range:[10,110]},targetRange=[20,120];
  const seen=[],result=solveViewportPinch(a,2,{sourcePosition:40,targetPosition:70,nextRange:a.range,previewRange:v=>{seen.push(v);return targetRange;}});
  // Source fraction .3, first target .6, then .5. The final
  // window has half the original span and starts .05 spans later.
  // Exterior fractions -.2 and -.4 cancel at factor 2.
  const wanted={
   linear:[[30,50],[32,52],[30,50]],
   log:[[100,1000],[10**2.1,10**3.1],[100,1000]],
   time:[[3000000,5000000],[3200000,5200000],[3000000,5000000]],
   category:[[29.5,49.5],[31.5,51.5],[29.5,49.5]]
  }[kind];
  function verify(actual,expected){
   for(let j=0;j<2;j++)close(actual[j],expected[j],kind==='log'?expected[j]*2e-13:1e-8);
   if(kind==='time')assert.deepEqual(actual,expected);
   assert.ok(Object.isFrozen(actual));
  }
  assert.equal(result.converged,true);assert.equal(result.passes,2);assert.equal(seen.length,2);
  verify(seen[0],wanted[0]);verify(seen[1],wanted[1]);verify(result.viewport,wanted[1]);close(result.pixelError,0,kind==='time'?.001:1e-8);
  const exterior=solveViewportPinch(a,2,{sourcePosition:-10,targetPosition:-30,nextRange:a.range,previewRange:()=>a.range});
  verify(exterior.viewport,wanted[2]);assert.equal(exterior.passes,1);assert.equal(exterior.converged,true);
  close(exterior.pixelError,0,kind==='time'?.001:1e-8);
 }
});
test('bounded pinch evaluates cyclic predictions, cancellation, full-domain and quantized no-op',()=>{
 const options={...opts,targetPosition:70};
 const calls=[];
 const result=solveViewportPinch(axis,2,{...options,previewRange:viewport=>{calls.push(viewport);return viewport[0]<35?[0,200]:[0,100];}});
 assert.equal(result.passes,2);assert.equal(calls.length,2);assert.equal(result.converged,false);
 close(result.viewport[0],39.5);close(result.viewport[1],69.5);close(result.pixelError,35);
 const limited=solveViewportPinch(axis,2,{...options,maxPasses:1,previewRange:()=>[0,200]});
 assert.equal(limited.passes,1);close(limited.pixelError,70);
 let previews=0;
 assert.equal(solveViewportPinch(axis,2,{...options,previewRange:()=>++previews===1?[0,200]:undefined}),undefined);assert.equal(previews,2);
 const full=solveViewportPinch({...axis,domain:[0,100]},.5,{...opts,previewRange(){throw Error('must not preview');}});
 assert.deepEqual(full,{viewport:[0,100],pixelError:15,converged:false,passes:0});
 const time={kind:'time',fullDomain:[0,10],domain:[3,4],range:[0,100]};
 const tiny=solveViewportPinch(time,100,{...opts,sourcePosition:50,targetPosition:50});
 assert.deepEqual(tiny,{viewport:[3,4],pixelError:0,converged:true,passes:0});
 const extreme=solveViewportPinch({...axis,fullDomain:[-Number.MAX_VALUE,Number.MAX_VALUE],domain:[-Number.MAX_VALUE,Number.MAX_VALUE]},2,{...opts,targetPosition:50});
 assert.ok(extreme.viewport.every(Number.isFinite)&&extreme.viewport[0]<extreme.viewport[1]);assert.ok(extreme.converged);
});
test('seeded affine pinch oracle checks residual, span and full-domain containment',()=>{
 let seed=0x9b7c463d;const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
 for(let i=0;i<800;i++){
  const a=20+rand()*20,b=a+20+rand()*20,range=[10,510],newRange=[20+rand()*30,460+rand()*30];
  const view={kind:'linear',fullDomain:[0,100],domain:[a,b],range};
  const sourcePosition=rand()*700-100,targetPosition=sourcePosition+(rand()-.5)*100,factor=.5+rand()*3;
  const result=solveViewportPinch(view,factor,{sourcePosition,targetPosition,nextRange:range,previewRange:()=>newRange});
  const [c,d]=result.viewport,observed=result.passes===0?range:newRange;
  assert.ok(c>=0&&d<=100&&c<d&&result.passes<=6);
  if(result.passes>0)close(d-c,Math.min(100,(b-a)/factor));
  const value=a+(b-a)*(sourcePosition-range[0])/(range[1]-range[0]);
  const pixel=observed[0]+(value-c)/(d-c)*(observed[1]-observed[0]);
  close(result.pixelError,Math.abs(pixel-targetPosition),1e-7);
 }
});
test('pinch validates its complete numeric and callback contract',()=>{
 for(const factor of [0,-1,NaN,Infinity,null,'2'])assert.throws(()=>solveViewportPinch(axis,factor,opts),RangeError);
 for(const bad of [{sourcePosition:Infinity},{targetPosition:NaN},{maxPasses:0},{maxPasses:9},{tolerance:-1},{nextRange:[1,1]},{previewRange:()=>[0,Infinity]}])assert.throws(()=>solveViewportPinch(axis,2,{...opts,...bad}),RangeError);
 for(const bad of [{previewRange:null},{previewRange:()=>null},{nextRange:[0]}])assert.throws(()=>solveViewportPinch(axis,2,{...opts,...bad}),TypeError);
 assert.throws(()=>solveViewportPinch({...axis,fullDomain:[0,50]},2,opts),RangeError);
});
