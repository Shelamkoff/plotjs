import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,buildRadialScene,createHitIndex,createRadialChartEngine} from '../dist/index.js';
import {indexTargets,indexStream} from '../dist/hit.js';
import {arrayHits} from '../dist/hit-storage.js';
import {exactRaySide,exactSectorEdgeGap} from '../dist/affine-fallback.js';

const R=2**53,M=Number.MAX_VALUE,m=Number.MIN_VALUE,tau=2*Math.PI;
const target=(g,i=0)=>({geometry:g,source:{kind:'radial',datumIndex:i,datum:{id:String(i),value:1}}});
const sector=(options={})=>({kind:'sector',x:0,y:0,innerRadius:0,outerRadius:2*R,startAngle:Math.PI,sweep:Math.PI/2,...options});
const box={x:-2*R,y:-2*R,width:4*R,height:4*R};
function indexes(g,plot=box){
 const single=arrayHits([target(g)]),n=5000;
 const items=Array.from({length:n},(_,i)=>target(i===n-1?g:{kind:'point',x:-M,y:-M},i)),range=arrayHits(items);
 return [indexTargets(single,plot),indexTargets(range,plot),indexTargets(range,plot,0)];
}
function all(g,plot,fn){for(const [i,index] of indexes(g,plot).entries())fn(index,target(g,i===0?0:4999));}
const close=(a,b,tol=1e-12)=>assert.ok(Math.abs(a-b)<=tol,JSON.stringify({a,b,tol}));
test('angular classification retains a small displacement that atan2 rounds to a cardinal boundary',()=>{
 assert.equal(Math.atan2(1,-R),Math.PI);
 all(sector(),box,index=>{
  assert.equal(index.hitTest(-R,1,0),undefined);
  assert.equal(index.hitTest(-R,1,.5),undefined);
  assert.equal(index.hitTest(-R,1,1).distance,1);
  assert.equal(index.hitTest(-R,0,0).distance,0);
  assert.equal(index.hitTest(-R,-1,0).distance,0);
 });
 assert.equal(Math.atan2(1,-m),Math.PI/2);
 all(sector({startAngle:0,sweep:Math.PI/2,outerRadius:2}),{x:-2,y:-2,width:4,height:4},index=>{
  assert.equal(index.hitTest(-m,1,0),undefined);
  assert.equal(index.hitTest(-m,1,m).distance,m);
  assert.equal(index.hitTest(0,1,0).distance,0);
 });
});
test('major wrapped sectors keep the positive-axis seam closed without swallowing the exterior subnormal tail',()=>{
 const g=sector({outerRadius:2,startAngle:Math.PI/2,sweep:3*Math.PI/2}),p={x:-2,y:-2,width:4,height:4};
 all(g,p,index=>{
  assert.equal(index.hitTest(1,m,0),undefined);
  assert.equal(index.hitTest(1,m,m).distance,m);
  assert.equal(index.hitTest(1,0,0).distance,0);
  assert.equal(index.hitTest(1,-m,0).distance,0);
  assert.equal(index.hitTest(-1,1,0).distance,0);
  assert.equal(index.hitTest(0,1,0).distance,0);
 });
 const full=sector({...g,sweep:tau});
 all(full,p,index=>assert.equal(index.hitTest(1,m,0).distance,0));
});
test('radial edges preserve finite distances when point-minus-center overflows',()=>{
 const g=sector({x:-M,y:0,outerRadius:M,startAngle:Math.PI/2,sweep:Math.PI}),p={x:-M/2,y:-2,width:M,height:4};
 assert.equal(M/2-(-M),Infinity);
 all(g,p,index=>{
  // The left half lies wholly offscreen, but its conservative circle
  // box touches the plot. Nearest points are on the vertical edges.
  // Every point of either vertical segment has x=-M, so its
  // horizontal separation alone is 3M/2, beyond binary64.
  assert.equal(exactSectorEdgeGap(M/2,1,-M,0,0,1,0,M),Infinity);
  assert.equal(index.hitTest(M/2,1,M),undefined);
 });
 // A major sector ends on the positive X axis. The point just above
 // it has an overflowing center displacement but a finite edge gap.
 const wrapped={...g,sweep:3*Math.PI/2};
 all(wrapped,p,index=>{
  assert.equal(index.hitTest(M/2,1,M/4),undefined);
  assert.equal(index.hitTest(M/2,1,M/2).distance,M/2);
  assert.equal(index.hitTest(0,1,1).distance,1);
 });
});
test('finite radial segments clamp to the inner and outer endpoint, not the infinite supporting line',()=>{
 const g=sector({innerRadius:5,outerRadius:10,startAngle:0,sweep:Math.PI/2}),p={x:-20,y:-20,width:40,height:40};
 all(g,p,index=>{
  close(index.hitTest(2,-4,5).distance,5);
  close(index.hitTest(13,-4,5).distance,5);
  assert.equal(index.hitTest(2,-4,4.99),undefined);
  close(index.hitTest(7,-2,2).distance,2);
  close(index.hitTest(1,1,5).distance,5-Math.SQRT2);
  assert.equal(index.hitTest(5,0,0).distance,0);
  assert.equal(index.hitTest(10,0,0).distance,0);
 });
});
test('exact ray and segment kernels preserve cancellation, positive subnormal gaps and endpoint distances',()=>{
 assert.equal(exactRaySide(-R,1,0,0,-1,0),-1);
 assert.equal(exactRaySide(R,R+2,0,0,1,1),1);
 assert.equal(exactRaySide(M,M,-M,-M,1,1),0);
 assert.equal(exactRaySide(M,M/2,-M,0,1,1),-1);
 assert.equal(exactSectorEdgeGap(R,R+2,0,0,1,1,0,2*R),Math.SQRT2);
 assert.equal(exactSectorEdgeGap(3,4,0,0,1,0,0,2),Math.sqrt(17));
 assert.equal(exactSectorEdgeGap(1,1,0,0,1,0,4,8),Math.sqrt(10));
 assert.equal(exactSectorEdgeGap(1,m,0,0,1,0,0,2),m);
 assert.equal(exactSectorEdgeGap(m,0,0,0,1,m,0,2),m); // positive distance below the binary64 lattice
 assert.equal(exactSectorEdgeGap(M/2,1,-M,0,1,0,0,M),M/2);
 assert.equal(exactSectorEdgeGap(M,M,-M,-M,1,0,0,M),Infinity);
 assert.equal(exactSectorEdgeGap(R,R,0,0,1,1,0,2*R),0);
});
test('tiny and nearly complete angular intervals preserve direction and closed boundaries',()=>{
 const p={x:-2,y:-2,width:4,height:4},thin=sector({outerRadius:2,startAngle:0,sweep:m});
 all(thin,p,index=>{
  assert.equal(index.hitTest(1,0,0).distance,0);
  assert.equal(index.hitTest(1,m,0).distance,0);
  assert.equal(index.hitTest(1,2*m,0),undefined);
  assert.equal(index.hitTest(1,2*m,m).distance,m);
  assert.equal(index.hitTest(-1,0,0),undefined);
 });
 const wrapped=sector({outerRadius:2,startAngle:tau-Math.PI/4,sweep:Math.PI/2});
 all(wrapped,p,index=>{
  assert.equal(index.hitTest(1,0,0).distance,0);
  assert.equal(index.hitTest(-1,0,0),undefined);
  assert.equal(index.hitTest(0,-1,0),undefined);
  assert.equal(index.hitTest(0,1,0),undefined);
 });
 // Rounded endpoints coincide: a nearly complete turn is still
 // interpreted as major, not as the opposite tiny interval.
 const nearlyFull=sector({outerRadius:2,startAngle:tau,sweep:tau-2**-50});
 all(nearlyFull,p,index=>assert.equal(index.hitTest(-1,0,0).distance,0));
});
test('ordinary radial picking remains consistent for generated sectors, paint-order seams and updates',()=>{
 for(const startAngle of [0,Math.PI/2,Math.PI,3*Math.PI/2,.27,tau-.3]){
  let spec={kind:'donut',width:400,height:400,startAngle,hitTesting:true,data:Array.from({length:64},(_,i)=>({id:String(i),value:i+1}))};
  const chart=createRadialChartEngine(spec,{render(){},destroy(){}});
  for(let turn=0;turn<3;turn++){
   const fresh=buildRadialScene(spec),index=createHitIndex(fresh);
   for(const [i,t] of fresh.hitTargets.entries()){
    const g=t.geometry,r=(g.innerRadius+g.outerRadius)/2,a=g.startAngle+g.sweep/2,x=g.x+r*Math.cos(a),y=g.y+r*Math.sin(a);
    const hit=index.hitTest(x,y,0);
    assert.equal(hit.source.datum.id,t.source.datum.id);assert.equal(hit.distance,0);
    assert.deepEqual(chart.hitTest(x,y,0),hit);
   }
   assert.deepEqual(chart.getScene(),fresh);
   spec={...spec,hiddenIds:turn===0?['0','5','11']:[]};chart.update(spec);
  }
  chart.destroy();
 }
 const two=buildRadialScene({kind:'pie',width:400,height:400,startAngle:0,hitTesting:true,data:[{id:'a',value:1},{id:'b',value:1}]});
 const index=createHitIndex(two),g=two.hitTargets[0].geometry,r=g.outerRadius/2;
 assert.equal(index.hitTest(g.x+r,g.y,0).source.datum.id,'b');
 assert.equal(index.hitTest(g.x-r,g.y,0).source.datum.id,'b');
});

