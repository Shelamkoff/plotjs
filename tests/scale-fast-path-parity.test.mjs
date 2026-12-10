import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LinearScale,LogScale,TimeScale,ColumnarData,buildScene,createChartEngine} from '../dist/index.js';
import {exactAffine,exactEpochAffine} from '../dist/affine-fallback.js';

// Frozen alpha.88 arithmetic reference. The exact quotient helper is
// unchanged by this optimization and independently tested by Fraction.
// Avoid overflow when subtracting very large opposite-sign endpoints.
function fraction(value, a, b) {
  if (value === a) return 0;
  if (value === b) return 1;
  const span = b - a;
  return Number.isFinite(span) ? (value - a) / span : (value / 2 - a / 2) / (b / 2 - a / 2);
}

function interpolate(a, b, t) {
  if (t === 0) return a;
  if (t === 1) return b;
  // Weighted endpoints avoid overflowing b-a across zero.
  const v = Math.sign(a) !== Math.sign(b) && a !== 0 && b !== 0
    ? a * (1 - t) + b * t
    : a + (b - a) * t;
  return Math.min(Math.max(a, b), Math.max(Math.min(a, b), v));
}

// Direction-specific policy chosen once, not from mutable data.
const MIN_NORMAL=2**-1022;
const CANCELLATION_RATIO=2**-26;
function affineMode(a,b,c,d) {
  const sourceSpan=Math.abs(b-a),targetSpan=Math.abs(d-c);
  // For a sign-crossing destination, even an ordinary-looking unit
  // fraction can lose the entire answer through cancellation.
  if(!Number.isFinite(sourceSpan)||!Number.isFinite(targetSpan)||
    sourceSpan<MIN_NORMAL||targetSpan<MIN_NORMAL||
    (c<0&&d>0)||(c>0&&d<0))return 2;
  // Use the smaller-magnitude endpoint as the origin on a range that
  // descends toward zero, preventing cancellation near its end.
  return Math.abs(d)<Math.abs(c)*CANCELLATION_RATIO?1:0;
}
function strictAffine(value,a,b,c,d,mode) {
  if(value===a)return c;
  if(value===b)return d;
  if(mode===2)return exactAffine(value,a,b,c,d);
  if(mode===1){
    const t=fraction(value,b,a);
    if(t<MIN_NORMAL)return exactAffine(value,a,b,c,d);
    return interpolate(d,c,t);
  }
  const t=fraction(value,a,b);
  // A nonzero real fraction may round to zero/subnormal before
  // multiplication by a large output span. Recover the final quotient.
  if(t<MIN_NORMAL)return exactAffine(value,a,b,c,d);
  return interpolate(c,d,t);
}


