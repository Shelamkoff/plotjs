import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LogScale,ColumnarData,RingBuffer,buildScene,createChartEngine,prepareViewportLayout,previewChartLayout,panViewport,solveViewportZoom,solveViewportPan,solveViewportPinch} from '../dist/index.js';
import {exactLogAnchorResidual} from '../dist/affine-fallback.js';
import {projectionScale,resolveAxisView} from '../dist/viewport.js';

const min=Number.MIN_VALUE,max=Number.MAX_VALUE;
const scratch=new DataView(new ArrayBuffer(8));
function step(x,n){scratch.setFloat64(0,x);scratch.setBigUint64(0,scratch.getBigUint64(0)+BigInt(n));return scratch.getFloat64(0);}
function logDistance(a,b){if(b<a)return -logDistance(b,a);const r=(b-a)/a;return Number.isFinite(r)?Math.log1p(r):Math.log(b)-Math.log(a);}
function projection(full,domain,range){
 const {scale,view}=resolveAxisView('log',full,range,domain);
 return {scale,projected:projectionScale(scale,view)};
}
const close=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,JSON.stringify({a,b,tol}));
test('exterior upper and lower log tails retain the distance to the adjacent viewport edge',()=>{
 const b=step(max,-64),v=step(b,1),span=logDistance(min,b);
 assert.equal(logDistance(min,v)/span,1); // old lower-origin formula erased the displacement
 for(const sign of [-1,1]){
  const {scale,projected}=projection([min,max],[min,b],[sign,0]);
  const expected=-sign*logDistance(b,v)/span;
  assert.notEqual(expected,0);assert.equal(projected.map(v),expected);
  assert.equal(projected.map(b),0);assert.equal(projected.map(step(b,-1)),scale.map(step(b,-1)));
  assert.throws(()=>scale.map(v),RangeError);
 }
 const a=1,below=step(a,-1),{projected}=projection([below,max],[a,max],[0,1]);
 assert.equal(projected.map(below),logDistance(a,below)/logDistance(a,max));
 assert.ok(projected.map(below)<0);assert.equal(projected.map(a),0);
});
test('exceptional exterior log projection rounds the observed log quotient only at the final coordinate',()=>{
 const lower=projection([1,8],[1,4],[min,2*min]).projected;
 assert.equal(lower.map(8),2*min); // exact 2.5 subnormal ulps ties to even
 const reversed=projection([1,8],[1,2],[max,0]).projected;
 assert.equal(reversed.map(4),-max);assert.throws(()=>reversed.map(8),/Unrepresentable viewport projection/);
 const cancellation=projection([1,8],[1,2],[2,1]).projected;
 assert.equal(cancellation.map(4),0);
 assert.ok(cancellation.map(step(4,-1))>0);assert.ok(cancellation.map(step(4,1))<0);
 // A genuinely out-of-domain datum is never accepted by the recovery.
 for(const x of [0,-1,NaN,Infinity,9])assert.throws(()=>reversed.map(x),RangeError);
 assert.throws(()=>reversed.invert(-1),RangeError);
});
test('log extrapolation is monotone across both viewport edges in either physical orientation',()=>{
 for(const [a,b] of [[1,2],[1,1+128*Number.EPSILON],[1e-300,1e300],[2**40*min,(2**40+128)*min],[step(max,-128),step(max,-64)]]){
  const values=[a,b];for(let i=-16;i<=16;i++)values.push(step(a,i),step(b,i));
  values.sort((x,y)=>x-y);
  const full=[values[0],values.at(-1)];
  for(const range of [[0,1],[1,0],[-100,100],[100,-100]]){
   const {scale,projected}=projection(full,[a,b],range);
   let last=range[0]<range[1]?-Infinity:Infinity;
   for(const v of values){
    const p=projected.map(v);
    assert.ok(Number.isFinite(p));assert.ok(range[0]<range[1]?p>=last:p<=last,JSON.stringify({a,b,range,v,p,last}));last=p;
    if(v>=a&&v<=b)assert.equal(p,scale.map(v));
   }
  }
 }
});
test('log wheel, pan and pinch residuals retain a sub-ulp displacement at a large pixel origin',()=>{
 const p=1e16,range=[p,p+8],observed=[p,p+6],pos=p+4,axis={kind:'log',fullDomain:[1,16],domain:[1,16],range};
 assert.equal(p+3,pos); // the old rounded projected position falsely reported zero residual
 const options={nextRange:range,previewRange:()=>observed,maxPasses:1,tolerance:.25};
 const zoom=solveViewportZoom(axis,2,{...options,position:pos});
 const pinch=solveViewportPinch(axis,2,{...options,sourcePosition:pos,targetPosition:pos});
 for(const result of [zoom,pinch]){
  assert.deepEqual(result.viewport,[2,8]);close(result.pixelError,1,1e-12);
  assert.equal(result.converged,false);assert.equal(result.passes,1);
 }
 const pan=solveViewportPan({...axis,domain:[2,8]},{...options,sourcePosition:p,targetPosition:pos});
 assert.deepEqual(pan.viewport,[1,4]);close(pan.pixelError,1,1e-12);assert.equal(pan.converged,false);
});
test('exact log residual algebra handles exterior cursors, reversed pairs and unrepresentable final errors',()=>{
 assert.equal(exactLogAnchorResidual(0,1,1,1,[0,min],[0,min],1),0);
 assert.equal(exactLogAnchorResidual(0,-1,-1,1,[min,0],[min,0],1),0);
 assert.equal(exactLogAnchorResidual(0,1,1,max,[0,1],[0,min],0),max*min);
 assert.equal(exactLogAnchorResidual(0,1,1,max,[0,1],[0,max],0),Infinity);
 assert.equal(exactLogAnchorResidual(0,1,1,4,[0,8],[1e16,1e16+6],1e16+4),1);
});
test('narrow log pan uses the shared subnormal exponential reconstruction',()=>{
 const a=2**40+1,b=a+64,width=Math.log1p(64/a),shift=Math.log1p(.5),factor=shift/width;
 assert.equal(Math.expm1(width*factor),.5);
 const axis={kind:'log',fullDomain:[min,max],domain:[a*min,b*min],range:[0,100]};
 const before=a*min+a*min*.5;
 assert.equal(before,Math.floor(1.5*a)*min);
 const result=panViewport(axis,factor);
 assert.deepEqual(result,[Math.ceil(1.5*a)*min,Math.ceil(1.5*b)*min]);
 assert.ok(Object.isFrozen(result));
});
test('actual offscreen log geometry and FIFO updates remain identical to fresh scene construction',()=>{
 const high=step(max,-64),ring=new RingBuffer(8);
 ring.appendMany([{x:0,y:min},{x:1,y:high}]);
 const make=data=>({width:200,height:100,insets:{top:0,right:0,bottom:0,left:0},xAxis:{domain:[0,7]},
  yAxis:{scale:'log',domain:[min,max],viewport:[min,high]},series:[{id:'p',kind:'line',data}],hitTesting:true});
 const chart=createChartEngine(make(ring.snapshot()),{render(){},destroy(){}});
 ring.append({x:2,y:max});const spec=make(ring.snapshot());chart.update(spec);
 const scene=chart.getScene();assert.deepEqual(scene,buildScene(spec));assert.ok(scene.marks[0].coordinates[5]<0);
 const explicit=make(new ColumnarData({x:Float64Array.of(0,1,2),y:Float64Array.of(min,high,max)}));
 assert.deepEqual(scene.marks,buildScene(explicit).marks);
 const layout=prepareViewportLayout(spec);assert.deepEqual(layout.preview([1,3]),previewChartLayout({...spec,xAxis:{...spec.xAxis,viewport:[1,3]}}));
 chart.destroy();
});