test('closed cardinal annular sectors preserve exact Pythagorean edge distances at normal and subnormal scales',()=>{
 const bits=new DataView(new ArrayBuffer(8));
 function previous(value){bits.setFloat64(0,value);bits.setBigUint64(0,bits.getBigUint64(0)-1n);return bits.getFloat64(0);}
 for(const exponent of [-1060,-1020,-400,0,400,900]){
  const scale=2**exponent,g=sector({innerRadius:4*scale,outerRadius:8*scale,startAngle:0,sweep:Math.PI/2});
  const p={x:-16*scale,y:-16*scale,width:32*scale,height:32*scale};
  // Axis-aligned interior projection, inner endpoint (3-4-5
  // triangle), and outer endpoint (6-8-10 triangle). Power-of-two
  // coordinates make these distances exact in binary64.
  const cases=[[6,-1,1],[1,-4,5],[16,-6,10],[-1,6,1],[-4,1,5],[-6,16,10],[0,0,4],
   [4,0,0],[8,0,0],[0,4,0],[0,8,0]];
  all(g,p,(index,wanted)=>{
   for(const [x,y,d] of cases){
    const distance=d*scale,q=[x*scale,y*scale];
    assert.deepEqual(index.hitTest(...q,distance),{...wanted,distance},JSON.stringify({exponent,x,y,d}));
    if(d){
     assert.equal(index.hitTest(...q,previous(distance)),undefined);
     assert.equal(index.hitTest(...q,0),undefined);
    }
   }
  });
 }
});

test('exact finite segment projection uses the norm of observed nonunit rays and clamps both endpoints',()=>{
 // The ray (3,4) has norm 5. Its finite segment runs from
 // (6,8) to (18,24), and (16,13) is five units perpendicular
 // to the interior point (12,16). No production projection
 // or reference distance routine supplies the expected result.
 const cases=[[3,4,5],[16,13,5],[21,28,5],[12,16,0],[6,8,0],[18,24,0]];
 for(const exponent of [-1060,-1020,-400,0,400,900]){
  const scale=2**exponent;
  for(const [x,y,d] of cases){
   assert.equal(exactSectorEdgeGap(x*scale,y*scale,0,0,3,4,2*scale,6*scale),d*scale);
   assert.equal(exactSectorEdgeGap(y*scale,x*scale,0,0,4,3,2*scale,6*scale),d*scale);
  }
  assert.equal(exactRaySide(16*scale,13*scale,0,0,3,4),-1);
  assert.equal(exactRaySide(8*scale,19*scale,0,0,3,4),1);
  assert.equal(exactRaySide(12*scale,16*scale,0,0,3,4),0);
 }
});
