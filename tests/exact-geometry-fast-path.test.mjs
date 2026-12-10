import {test} from 'node:test';
import assert from 'node:assert/strict';
import {exactAffine,exactEpochAffine,exactViewportBounds,exactLogAnchorResidual,exactRadialGap,exactSectorEdgeGap,exactRaySide,exactRectGap} from '../dist/affine-fallback.js';
const M=Number.MAX_VALUE,m=Number.MIN_VALUE,R=2**53;
test('zero dyadics do not alter signed-zero or nonzero arithmetic results',()=>{
 for(const z of [0,-0]){
  assert.equal(exactAffine(z,-1,1,-1,1),0);
  assert.equal(exactAffine(1,0,M,0,M),1);
  assert.equal(exactAffine(m,z,M,z,M),m);
  assert.equal(exactEpochAffine(.5,z,1,-1,0),0);
  assert.deepEqual(exactViewportBounds([-M,M],[z,1],2,.5,.5,false),[.25,.75]);
  assert.equal(exactLogAnchorResidual(z,1,1,z,[z,1],[z,1],z),0);
  assert.equal(exactRectGap(R+2,R,1.5),.5);
  assert.equal(exactRaySide(z,1,z,z,1,z),1);
 }
});
test('axis-aligned radial gaps use exact original differences in both directions',()=>{
 for(const inner of [false,true])for(const axis of [0,1])for(const sign of [-1,1]){
  const cx=axis===0?sign*R:0,cy=axis===1?sign*R:0;
  const x=axis===0?sign*(-2):0,y=axis===1?sign*(-2):0;
  assert.equal(exactRadialGap(x,y,cx,cy,R,inner),inner?0:2);
  assert.equal(exactRadialGap(0,0,cx,cy,R,inner),0);
  const px=axis===0?sign*1:0,py=axis===1?sign*1:0;
  assert.equal(exactRadialGap(px,py,cx,cy,R,inner),inner?1:0);
 }
 assert.equal(exactRadialGap(M,0,-M,0,M,false),M);
 assert.equal(exactRadialGap(M,0,-M,0,m,false),Infinity);
 assert.equal(exactRadialGap(0,0,0,0,m,true),m);
 assert.equal(exactRadialGap(m,0,0,0,0,false),m);
});
test('cardinal interior segment distance is the exact perpendicular coordinate difference',()=>{
 for(const [u,v] of [[1,0],[-1,0],[0,1],[0,-1]]){
  const [x,y]=u!==0?[u*4,m]:[m,v*4];
  assert.equal(exactSectorEdgeGap(x,y,0,0,u,v,1,8),m);
  assert.equal(exactSectorEdgeGap(u*4,v*4,0,0,u,v,1,8),0);
  // Endpoint branches still clamp, even though the direction is cardinal.
  assert.equal(exactSectorEdgeGap(u*12-v*3,v*12+u*3,0,0,u,v,1,8),5);
  assert.equal(exactSectorEdgeGap(-v*4,u*4,0,0,u,v,3,8),5);
 }
 assert.equal(exactSectorEdgeGap(4,M,0,-M,1,0,1,8),Infinity);
 assert.equal(exactSectorEdgeGap(4,R+2,0,R,1,0,1,8),2);
 assert.equal(exactSectorEdgeGap(R+2,4,R,0,0,1,1,8),2);
});
test('direct midpoint arithmetic retains ties-to-even across subnormal, binade and overflow transitions',()=>{
 // Direction .5 is an internal finite observed operand. These
 // endpoint examples give exact positive distances halfway between
 // neighboring binary64 values, not host hypot-based expectations.
 for(const [inner,expected] of [[m,m],[3*m,2*m],[5*m,2*m],[7*m,4*m]]){
  assert.equal(exactSectorEdgeGap(0,0,0,0,.5,0,inner,inner+2*m),expected);
 }
 assert.equal(exactSectorEdgeGap(-(2**-53),0,0,0,1,0,2-2**-52,2),2);
 const prev=M-2**971;
 assert.equal(exactSectorEdgeGap(-3*2**970,0,0,0,1,0,prev,M),Infinity);
 assert.equal(exactSectorEdgeGap(-(2**970),0,0,0,1,0,prev,M),prev);
 const normal=2**-1022;
 assert.equal(exactSectorEdgeGap(-m,0,0,0,.5,0,2*normal-2*m,2*normal),normal);
 // Noncardinal near tangent must still use exact squared comparisons.
 assert.equal(exactRadialGap(0,1,R,0,R,false),2**-54);
 assert.equal(exactRadialGap(0,m,1,0,1,false),m);
});

test('noncardinal exact radial and edge distances preserve 3-4-5 triangles across binary64 scales',()=>{
 // All fixtures are dyadic integers times a power of two, including
 // the subnormal lattice. The 3-4-5 triangle and orthogonal projection
 // give exact distances without hypot, sqrt or production helpers.
 let checked=0;
 for(const exponent of [-1074,-1022,-500,0,500,1018]){
  const unit=2**exponent,cx=8*unit,cy=-8*unit;
  for(const sx of [-1,1])for(const sy of [-1,1]){
   const x=cx+sx*3*unit,y=cy+sy*4*unit;
   assert.equal(exactRadialGap(x,y,cx,cy,4*unit,false),unit);
   assert.equal(exactRadialGap(x,y,cx,cy,5*unit,false),0);
   assert.equal(exactRadialGap(x,y,cx,cy,6*unit,true),unit);
   assert.equal(exactRadialGap(x,y,cx,cy,5*unit,true),0);
   assert.equal(exactRadialGap(x,y,cx,cy,4*unit,true),0);
   assert.equal(exactRadialGap(x,y,cx,cy,6*unit,false),0);
   checked+=6;
  }
  // Direction (3/4,1) has norm 5/4. The interior projection
  // (6,8) at t=8 is perpendicular to (4,-3); both endpoint
  // cases have distance five as well. Radii are parameter bounds.
  for(const sign of [-1,1]){
   const u=sign*.75,v=sign;
   const point=(x,y)=>[cx+sign*x*unit,cy+sign*y*unit];
   const edge=(x,y)=>exactSectorEdgeGap(...point(x,y),cx,cy,u,v,4*unit,12*unit);
   assert.equal(edge(10,5),5*unit);
   assert.equal(edge(2,11),5*unit);
   assert.equal(edge(0,0),5*unit);
   assert.equal(edge(12,16),5*unit);
   assert.equal(edge(6,8),0);
   // Exact determinant signs relative to the original center.
   const side=(x,y)=>exactRaySide(...point(x,y),cx,cy,u,v);
   assert.equal(side(6,8),0);
   assert.equal(side(6,9),1);
   assert.equal(side(6,7),-1);
   checked+=8;
  }
 }
 assert.equal(checked,240);
});
