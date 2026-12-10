import {test} from 'node:test';
import assert from 'node:assert/strict';
import {zoomViewport,panViewport,solveViewportZoom,solveViewportPan,solveViewportPinch} from '../dist/index.js';
import {exactViewportBounds} from '../dist/affine-fallback.js';
const max=Number.MAX_VALUE,min=Number.MIN_VALUE;
const axis={kind:'linear',fullDomain:[-max,max],domain:[1,5],range:[0,100]};
const options={sourcePosition:50,targetPosition:75,nextRange:axis.range,previewRange:()=>axis.range};
test('affine navigation preserves representable local windows even when normalized endpoints coincide',()=>{
 assert.deepEqual(zoomViewport(axis,2),[2,4]);assert.deepEqual(zoomViewport(axis,.5),[-1,7]);
 assert.deepEqual(panViewport(axis,1),[5,9]);assert.deepEqual(panViewport(axis,-1),[-3,1]);
 assert.deepEqual(zoomViewport(axis,2,0),[1,3]);assert.deepEqual(zoomViewport(axis,2,1),[3,5]);
 const zoom=solveViewportZoom(axis,2,{position:50,nextRange:axis.range,previewRange:()=>axis.range});
 assert.deepEqual(zoom.viewport,[2,4]);assert.equal(zoom.converged,true);assert.equal(zoom.pixelError,0);
 const pan=solveViewportPan(axis,options);assert.deepEqual(pan.viewport,[0,4]);assert.equal(pan.converged,true);
 const pinch=solveViewportPinch(axis,2,options);assert.deepEqual(pinch.viewport,[1.5,3.5]);assert.equal(pinch.converged,true);
 const shifted=solveViewportPinch(axis,2,{...options,previewRange:()=>[10,90]});
 assert.deepEqual(shifted.viewport,[1.375,3.375]);assert.equal(shifted.converged,true);
});
test('exact local affine fallback handles subnormals, cancellation, bounds and collapse',()=>{
 const tiny={...axis,domain:[min,5*min]};
 assert.deepEqual(zoomViewport(tiny,2),[2*min,4*min]);
 assert.deepEqual(panViewport(tiny,1),[5*min,9*min]);
 const collapsed={...axis,domain:[min,2*min]};
 assert.deepEqual(zoomViewport(collapsed,100),collapsed.domain);
 const right={...axis,fullDomain:[-max,10],domain:[1,5]};
 assert.deepEqual(panViewport(right,100),[6,10]);
 const left={...axis,fullDomain:[-10,max],domain:[1,5]};
 assert.deepEqual(panViewport(left,-100),[-10,-6]);
 assert.deepEqual(zoomViewport({...axis,domain:[-1,1]},min),[-max,max]);
 // Exact cancellation in numerator with a finite result.
 assert.deepEqual(exactViewportBounds([-max,max],[0,2],2,max,max,false),[0,2]);
 assert.deepEqual(exactViewportBounds([-max,max],[0,2],1,max,max,false),[0,2]);
});
test('near-collapsed normalized windows use exact affine endpoints and retain the category contract',()=>{
 const narrow={kind:'linear',fullDomain:[-1e18,1e18],domain:[1e5,1e5+4],range:[0,100]};
 assert.deepEqual(zoomViewport(narrow,2),[100001,100003]);
 assert.deepEqual(panViewport(narrow,.25),[100001,100005]);
 const category={...narrow,kind:'category',fullDomain:[-.5,1e9-.5],domain:[100000000.125,100000000.375]};
 assert.deepEqual(panViewport(category,1),[100000000.375,100000000.625]);
 assert.deepEqual(zoomViewport(category,2),[100000000.1875,100000000.3125]);
});
test('extreme UTC windows round exactly once to integer milliseconds including negative ties',()=>{
 const fullDomain=[-8640000000000000,8640000000000000];
 const time={kind:'time',fullDomain,domain:[8639999999999900,8639999999999904],range:[0,100]};
 assert.deepEqual(zoomViewport(time,2),[8639999999999901,8639999999999903]);
 assert.deepEqual(panViewport(time,.25),[8639999999999901,8639999999999905]);
 const positive={...time,domain:[8639999999999900,8639999999999901]};
 assert.deepEqual(panViewport(positive,.49),positive.domain);
 assert.deepEqual(panViewport(positive,.5),[8639999999999901,8639999999999902]);
 const negative={...time,domain:[-8639999999999901,-8639999999999900]};
 assert.deepEqual(panViewport(negative,-.5),negative.domain);
 assert.deepEqual(panViewport(negative,-.51),[-8639999999999902,-8639999999999901]);
 assert.deepEqual(zoomViewport({...time,domain:[0,1]},100),[0,1]);
});

test('narrow UTC viewport zoom and pan preserve exact rational endpoints before quantization and clamp',()=>{
 const limit=8640000000000000,fullDomain=Object.freeze([-limit,limit]);
 const domains=[[-limit,-limit+17],[-limit+23,-limit+24],[-3,4],[-1,0],[0,1],
  [limit-31,limit-13],[limit-1,limit]];
 // Each fraction is expressed over 4. A zoom factor is F/G.
 // Compute the unrounded window over 4*F, clamp there, and
 // quantize the final endpoints toward +Infinity on half ties.
 function oracle(domain,F,G,source,target){
  const a=BigInt(domain[0]),width=BigInt(domain[1])-a;
  const denom=4n*F,span=4n*width*G;
  const lower=-BigInt(limit)*denom,upper=BigInt(limit)*denom;
  if(span>=upper-lower)return [...fullDomain];
  const start=a*denom+width*(source*F-target*G);
  const ceiling=upper-span;
  const lo=start<lower?lower:start>ceiling?ceiling:start;
  function round(n){
   const x=2n*n+denom,d=2n*denom;
   return Number(x/d-(x<0n&&x%d!==0n?1n:0n));
  }
  const left=round(lo),right=round(lo+span);
  return left<right?[left,right]:[...domain];
 }
 let checked=0;
 for(const domain of domains)for(const range of [[0,100],[100,0]]){
  const view=Object.freeze({kind:'time',fullDomain,domain:Object.freeze(domain.slice()),range:Object.freeze(range.slice())});
  function verify(actual,expected){
   assert.deepEqual(actual,expected);assert.ok(Object.isFrozen(actual));
   assert.deepEqual(view.domain,domain);assert.deepEqual(view.fullDomain,[-limit,limit]);checked++;
  }
  for(const [F,G] of [[1n,4n],[1n,2n],[1n,1n],[2n,1n],[3n,1n],[16n,1n]]){
   for(const anchor of [0n,1n,2n,3n,4n])
    verify(zoomViewport(view,Number(F)/Number(G),Number(anchor)/4),oracle(domain,F,G,anchor,anchor));
  }
  for(const delta of [-400n,-4n,-3n,-2n,-1n,0n,1n,2n,3n,4n,400n])
   verify(panViewport(view,Number(delta)/4),oracle(domain,1n,1n,delta,0n));
 }
 assert.equal(checked,7*2*(6*5+11));
});
