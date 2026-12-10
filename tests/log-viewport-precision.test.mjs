import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LogScale,zoomViewport,panViewport,solveViewportZoom,solveViewportPan,solveViewportPinch,buildScene,prepareViewportLayout,previewChartLayout} from '../dist/index.js';
import {relativeLogOffsets} from '../dist/affine-fallback.js';

const min=Number.MIN_VALUE,max=Number.MAX_VALUE,eps=Number.EPSILON;
const axis={kind:'log',fullDomain:[min,max],domain:[1,1+64*eps],range:[0,100]};
const opts={sourcePosition:50,targetPosition:75,nextRange:axis.range,previewRange:()=>axis.range};
const close=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,JSON.stringify({a,b,tol}));
const bits=new DataView(new ArrayBuffer(8));
function advance(value,offset){bits.setFloat64(0,value);bits.setBigUint64(0,bits.getBigUint64(0)+BigInt(offset));return bits.getFloat64(0);}
function checked(view,window){
 assert.ok(Object.isFrozen(window));assert.ok(window[0]>=view.fullDomain[0]&&window[1]<=view.fullDomain[1]&&window[0]<window[1]);
 assert.ok(window.every(Number.isFinite));
}
test('local logarithmic windows remain navigable when full-domain normalized endpoints coincide',()=>{
 const full=new LogScale(axis.fullDomain,[0,1]);
 assert.equal(full.map(axis.domain[0]),full.map(axis.domain[1]));
 assert.deepEqual(zoomViewport(axis,2),[1+16*eps,1+48*eps]);
 assert.deepEqual(zoomViewport(axis,.5),[1-32*eps,1+96*eps]);
 assert.deepEqual(zoomViewport(axis,2,0),[1,1+32*eps]);
 assert.deepEqual(zoomViewport(axis,2,1),[1+32*eps,axis.domain[1]]);
 assert.deepEqual(panViewport(axis,1),[axis.domain[1],1+128*eps]);
 assert.deepEqual(panViewport(axis,-1),[1-64*eps,1]);
 const zoom=solveViewportZoom(axis,2,{position:50,nextRange:axis.range,previewRange:()=>axis.range});
 assert.deepEqual(zoom.viewport,[1+16*eps,1+48*eps]);assert.ok(zoom.converged);
 const pan=solveViewportPan(axis,opts);assert.deepEqual(pan.viewport,[1-16*eps,1+48*eps]);assert.ok(pan.converged);
 const pinch=solveViewportPinch(axis,2,opts);assert.deepEqual(pinch.viewport,[1+8*eps,1+40*eps]);assert.ok(pinch.converged);
});
test('log wheel scores the virtual cursor rather than rounding it to a data value',()=>{
 const view={...axis,domain:[1,1+4*eps]};
 const position=20;
 const result=solveViewportZoom(view,2,{position,nextRange:view.range,previewRange:()=>view.range});
 assert.deepEqual(result.viewport,[1,1+2*eps]);
 assert.equal(result.converged,false);
 const expected=Math.abs(100*(.2*Math.log1p(4*eps)/Math.log1p(2*eps))-20);
 close(result.pixelError,expected,1e-10);
 const rounded=new LogScale(view.domain,view.range).invert(position);
 const roundedError=Math.abs(new LogScale(result.viewport,view.range).map(rounded)-position);
 assert.ok(Math.abs(result.pixelError-roundedError)>1);
});
test('local logarithmic recovery clamps to exact boundaries and preserves unrepresentable windows',()=>{
 const lower={...axis,fullDomain:[1,max],domain:[1+32*eps,1+64*eps]};
 assert.deepEqual(panViewport(lower,-100),[1,1+32*eps]);
 const upper={...axis,fullDomain:[min,1+128*eps],domain:[1+64*eps,1+96*eps]};
 assert.deepEqual(panViewport(upper,100),[1+96*eps,1+128*eps]);
 assert.deepEqual(panViewport(lower,-max),[1,1+32*eps]);
 assert.deepEqual(panViewport(upper,max),[1+96*eps,1+128*eps]);
 const adjacent={...axis,domain:[1,1+eps]};
 assert.deepEqual(zoomViewport(adjacent,100),adjacent.domain);
 assert.deepEqual(zoomViewport(axis,min),axis.fullDomain);
 assert.deepEqual(zoomViewport(axis,1),axis.domain);
 assert.deepEqual(panViewport(axis,0),axis.domain);
});
test('local recovery retains representable narrow subnormal and maximum-value intervals',()=>{
 const sub=2**40*min,view={...axis,domain:[sub,sub+64*min]};
 assert.deepEqual(zoomViewport(view,2),[sub+16*min,sub+48*min]);
 assert.deepEqual(panViewport(view,1),[sub+64*min,sub+128*min]);
 const high={...axis,domain:[advance(max,-128),advance(max,-64)]};
 const narrowed=zoomViewport(high,2),shifted=panViewport(high,100);
 checked(high,narrowed);checked(high,shifted);
 assert.deepEqual(narrowed,[advance(max,-112),advance(max,-80)]);
 assert.deepEqual(shifted,[advance(max,-64),max]);
});
test('large common logarithmic shifts do not erase a small requested span',()=>{
 const view={...axis,domain:[1,1+1024*eps]},width=Math.log1p(1024*eps);
 for(const shift of [-600,-100,100,600]){
  const result=panViewport(view,shift/width);
  checked(view,result);assert.notDeepEqual(result,view.domain);
  close(Math.log(result[0]),shift,2e-12);
  const actual=Math.log1p((result[1]-result[0])/result[0]);
  assert.ok(Math.abs(actual-width)/width<.002,JSON.stringify({shift,width,actual}));
 }
 const [start,end]=relativeLogOffsets(1,2,max,max);
 assert.equal(start,max/2);assert.equal(end,max/2);
 assert.deepEqual(relativeLogOffsets(2,1,max,max),[0,0]);
});
test('prepared layout prediction recovers narrow log zoom/pan/pinch without changing the full domain',()=>{
 for(const orientation of ['vertical','horizontal']){
  const spec={width:720,height:540,orientation,series:[],xAxis:{scale:'log',domain:[min,max],viewport:axis.domain,ticks:'auto',tickSpacing:50,labelMaxWidth:'auto',labelRotation:'auto',
   format:v=>v>1+40*eps?'A long label for the right side':'short'},
   axisLabelLayout:{autoInsets:true,measure:s=>({width:s.length*8,height:16})}};
  const old=buildScene(spec),view=old.navigation.x,range=view.range,pos=(range[0]+range[1])/2;
  const prep=prepareViewportLayout(spec),predict=viewport=>prep.preview(viewport).navigation.x.range;
  const result=solveViewportPinch(view,2,{sourcePosition:pos,targetPosition:pos+10,nextRange:range,previewRange:predict});
  checked(view,result.viewport);assert.notDeepEqual(result.viewport,view.domain);assert.ok(result.passes>=1&&result.passes<=6);
  const fresh=previewChartLayout({...spec,xAxis:{...spec.xAxis,viewport:result.viewport}});
  assert.deepEqual(prep.preview(result.viewport),fresh);assert.deepEqual(fresh.navigation.x.fullDomain,[min,max]);
 }
});
test('ordinary logarithmic navigation keeps its normalized window policy with the current scale',()=>{
 const view={kind:'log',fullDomain:[1e-6,1e6],domain:[.01,100],range:[10,410]};
 const full=new LogScale(view.fullDomain,[0,1]),a=full.map(view.domain[0]),b=full.map(view.domain[1]);
 for(const factor of [.5,2,4])for(const anchor of [0,.3,1]){
  const span=(b-a)/factor;
  const expected=span>=1?full.domain:(()=>{const lo=Math.max(0,Math.min(1-span,a+(b-a)*anchor-span*anchor));return [full.invert(lo),full.invert(Math.min(1,lo+span))];})();
  assert.deepEqual(zoomViewport(view,factor,anchor),expected);
 }
});