test('exterior logarithmic projection follows a power-of-two lattice with either physical range direction',()=>{
 // log2(2**k) = k. Four exponent steps occupy the visible range;
 // each exterior step continues by exactly one quarter of that span.
 // The expected coordinates never use log, exp or a PlotJS scale.
 const tolerance=128*256*Number.EPSILON;
 let checked=0;
 for(const base of [-1000,0,1000])for(const range of [[0,128],[128,0],[-64,64],[64,-64]]){
  const full=[2**(base-2),2**(base+6)],domain=[2**base,2**(base+4)];
  const {scale,projected}=projection(full,domain,range);
  for(let k=-2;k<=6;k++){
   const value=2**(base+k),wanted=range[0]+k*(range[1]-range[0])/4;
   if(k===0||k===4)assert.equal(projected.map(value),wanted);
   else close(projected.map(value),wanted,tolerance);
   if(k<0||k>4)assert.throws(()=>scale.map(value),RangeError);
   checked++;
  }
  for(const k of [-3,7])assert.throws(()=>projected.map(2**(base+k)),
   {name:'RangeError',message:'Value outside full scale domain'});
 }
 assert.equal(checked,108);
});

test('public logarithmic FIFO line geometry extrapolates both ends and preserves original source ordinals',()=>{
 const tolerance=128*256*Number.EPSILON;
 let checked=0;
 for(const base of [-1000,1000])for(const snapshotStorage of ['contiguous','segmented'])for(const orientation of ['vertical','horizontal']){
  const exponents=[-2,0,2,4,6,1],rows=exponents.map((k,i)=>({x:i+1,y:2**(base+k)}));
  const ring=new RingBuffer(5,{snapshotStorage});ring.appendMany(rows.slice(0,5));
  const make=()=>({width:192,height:192,insets:{left:32,right:32,top:32,bottom:32},orientation,hitTesting:true,
   xAxis:{domain:[0,8],viewport:[0,8]},yAxis:{scale:'log',domain:[2**(base-2),2**(base+6)],viewport:[2**base,2**(base+4)]},
   series:[{id:'p',kind:'line',data:ring.snapshot(),style:{stroke:'blue',lineWidth:2}}]});
  const position=i=>orientation==='horizontal'?[32+32*exponents[i],32+16*(i+1)]:[32+16*(i+1),160-32*exponents[i]];
  function verify(scene,first,last){
   assert.deepEqual(scene.plot,{x:32,y:32,width:128,height:128});
   assert.equal(scene.marks.length,1);
   const mark=scene.marks[0];
   assert.equal(mark.type,'polyline');assert.equal(mark.color,'blue');assert.equal(mark.lineWidth,2);
   assert.equal(mark.coordinates.length,(last-first)*2);
   assert.equal(scene.hitTargets.length,last-first);
   for(let i=first;i<last;i++){
    const [x,y]=position(i),index=i-first,target=scene.hitTargets[index];
    close(mark.coordinates[index*2],x,tolerance);close(mark.coordinates[index*2+1],y,tolerance);
    assert.deepEqual(target.source,{kind:'cartesian',seriesId:'p',pointIndex:index,point:rows[i]});
    assert.equal(target.geometry.kind,'point');close(target.geometry.x,x,tolerance);close(target.geometry.y,y,tolerance);
   }
  }
  let renders=0,updates=0;
  const chart=createChartEngine(make(),{render(){renders++;},destroy(){}});chart.on('update',()=>updates++);
  try{
   const saved=chart.getScene();verify(saved,0,5);
   const oldHit=chart.hitTest(...position(2),tolerance);
   assert.deepEqual(oldHit?.source,{kind:'cartesian',seriesId:'p',pointIndex:2,point:rows[2]});
   ring.append(rows[5]);chart.update(make());
   const current=chart.getScene();verify(current,1,6);verify(saved,0,5);
   assert.equal(chart.getHitTargetCount(),5);
   for(const i of [2,5]){
    const hit=chart.hitTest(...position(i),tolerance);
    assert.deepEqual(hit?.source,{kind:'cartesian',seriesId:'p',pointIndex:i-1,point:rows[i]});
    assert.ok(hit.distance<=tolerance);
   }
   for(let i=0;i<5;i++)assert.deepEqual(chart.getHitTargetAt(i),current.hitTargets[i]);
   assert.deepEqual([renders,updates],[2,1]);checked+=2;
  }finally{chart.destroy();}
 }
 assert.equal(checked,16);
});
