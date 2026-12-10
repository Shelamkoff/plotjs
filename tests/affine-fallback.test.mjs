import {test} from 'node:test';
import assert from 'node:assert/strict';
import {exactAffine} from '../dist/affine-fallback.js';
import {projectionScale,resolveAxisView} from '../dist/viewport.js';
import {ColumnarData,RingBuffer,buildScene,createChartEngine} from '../dist/index.js';
import {writeStep} from '../dist/series.js';

const M=Number.MAX_VALUE,m=Number.MIN_VALUE;
const projection=(kind,full,window,range)=>{const {scale,view}=resolveAxisView(kind,full,range,window);return projectionScale(scale,view);};
test('exact affine fallback rounds binary64 rational results including ties, subnormals and overflow',()=>{
 assert.equal(exactAffine(1.5,0,1,M,0),-M/2);
 assert.equal(exactAffine(2,0,1,M,0),-M);
 assert.equal(exactAffine(3,0,1,M,0),-Infinity);
 assert.equal(exactAffine(1,0,m,0,m),1);
 assert.equal(exactAffine(-1,0,m,0,m),-1);
 assert.equal(exactAffine(3,0,2,0,m),2*m); // 1.5 subnormal ulps, tie to even
 assert.equal(exactAffine(1,0,2,0,m),0);
 assert.ok(Object.is(exactAffine(-1,0,2,0,m),-0));
 assert.equal(exactAffine(1,0,2,1,1+Number.EPSILON),1);
 assert.equal(exactAffine(3,0,2,1,1+Number.EPSILON),1+2*Number.EPSILON);
 assert.equal(exactAffine(1,0,3,0,1),1/3);
 assert.equal(exactAffine(-1,0,3,0,1),-1/3);
 assert.equal(exactAffine(1,0,1,-M,M),M);
});
test('offscreen linear projection recovers finite values after quotient or product overflow',()=>{
 // The true ratio is larger than MAX, but the tiny output span cancels it.
 for(const sign of [-1,1]){
  const p=projection('linear',[-1,1],[0,m],[0,m]);
  assert.equal(p.map(sign),sign);
 }
 const reversed=projection('linear',[0,3],[0,1],[M,0]);
 assert.equal(reversed.map(1.5),-M/2);
 assert.equal(reversed.map(2),-M);
 assert.throws(()=>reversed.map(3),/Unrepresentable viewport projection/);
 // Finite ordinary cases retain the exact preexisting expression.
 const ordinary=projection('linear',[-100,100],[-7,13],[37,412]);
 for(let v=-100;v<=100;v++)if(v< -7||v>13)assert.equal(ordinary.map(v),37+(412-37)*((v+7)/20));
});
test('offscreen time, category and logarithmic projections preserve the same finite fallback contract',()=>{
 const time=projection('time',[0,3],[0,1],[M,0]);
 assert.equal(time.map(2),-M);assert.throws(()=>time.map(1.5),/integral/);
 const category=projection('category',[-.5,3.5],[0,1],[M,0]);
 assert.equal(category.map(2),-M);
 const log=projection('log',[1,8],[1,2],[M,0]);
 // log(4)/log(2) is exactly 2 in binary64.
 assert.equal(log.map(4),-M);
 assert.throws(()=>log.map(8),/Unrepresentable viewport projection/);
});
test('tiny chart projection and FIFO update agree with fresh geometry without overflow',()=>{
 const ring=new RingBuffer(4);ring.append({x:0,y:0});
 const cfg=data=>({width:m,height:1,insets:{top:0,bottom:0,left:0,right:0},xAxis:{domain:[0,1],viewport:[0,m]},yAxis:{domain:[0,1]},series:[{id:'a',kind:'line',data}],hitTesting:true});
 let rendered;
 const chart=createChartEngine(cfg(ring.snapshot()),{render(s){rendered=s;},destroy(){}});
 ring.append({x:1,y:1});const next=cfg(ring.snapshot());
 chart.update(next);const scene=chart.getScene();
 assert.deepEqual(scene,buildScene(next));
 assert.deepEqual(Array.from(scene.marks[0].coordinates),[0,1,1,0]);
 assert.equal(rendered.marks[0].coordinates[2],1);
 chart.destroy();
});
test('middle-step fallback has finite symmetric midpoint and preserves ordinary binary64 arithmetic',()=>{
 for(const [a,b] of [[-M,M],[M,-M],[-M,M/2],[M,-M/2]]){
  const c=new Float64Array(6);assert.equal(writeStep(c,0,'middle',a,1,b,2),6);
  assert.equal(c[0],a/2+b/2);assert.equal(c[2],c[0]);assert.equal(c[4],b);
 }
 for(const [a,b] of [[-0,-0],[m,2*m],[1,1+Number.EPSILON],[1e100,-1e99]]){
  const c=new Float64Array(6);writeStep(c,0,'middle',a,1,b,2);
  assert.ok(Object.is(c[0],a+(b-a)/2));
 }
});

test('middle-step writes exactly both corners and the real endpoint at a nonzero offset',()=>{
 // These expected midpoints are representable binary64 values derived
 // from the endpoint sums; the ordinary subnormal/zero cases retain
 // the specified historical evaluation order.
 const cases=[
  [-M,M,0],[M,-M,0],[-M,M/2,-M/4],[M,-M/2,M/4],
  [-0,-0,0],[m,2*m,m],[1,1+Number.EPSILON,1],
  [-8,4,-2],[4,-8,-2]
 ];
 for(const [a,b,mid] of cases){
  const storage=new Float64Array(10).fill(99);
  const end=writeStep(storage,2,'middle',a,-3,b,7);
  assert.equal(end,8);
  assert.deepEqual(storage,Float64Array.of(99,99,mid,-3,mid,7,b,7,99,99));
 }
});
