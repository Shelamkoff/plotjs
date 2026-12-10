import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,buildScene,buildRadialScene,createChartEngine,createHitIndex,createRegistry} from '../dist/index.js';
import {indexTargets,indexStream,buildPackedGrid,buildStreamBuckets} from '../dist/hit.js';
import {arrayHits} from '../dist/hit-storage.js';
import {exactRadialGap,exactRectGap} from '../dist/affine-fallback.js';

const R=2**53,M=Number.MAX_VALUE,m=Number.MIN_VALUE;
const plot={x:0,y:0,width:128,height:128};
const target=(geometry,i=0)=>({source:{kind:'cartesian',seriesId:'p',pointIndex:i,point:{x:i,y:0}},geometry});
const disk=(x,y,radius)=>({kind:'circle',x,y,radius});
const rect=(x,y,width,height)=>({kind:'rect',x,y,width,height});
function indexes(g,p=plot){
 const single=arrayHits([target(g)]),n=5000;
 // Fill with wholly clipped points. A single target takes the ordinary
 // grid path; the larger array takes packed and forced-scan paths.
 const items=Array.from({length:n},(_,i)=>target(i===n-1?g:{kind:'point',x:-M,y:-M},i));
 const packed=arrayHits(items),data=new ColumnarData({x:new Float64Array(n),y:new Float64Array(n)});
 const streaming=indexStream('scatter',data,packed,p);
 assert.ok(streaming.stream);
 return [indexTargets(single,p),indexTargets(packed,p),indexTargets(packed,p,0),streaming.index];
}
function every(g,p,fn){for(const index of indexes(g,p))fn(index);}
test('almost tangent disks do not acquire a false zero distance in any index representation',()=>{
 const g=disk(R,0,R);
 assert.equal(Math.hypot(R,1),R);
 every(g,plot,index=>{
  assert.equal(index.hitTest(0,0,0).distance,0);
  assert.equal(index.hitTest(0,1,0),undefined);
  assert.equal(index.hitTest(0,1,2**-55),undefined);
  assert.equal(index.hitTest(0,1,2**-54).distance,2**-54);
  assert.equal(index.hitTest(1,1,0).distance,0);
 });
});
test('positive radial distances below the subnormal rounding quantum cannot masquerade as containment',()=>{
 every(disk(1,0,1),plot,index=>{
  assert.equal(index.hitTest(0,m,0),undefined);
  assert.equal(index.hitTest(0,m,m).distance,m);
 });
 assert.equal(exactRadialGap(0,0,1,0,1,false),0);
 assert.equal(exactRadialGap(m,m,0,0,m,false),m);
 assert.equal(exactRadialGap(m,m,0,0,2*m,true),m);
});
test('rounded rectangle endpoint retains its actual nonnegative distance',()=>{
 const p={x:R,y:0,width:128,height:128},g=rect(R,0,1.5,4);
 assert.equal(R+1.5,R+2);
 every(g,p,index=>{
  assert.equal(index.hitTest(R+2,2,0),undefined);
  assert.equal(index.hitTest(R+2,2,.25),undefined);
  assert.equal(index.hitTest(R+2,2,.5).distance,.5);
  assert.equal(index.hitTest(R+4,2,3).distance,2.5);
  assert.equal(index.hitTest(R,2,0).distance,0);
 });
 // Inexact sums on both axes, including exact positive gap at the
 // rounded boundary. Degenerate lines are still closed rectangles.
 every(rect(R,R,1.5,1.5),{x:R,y:R,width:128,height:128},index=>{
  assert.equal(index.hitTest(R+2,R+2,Math.SQRT1_2).distance,Math.SQRT1_2);
 });
 every(rect(R,0,0,4),p,index=>assert.equal(index.hitTest(R,2,0).distance,0));
 assert.equal(exactRectGap(R+2,R,1.5),.5);
});
test('rounded bounding-box contact cannot admit an entirely clipped primitive',()=>{
 const after={x:R+2,y:0,width:128,height:128},before={x:R-128,y:0,width:130,height:128};
 for(const [g,p,q] of [
  [rect(R,0,1.5,4),after,[R+2,2]],
  [disk(R,2,1.5),after,[R+2,2]],
  [disk(R+4,2,1.5),before,[R+2,2]],
  [rect(0,R,4,1.5),{x:0,y:R+2,width:128,height:128},[2,R+2]],
  [disk(2,R+4,1.5),{x:0,y:R-128,width:128,height:130},[2,R+2]]
 ]){
  every(g,p,index=>assert.equal(index.hitTest(...q,M),undefined));
  const targets=arrayHits([target(g)]);
  assert.equal(buildPackedGrid(targets,p,128).ids.length,0);
  const stream=buildStreamBuckets(targets,p,128);
  assert.equal(stream.spill.length,0);assert.ok(stream.bins.every(v=>v===undefined));
 }
 every(rect(R,0,2,4),after,index=>assert.equal(index.hitTest(R+2,2,0).distance,0));
 every(disk(R,2,2),after,index=>assert.equal(index.hitTest(R+2,2,0).distance,0));
});
test('overflowing center distances and exact radial gap rounding remain finite when representable',()=>{
 const g=disk(-M,0,M),p={x:0,y:0,width:M/2,height:M};
 assert.equal(Math.hypot(M,M/2),Infinity);
 // Independent Decimal calculation (250 significant digits):
 // sqrt(M^2+(M/2)^2)-M rounds to 0x1.e3779b97f4a7bp+1020.
 // The adjacent lower encoding must not admit the hit.
 const expected=2.1218889125610177e307,below=2.1218889125610175e307;
 assert.equal(exactRadialGap(0,M/2,-M,0,M,false),expected);
 every(g,p,index=>{
  assert.equal(index.hitTest(0,M/2,expected).distance,expected);
  assert.equal(index.hitTest(0,M/2,below),undefined);
  assert.equal(index.hitTest(0,M/2,expected/2),undefined);
 });
 assert.equal(exactRadialGap(M,0,-M,0,M,false),M);
 assert.equal(exactRadialGap(M,M,-M,-M,M,false),Infinity);
});
test('annular radial boundaries use the same exact side and rounded-distance policy',()=>{
 const g={kind:'sector',x:0,y:0,innerRadius:R,outerRadius:R+128,startAngle:0,sweep:2*Math.PI};
 const p={x:0,y:0,width:R+128,height:R+128},x=R-1,y=2**27-1;
 // Different V8 versions can round hypot to R or R-1 here.
 // The squared-distance oracle, not the host approximation, defines
 // the expected side and residual.
 assert.ok(Math.abs(Math.hypot(x,y)-R)<=1);
 // Independent Decimal calculation of R-sqrt(x^2+y^2):
 // 0x1.ffffffc000000p-27, with the exact preceding encoding.
 const gap=1.4901161082825354e-8,below=1.4901161082825352e-8;
 assert.equal(exactRadialGap(x,y,0,0,R,true),gap);
 every(g,p,index=>{
  assert.equal(index.hitTest(x,y,0),undefined);
  assert.equal(index.hitTest(x,y,below),undefined);
  assert.equal(index.hitTest(x,y,gap).distance,gap);
  assert.equal(index.hitTest(R,0,0).distance,0);
 });
 const native=buildRadialScene({kind:'pie',width:2*R,height:2*R,insets:{top:0,right:0,bottom:0,left:0},hitTesting:true,data:[{id:'p',value:1}]});
 const index=createHitIndex(native);
 assert.equal(index.hitTest(0,R,0).distance,0);
 assert.equal(index.hitTest(0,R+2,0),undefined);
 assert.equal(index.hitTest(0,R+2,2**-52).distance,2**-52);
});
test('custom geometry preserves corrected clipping and later-drawn ties through chart updates',()=>{
 const registry=createRegistry().register('probe',{build(){return [
  {type:'rects',coordinates:Float64Array.of(R,0,1.5,4),color:'red',pointIndices:Uint32Array.of(0)},
  {type:'rects',coordinates:Float64Array.of(R,0,1.5,4),color:'blue',pointIndices:Uint32Array.of(1)}
 ];}});
 const spec={width:R+128,height:128,insets:{top:0,right:0,bottom:0,left:R},hitTesting:true,series:[{kind:'probe',id:'p',data:[{x:0,y:1},{x:1,y:2}]}]};
 const chart=createChartEngine(spec,{render(){},destroy(){}},registry);
 assert.equal(chart.hitTest(R+2,2,0),undefined);
 assert.equal(chart.hitTest(R+2,2,.5).source.pointIndex,1);
 const clipped={...spec,insets:{...spec.insets,left:R+2}};chart.update(clipped);
 assert.equal(chart.hitTest(R+2,2,M),undefined);
 assert.deepEqual(chart.getScene(),buildScene(clipped,registry));chart.destroy();
});
test('native FIFO scatter and fresh indexes agree at the exact disk boundary',()=>{
 const ring=new RingBuffer(256),row=size=>({x:R,y:128,size});
 ring.appendMany(Array.from({length:256},(_,i)=>row(i)));
 const cfg=()=>({width:128,height:128,insets:{top:0,right:0,bottom:0,left:0},hitTesting:true,
  xAxis:{domain:[0,R],viewport:[0,128]},yAxis:{domain:[0,128],viewport:[0,128]},
  series:[{kind:'scatter',id:'p',style:{radius:R},data:ring.snapshot()}]});
 const chart=createChartEngine(cfg(),{render(){},destroy(){}});
 const old=chart.getScene(),oldIndex=createHitIndex(old),geometry=disk(R,0,R);
 const wanted=size=>({source:{kind:'cartesian',seriesId:'p',pointIndex:255,point:row(size)},geometry,distance:2**-54});
 try{
  for(let i=0;i<4;i++){
   const fresh=createHitIndex(buildScene(cfg())),expected=wanted(255+i);
   for(const index of [chart,fresh]){
    assert.equal(index.hitTest(0,1,0),undefined);
    assert.equal(index.hitTest(0,1,2**-55),undefined);
    assert.deepEqual(index.hitTest(0,1,2**-54),expected);
    assert.deepEqual(index.hitTest(0,0,0),{...expected,distance:0});
   }
   assert.deepEqual(oldIndex.hitTest(0,1,2**-54),wanted(255));
   ring.append(row(256+i));chart.update(cfg());
  }
 }finally{chart.destroy();}
});
