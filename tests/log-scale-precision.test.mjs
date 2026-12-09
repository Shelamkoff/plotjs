import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LogScale,ColumnarData,buildScene,createChartEngine,prepareViewportLayout,previewChartLayout} from '../dist/index.js';

const min=Number.MIN_VALUE,max=Number.MAX_VALUE,eps=Number.EPSILON;
const scratch=new DataView(new ArrayBuffer(8));
function bits(x){scratch.setFloat64(0,x);return scratch.getBigUint64(0);}
function fromBits(b){scratch.setBigUint64(0,b);return scratch.getFloat64(0);}
const step=(x,n)=>fromBits(bits(x)+BigInt(n));
function distance(a,b){const r=(b-a)/a;return Number.isFinite(r)?Math.log1p(r):Math.log(b)-Math.log(a);}
function relative(actual,expected,tol=2e-13){assert.ok(Math.abs((actual-expected)/expected)<=tol,JSON.stringify({actual,expected,tol}));}

test('log forward projection preserves the small upper tail that the full normalized fraction loses',()=>{
 const s=new LogScale([min,max],[1,0]),v=step(max,-1);
 assert.equal(distance(min,v)/distance(min,max),1);
 const expected=Math.log1p((max-v)/v)/distance(min,max);
 assert.ok(expected>0);assert.equal(s.map(v),expected);
 assert.equal(s.map(max),0);assert.equal(s.map(min),1);
 const ascending=new LogScale([min,max],[0,max]);
 assert.equal(ascending.map(max),max);
 const negative=new LogScale([min,max],[-1,0]);
 assert.equal(negative.map(v),-expected);
});
test('log inverse computes the upper physical distance independently of a rounded unit fraction',()=>{
 const domain=[min,max],p=2**-58,span=distance(...domain);
 assert.equal(1-p,1);
 const s=new LogScale(domain,[1,0]);
 const expected=max+max*Math.expm1(-span*p);
 assert.ok(expected<max);assert.equal(s.invert(p),expected);
 assert.equal(s.invert(0),max);assert.equal(s.invert(1),min);
 const ascending=new LogScale(domain,[-1,0]);
 assert.equal(ascending.invert(-p),expected);
 for(const invalid of [-1,2,NaN,Infinity])assert.throws(()=>s.invert(invalid),RangeError);
 for(const invalid of [0,-1,NaN,Infinity])assert.throws(()=>s.map(invalid),RangeError);
});
test('subnormal logarithmic reconstruction avoids intermediate displacement rounding',()=>{
 const s=new LogScale([min,2*min],[0,1]),p=0.5849625007211562;
 // Decimal oracle: MIN * 2^p lies above the 1.5 MIN boundary.
 const old=min+min*Math.expm1(Math.log(2)*p);
 assert.equal(old,min);assert.equal(s.invert(p),2*min);
 assert.equal(new LogScale([min,2*min],[1,0]).invert(1-p),2*min);
 assert.deepEqual(s.ticks(1000),[min,2*min]);
 // Lower-half case isolates the rounding guard itself: expm1 yields
 // exactly .5 in binary64, and the final affine combination is 1.5 MIN.
 // Rounding the displacement separately gives zero, incorrectly.
 const lower=new LogScale([min,4*min],[0,1]),q=0.2924812503605781;
 assert.equal(Math.expm1(Math.log1p(3)*q),.5);
 assert.equal(min+min*.5,min);assert.equal(lower.invert(q),2*min);

 const tiny=new LogScale([2**40*min,(2**40+256)*min],[0,1]);
 for(const x of tiny.ticks(33))assert.equal(tiny.invert(tiny.map(x)),x);
});
test('large exponential reconstruction is finite without materializing an overflowing factor',()=>{
 const s=new LogScale([min,max],[0,1]),span=distance(min,max);
 assert.ok(span/2>709);
 for(const t of [.49,.5,.51]){
  const expected=Math.exp(Math.log(min)*(1-t)+Math.log(max)*t);
  const x=s.invert(t);
  assert.ok(Number.isFinite(x)&&x>min&&x<max);
  relative(x,expected,3e-13);
  assert.ok(Math.abs(s.map(x)-t)<=2e-15);
 }
 const ticks=s.ticks(1000);
 assert.equal(ticks.length,1000);assert.equal(ticks[0],min);assert.equal(ticks.at(-1),max);
 for(let i=1;i<ticks.length;i++)assert.ok(ticks[i]>ticks[i-1]);
});
test('geometric ticks and inverse agree with independent power-of-two ordinates in both physical orientations',()=>{
 // These domains span an integer number of powers of two. Expected
 // values are exact powers, not the result of LogScale.invert/map.
 const vectors=[
  {domain:[1,256],expected:[1,2,4,8,16,32,64,128,256]},
  {domain:[2**-12,2**12],expected:[2**-12,2**-8,2**-4,1,16,256,4096]},
  {domain:[2**-400,2**400],expected:[2**-400,2**-300,2**-200,2**-100,1,2**100,2**200,2**300,2**400]}
 ];
 for(const {domain,expected} of vectors){
  const n=expected.length,last=n-1;
  for(const range of [[0,128],[128,0],[-max,max],[max,-max],[min,2*min]]){
   const s=new LogScale(domain,range),ticks=s.ticks(n);
   assert.equal(ticks.length,n);assert.equal(ticks[0],domain[0]);assert.equal(ticks.at(-1),domain[1]);
   for(let i=0;i<n;i++)relative(ticks[i],expected[i],3e-13);
   // Only the ordinary physical ranges have all these positions
   // representable without quantization. Tick values themselves must
   // be independent of the range, including the subnormal range.
   if(range[0]===0||range[0]===128){
    for(let i=0;i<n;i++){
     const pixel=range[0]+(range[1]-range[0])*i/last;
     assert.ok(Math.abs(s.map(expected[i])-pixel)<=1e-10,JSON.stringify({domain,range,i,pixel}));
     relative(s.invert(pixel),expected[i],3e-13);
    }
   }
   assert.deepEqual(s.ticks(2),domain);
  }
 }
 for(const count of [1,0,1001,NaN,Infinity,2.5,null,'3'])assert.throws(()=>new LogScale([1,256],[0,128]).ticks(count),RangeError);
});