test('ordinary logarithmic zoom and pan have independent exponent-space windows including full-domain clamps',()=>{
 // In a power-of-two domain logarithmic navigation is exactly
 // affine in the exponent. The expected exponents below are
 // computed without LogScale.map/invert or viewport helpers.
 const full=Object.freeze([2**-16,2**16]),domain=Object.freeze([2**-4,2**4]);
 for(const range of [[10,410],[410,10]]){
  const view=Object.freeze({kind:'log',fullDomain:full,domain,range:Object.freeze(range.slice())});
  function check(actual,left,width){
   assert.ok(Object.isFrozen(actual));checked(view,actual);
   if(width>=32){assert.deepEqual(actual,full);return;}
   const a=Math.max(-16,Math.min(16-width,left)),expected=[2**a,2**(a+width)];
   for(let i=0;i<2;i++)assert.ok(Math.abs(actual[i]-expected[i])<=expected[i]*2e-13,JSON.stringify({actual,expected,range}));
   if(a===-16)assert.equal(actual[0],full[0]);
   if(a+width===16)assert.equal(actual[1],full[1]);
  }
  for(const factor of [.25,.5,1,2,4,8]){
   const width=8/factor;
   for(const anchor of [0,.25,.5,.75,1])
    check(zoomViewport(view,factor,anchor),-4+8*anchor-width*anchor,width);
  }
  for(const delta of [-10,-2,-1,-.5,-.25,0,.25,.5,1,2,10])
   check(panViewport(view,delta),-4+8*delta,8);
  assert.deepEqual(view.domain,[2**-4,2**4]);assert.deepEqual(view.fullDomain,[2**-16,2**16]);
 }
});
