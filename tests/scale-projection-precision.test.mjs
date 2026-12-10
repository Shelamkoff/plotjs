import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LinearScale,TimeScale,ColumnarData,buildScene,createChartEngine} from '../dist/index.js';
import {projectionScale,resolveAxisView} from '../dist/viewport.js';

const max=Number.MAX_VALUE,min=Number.MIN_VALUE,limit=8640000000000000;
const buffer=new DataView(new ArrayBuffer(8));
function prev(x){buffer.setFloat64(0,x);buffer.setBigUint64(0,buffer.getBigUint64(0)-1n);return buffer.getFloat64(0);}
const projection=(kind,full,domain,range)=>{const {scale,view}=resolveAxisView(kind,full,range,domain);return projectionScale(scale,view);};
test('strict affine projection recovers underflowed fractions and cancellation across extreme spans',()=>{
 const identity=new LinearScale([0,max],[0,max]);
 for(const x of [min,2*min,1e-250,1e-100,1,max]){
  assert.equal(identity.map(x),x);assert.equal(identity.invert(x),x);
 }
 const half=new LinearScale([0,max],[0,max/2]);
 assert.equal(half.map(1e-100),5e-101);assert.equal(half.invert(5e-101),1e-100);
 const signed=new LinearScale([-max,max],[-max,max]);
 for(const x of [-1e100,-1,-min,0,min,1,1e100]){assert.equal(signed.map(x),x);assert.equal(signed.invert(x),x);}
 const ordinaryCrossing=new LinearScale([-1,1],[-1,1]);
 assert.equal(ordinaryCrossing.map(min),min);assert.equal(ordinaryCrossing.invert(-min),-min);
 const reversed=new LinearScale([-max,max],[max,-max]);
 assert.equal(reversed.map(1),-1);assert.equal(reversed.invert(1),-1);
});
test('near-zero endpoint interpolation and subnormal destinations retain the correct representable value',()=>{
 const d=prev(max),scale=new LinearScale([0,max],[max,0]);
 assert.equal(scale.map(d),max-d);
 assert.equal(scale.invert(max-d),d);
 const tiny=new LinearScale([0,2],[min,2*min]);
 assert.equal(tiny.map(1),2*min);
 assert.equal(new LinearScale([0,2],[2*min,min]).map(1),2*min);
 assert.deepEqual(new LinearScale([min,2*min],[0,1]).ticks(3),[min,2*min]);
 const smallInput=new LinearScale([min,5*min],[10,90]);
 assert.equal(smallInput.map(3*min),50);
});
test('strict affine extreme scale modes preserve endpoints, monotonicity and rejection',()=>{
 const configs=[
  [[-max,max],[0,100]],[[0,max],[max,0]],[[0,1],[-max,max]],
  [[min,5*min],[-max,max]],[[0,1],[min,5*min]],[[0,1],[-1,1]],
  [[-1,1],[20,200]],[[0,10],[1000,1]]
 ];
 for(const [domain,range] of configs){
  const scale=new LinearScale(domain,range),ticks=scale.ticks(1000),positions=ticks.map(v=>scale.map(v));
  assert.equal(ticks[0],domain[0]);assert.equal(ticks.at(-1),domain[1]);
  assert.equal(positions[0],range[0]);assert.equal(positions.at(-1),range[1]);
  const ascending=range[0]<range[1];
  for(let i=1;i<ticks.length;i++){
   assert.ok(ticks[i]>ticks[i-1]);
   assert.ok(ascending?positions[i]>=positions[i-1]:positions[i]<=positions[i-1]);
  }
  for(const p of positions){const v=scale.invert(p);assert.ok(v>=domain[0]&&v<=domain[1]);}
  for(const n of [NaN,Infinity,-Infinity]){assert.throws(()=>scale.map(n),RangeError);assert.throws(()=>scale.invert(n),RangeError);}
 }
});
test('time inverse rounds the exact quotient directly, including descending ranges and signed ties',()=>{
 const domain=[limit-1,limit],scale=new TimeScale(domain,[0,100]);
 assert.equal(scale.invert(49),limit-1);assert.equal(scale.invert(50),limit);assert.equal(scale.invert(51),limit);
 const reversed=new TimeScale(domain,[100,0]);
 assert.equal(reversed.invert(51),limit-1);assert.equal(reversed.invert(50),limit);assert.equal(reversed.invert(49),limit);
 const negative=new TimeScale([-limit,-limit+1],[0,100]);
 assert.equal(negative.invert(49),-limit);assert.equal(negative.invert(50),-limit+1);
 assert.equal(new TimeScale([-1,0],[0,2]).invert(1),0);
 assert.equal(new TimeScale([0,1],[-max,max]).invert(0),1);
 assert.throws(()=>scale.invert(-1),RangeError);assert.throws(()=>scale.invert(101),RangeError);
 assert.throws(()=>scale.invert(NaN),RangeError);
 assert.throws(()=>scale.map(1.5),RangeError);
});
test('time subdivisions round once, independently of physical orientation and normalized fraction approximation',()=>{
 const cases=[
  [[limit-1,limit],4,[limit-1,limit]],
  [[-limit,-limit+1],4,[-limit,-limit+1]],
  [[-limit,limit],4,[-limit,-2880000000000000,2880000000000000,limit]],
  [[-5,2],7,[-5,-4,-3,-1,0,1,2]],
  [[0,3],3,[0,2,3]]
 ];
 for(const [domain,n,expected] of cases){
  assert.deepEqual(new TimeScale(domain,[0,1]).ticks(n),expected);
  assert.deepEqual(new TimeScale(domain,[1,0]).ticks(n),expected);
 }
 const scale=new TimeScale([limit-5,limit],[0,1]);
 assert.deepEqual(scale.ticks(1000),Array.from({length:6},(_,i)=>limit-5+i));
 for(const n of [0,1,1001,NaN,Infinity,2.5,null,'3'])
  assert.throws(()=>scale.ticks(n),{name:'RangeError',message:'Tick count must be an integer in [2,1000]'});
});
test('finite offscreen projection recovers underflow, subnormal rounding and cancellation before returning',()=>{
 const p=projection('linear',[-1,max],[0,max],[0,max]);
 assert.equal(p.map(-min),-min);assert.equal(p.map(-1e-100),-1e-100);
 const near=projection('linear',[-1,2],[0,1],[1,2]);
 assert.equal(near.map(-1),0);
 const cancellation=projection('linear',[-2,1],[0,1],[1,2]);
 assert.equal(cancellation.map(-1+Number.EPSILON),Number.EPSILON);
 const small=projection('linear',[0,4],[0,2],[min,2*min]);
 assert.equal(small.map(3),2*min);
 assert.throws(()=>projection('linear',[0,3],[0,1],[max,0]).map(3),/Unrepresentable viewport projection/);
});
test('ordinary positive physical chart projection keeps its previous operation order and cached/fresh geometry parity',()=>{
 const s=new LinearScale([-123.5,145.75],[468,16]),t=new LinearScale([-123.5,145.75],[64,976]);
 for(let i=0;i<2000;i++){
  const x=-123.5+269.25*i/2000;
  assert.equal(s.map(x),468+(16-468)*((x+123.5)/269.25));
  assert.equal(t.map(x),64+(976-64)*((x+123.5)/269.25));
 }
 const data=new ColumnarData({x:Float64Array.of(-max,-1,0,1,max),y:Float64Array.of(-10,-5,0,5,10)});
 const spec={width:640,height:320,hitTesting:true,series:[{id:'p',kind:'line',data}],xAxis:{domain:[-max,max]}};
 const chart=createChartEngine(spec,{render(){},destroy(){}});
 assert.deepEqual(chart.getScene(),buildScene(spec));chart.update({...spec,width:800});
 assert.deepEqual(chart.getScene(),buildScene({...spec,width:800}));chart.destroy();
});