test('subnormal geometric ticks retain every distinct rounded lattice point and no duplicates',()=>{
 // Rounded geometric subdivisions calculated independently with
 // high-precision Decimal. These selected ordinates are away from
 // half-ULP ambiguities; no correctly rounded transcendental claim
 // is made for all binary64 inputs.
 const vectors=[
  [1,16,9,[1,2,3,4,6,8,11,16]],
  [1,64,17,[1,2,3,4,5,6,8,10,13,17,23,29,38,49,64]],
  [3,20,17,[3,4,5,6,7,8,9,10,11,12,14,16,18,20]],
  [7,8,1000,[7,8]],
  [7,11,33,[7,8,9,10,11]],
  [15,17,1000,[15,16,17]]
 ];
 for(const [a,b,count,expected] of vectors)for(const range of [[0,1],[1,0],[-max,max],[max,-max],[min,2*min]]){
  const scale=new LogScale([a*min,b*min],range);
  assert.deepEqual(scale.ticks(count),expected.map(x=>x*min),JSON.stringify({a,b,count,range}));
 }
});

test('log scale stays monotone across the midpoint and exponential reconstruction transitions',()=>{
 const domains=[[min,max],[1e-300,1e300],[1e-100,1e100],[1,100],[1e300,max],[1e-308,1e-300],[1,1+64*eps],[min,64*min]];
 for(const domain of domains)for(const range of [[0,1],[1,0]]){
  const s=new LogScale(domain,range),span=distance(...domain),positions=Array.from({length:1001},(_,i)=>i/1000);
  for(const center of [.5,.5/span,1-.5/span,700/span,1-700/span,(Math.round(710/Math.LN2)+.5)*Math.LN2/span]){
   if(center<=0||center>=1)continue;
   for(let i=-16;i<=16;i++){const p=step(center,i);if(p>0&&p<1)positions.push(p);}
  }
  positions.sort((a,b)=>a-b);
  let prev=range[0]===0?domain[0]:domain[1];
  for(const p of positions){
   const x=s.invert(p);
   assert.ok(Number.isFinite(x)&&x>=domain[0]&&x<=domain[1]);
   assert.ok(range[0]===0?x>=prev:x<=prev,JSON.stringify({domain,range,p,x,prev}));prev=x;
  }
  const ticks=s.ticks(1000);
  assert.equal(ticks[0],domain[0]);assert.equal(ticks.at(-1),domain[1]);
  assert.ok(ticks.length<=1000);
  let prevPixel=range[0];
  for(const x of ticks){
   const pixel=s.map(x);
   assert.ok(range[0]===0?pixel>=prevPixel:pixel<=prevPixel);prevPixel=pixel;
  }
 }
});
test('successive normal logarithmic round trips stay within a bounded pixel drift; quantized data stays on its lattice',()=>{
 for(const domain of [[1e-250,1e250],[1e-100,1e100],[1,1000],[1e300,1.1e300]])for(const range of [[64,976],[468,16],[1,0]]){
  const s=new LogScale(domain,range);
  for(let i=1;i<64;i++){
   const p=range[0]+(range[1]-range[0])*(i/64);
   let q=p;
   for(let j=0;j<32;j++)q=s.map(s.invert(q));
   assert.ok(Math.abs(q-p)<=Math.abs(range[1]-range[0])*2e-10,JSON.stringify({domain,range,p,q}));
  }
 }
 for(const domain of [[1,1+64*eps],[min,64*min],[step(max,-128),max]]){
  const s=new LogScale(domain,[0,1000]);
  for(const value of s.ticks(65)){
   let x=value;for(let i=0;i<32;i++)x=s.invert(s.map(x));
   assert.equal(x,value);
  }
 }
});
test('log scalar snapshots are detached, and narrow log geometry and prepared layout agree after update',()=>{
 const domain=[1,1000],range=[100,0],s=new LogScale(domain,range);
 domain[0]=0;range[0]=200;
 assert.deepEqual(s.domain,[1,1000]);assert.deepEqual(s.range,[100,0]);
 assert.ok(Object.isFrozen(s)&&Object.isFrozen(s.domain)&&Object.isFrozen(s.range));
 const data=new ColumnarData({x:Float64Array.of(1,10,100,1000),y:Float64Array.of(1,2,3,4)});
 const spec={width:640,height:320,xAxis:{scale:'log',domain:[1,1000],ticks:'auto',tickSpacing:50},series:[{id:'p',kind:'line',data}],hitTesting:true,
  axisLabelLayout:{autoInsets:true,measure:s=>({width:s.length*8,height:16})}};
 const chart=createChartEngine(spec,{render(){},destroy(){}}),prep=prepareViewportLayout(spec);
 for(const viewport of [[1,100],[10,1000],[10,100]]){
  const next={...spec,xAxis:{...spec.xAxis,viewport}};chart.update(next);
  const scene=chart.getScene();assert.deepEqual(scene,buildScene(next));assert.deepEqual(prep.preview(viewport),previewChartLayout(next));
  for(const t of scene.xTicks)assert.equal(t.position,scene.xScale.map(t.value));
 }
 chart.destroy();
});