function baseline(value,a,b,c,d){
 return strictAffine(value,a,b,c,d,affineMode(a,b,c,d));
}
const max=Number.MAX_VALUE,min=Number.MIN_VALUE,normal=2**-1022;
const scratch=new DataView(new ArrayBuffer(8));
const SEED=0xa98c4de1;
let state=SEED;
const next=()=>state=(Math.imul(state,1664525)+1013904223)>>>0;
function randomFinite(){
 for(;;){scratch.setUint32(0,next());scratch.setUint32(4,next());const v=scratch.getFloat64(0);if(Number.isFinite(v))return v;}
}
function between(a,b){
 const t=next()/2**32;
 return Math.sign(a)!==Math.sign(b)?a*(1-t)+b*t:a+(b-a)*t;
}
function same(actual,expected,description){
 assert.ok(Object.is(actual,expected),JSON.stringify({description,actual,expected,actualNegativeZero:Object.is(actual,-0),expectedNegativeZero:Object.is(expected,-0)}));
}
function check(domain,range,values,positions,count){
 const scale=new LinearScale(domain,range),[a,b]=domain,[c,d]=range;
 for(const v of values)if(v>=a&&v<=b)same(scale.map(v),baseline(v,a,b,c,d),{domain,range,map:v});
 for(const p of positions)if(p>=Math.min(c,d)&&p<=Math.max(c,d))same(scale.invert(p),baseline(p,c,d,a,b),{domain,range,invert:p});
 const expected=[];
 for(let i=0;i<count;i++){
  const t=baseline(i,0,count-1,a,b);
  if(!expected.length||t>expected.at(-1))expected.push(t);
 }
 assert.deepEqual(scale.ticks(count),expected);
}
test('all affine modes preserve alpha.88 bit patterns, including signed zero and descending inverses',()=>{
 state=SEED;
 const domains=[[-max,max],[-1,1],[0,max],[0,2],[-0,min],[min,5*min],[-5*min,-min],[normal,normal+min],[1,1+Number.EPSILON],[-max,-max/2],[-100,100],[1e-250,1e250]];
 const ranges=[[0,max],[max,0],[-max,max],[max,-max],[0,1],[1,-0],[-0,1],[-1,-0],[-0,-1],[min,5*min],[5*min,min],[16,468],[468,16],[normal,normal+min]];
 const probes=[-max,-1e250,-1,-normal,-min,-0,0,min,normal,1,1e250,max];
 for(const domain of domains)for(const range of ranges){
  const values=[...domain,...probes,between(...domain)],positions=[...range,...probes,between(...range)];
  check(domain,range,values,positions,19);
 }
});
test('seeded finite-bit differential projection and tick audit agrees with alpha.88',()=>{
 state=SEED;let checked=0,rejected=0;
 for(let i=0;i<12000;i++){
  const domain=[randomFinite(),randomFinite()].sort((a,b)=>a-b),range=[randomFinite(),randomFinite()];
  if(domain[0]===domain[1]||range[0]===range[1]){
   assert.throws(()=>new LinearScale(domain,range),{name:'RangeError',message:'Domain must ascend and range must not be constant'});
   rejected++;
  }else{
   const values=[...domain,between(...domain),randomFinite(),randomFinite()];
   const positions=[...range,between(...range),randomFinite(),randomFinite()];
   check(domain,range,values,positions,2+next()%11);checked++;
  }
 }
 assert.equal(checked+rejected,12000);assert.ok(checked>11900);
});
test('scalar snapshots remain detached from caller arrays and preserve inclusive validation',()=>{
 const domain=[-100,100],range=[468,16],s=new LinearScale(domain,range);
 domain[0]=-1000;range[0]=0;
 assert.deepEqual(s.domain,[-100,100]);assert.deepEqual(s.range,[468,16]);
 assert.ok(Object.isFrozen(s)&&Object.isFrozen(s.domain)&&Object.isFrozen(s.range));
 assert.equal(s.map(0),242);assert.equal(s.invert(242),0);
 for(const x of [NaN,Infinity,-Infinity,-101,101])assert.throws(()=>s.map(x),RangeError);
 for(const x of [NaN,Infinity,-Infinity,15,469])assert.throws(()=>s.invert(x),RangeError);
 assert.throws(()=>new LinearScale([0,0],[0,1]),RangeError);
});
test('log half projections use alpha.88 affine arithmetic and integral time mapping keeps its policy',()=>{
 for(const domain of [[Number.MIN_VALUE,max],[1,1+64*Number.EPSILON],[1,1000]])for(const range of [[468,16],[0,max],[-max,max]]){
  const scale=new LogScale(domain,range),[a,b]=domain,[c,d]=range;
  const logDistance=(x,y)=>{const r=(y-x)/x;return Number.isFinite(r)?Math.log1p(r):Math.log(y)-Math.log(x);};
  const span=logDistance(a,b);
  for(const x of scale.ticks(31)){
   const t=logDistance(a,x)/span,mid=baseline(.5,0,1,c,d);
   let expected;
   if(x===a)expected=c;else if(x===b)expected=d;
   else if(t<=.5){
    const p=baseline(Math.max(0,t),0,1,c,d);
    expected=c<d?Math.min(p,mid):Math.max(p,mid);
   }else{
    const p=baseline(Math.min(.5,Math.max(0,logDistance(x,b)/span)),0,1,d,c);
    expected=c<d?Math.max(p,mid):Math.min(p,mid);
   }
   same(scale.map(x),expected,{domain,range,x});
  }
 }
 for(const domain of [[-8640000000000000,8640000000000000],[0,1],[1000,2000]])for(const range of [[468,16],[0,max],[-max,max]]){
  const scale=new TimeScale(domain,range);
  for(const x of scale.ticks(31))same(scale.map(x),baseline(x,...domain,...range),{domain,range,x});
  for(const p of range)same(scale.invert(p),exactEpochAffine(p,...range,...domain)||0,{domain,range,p});
 }
});
test('optimized ordinary and exceptional projection produce the same cache and fresh scene geometry',()=>{
 const data=new ColumnarData({x:Float64Array.of(-max,-1,0,1,max),y:Float64Array.of(-10,-5,0,5,10)});
 const spec={width:640,height:320,hitTesting:true,series:[{id:'p',kind:'line',data}],xAxis:{domain:[-max,max]}};
 const chart=createChartEngine(spec,{render(){},destroy(){}});
 for(const width of [640,720,640]){
  const next={...spec,width};chart.update(next);
  const scene=chart.getScene();assert.deepEqual(scene,buildScene(next));
  for(let i=0;i<5;i++){
   same(scene.marks[0].coordinates[2*i],baseline(data.xAt(i),...scene.xScale.domain,...scene.xScale.range),{width,i});
   same(scene.marks[0].coordinates[2*i+1],baseline(data.yAt(i),...scene.yScale.domain,...scene.yScale.range),{width,i});
  }
 }
 chart.destroy();
});

test('linear and integral time mapping toward zero preserve a non-dyadic adjacent-endpoint residual',()=>{
 // The last source interval is 2^-51 on [0,3], or one millisecond
 // on [0,3*2^51]. Both represent the exact fraction 1/(3*2^51)
 // of the full span. Multiplication by the output endpoint gives
 // 2^49/3, a single correctly rounded division of exact integers.
 const magnitude=2**100,wanted=2**49/3;
 const cases=[[LinearScale,[0,3],3-2**-51],[TimeScale,[0,3*2**51],3*2**51-1]];
 let checked=0;
 for(const [Scale,domain,probe] of cases)for(const sign of [1,-1]){
  const range=[sign*magnitude,sign*0],s=new Scale(domain,range);
  assert.equal(s.map(domain[0]),range[0]);
  assert.equal(s.map(domain[1]),range[1]);
  assert.equal(s.map(probe),sign*wanted);
  assert.ok(Math.abs(s.map(probe))>0);
  assert.equal(s.invert(range[0]),domain[0]);
  assert.equal(s.invert(range[1]),domain[1]);
  assert.throws(()=>s.map(domain[1]+1),RangeError);
  checked++;
 }
 assert.equal(checked,4);
});