test('integral UTC inverse and tick subdivisions agree with exact rational epoch rounding across the Date range',()=>{
 // Floor(n/d + 1/2), including negative ties. The numerator and
 // denominator are exact integers, without any intermediate binary64
 // epoch value or normalized fraction produced by a PlotJS scale.
 function epoch(n,d){
  if(d<0n){n=-n;d=-d;}
  const numerator=2n*n+d,denominator=2n*d;
  const q=numerator/denominator;
  return Number(numerator<0n&&numerator%denominator!==0n?q-1n:q);
 }
 const domains=[[-limit,limit],[-limit,-limit+1],[-limit,-limit+17],
  [limit-1,limit],[limit-17,limit],[-3,4],[-1,0],[0,1],[0,17],[-17,-1]];
 let inversions=0;
 for(const [a,b] of domains){
  const A=BigInt(a),B=BigInt(b);
  for(const [c,d] of [[-13,19],[19,-13],[-7,0],[0,-7]]){
   const scale=new TimeScale([a,b],[c,d]),C=BigInt(8*c),D=BigInt(8*d);
   for(let p=8*Math.min(c,d);p<=8*Math.max(c,d);p++){
    const P=BigInt(p),expected=epoch(A*(D-P)+B*(P-C),D-C);
    assert.equal(scale.invert(p/8),expected,JSON.stringify({a,b,c,d,p}));
    inversions++;
   }
   for(const count of [2,3,4,7,17,64,97,1000]){
    const N=BigInt(count-1),expected=[];
    for(let i=0;i<count;i++){
     const I=BigInt(i),rounded=epoch(A*(N-I)+B*I,N);
     if(!expected.length||rounded!==expected.at(-1))expected.push(rounded);
    }
    assert.deepEqual(scale.ticks(count),expected,JSON.stringify({a,b,count}));
   }
  }
 }
 assert.equal(inversions,10*(2*257+2*57));
});
