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
