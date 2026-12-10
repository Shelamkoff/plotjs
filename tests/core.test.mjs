import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LinearScale, extent, buildScene, createRegistry } from '../dist/index.js';

const spec = (series, extra = {}) => ({ width: 640, height: 320, series, ...extra });
const line = (data, extra = {}) => ({ id: 'a', kind: 'line', data, ...extra });
const pt = (x, y) => ({ x, y });

test('linear scale endpoints, reversed ranges and round trips', () => {
  const s = new LinearScale([-50, 150], [300, 20]);
  assert.equal(s.map(-50), 300); assert.equal(s.map(150), 20);
  assert.equal(s.invert(300), -50); assert.equal(s.invert(20), 150);
  for (let x = -50; x <= 150; x += 0.125) assert.ok(Math.abs(s.invert(s.map(x)) - x) < 1e-10);
});
test('linear scale rejects invalid and out-of-domain values', () => {
  for (const domain of [[1,1],[2,1],[0,Infinity],[NaN,1]]) assert.throws(() => new LinearScale(domain, [0,1]), RangeError);
  assert.throws(() => new LinearScale([0,1],[2,2]), RangeError);
  const s = new LinearScale([0,1],[0,2]);
  for (const v of [NaN,Infinity,-1,2]) assert.throws(() => s.map(v), RangeError);
  assert.throws(() => s.invert(3), RangeError);
});
test('overflowing span and tiny domains remain finite and monotonic', () => {
  const m = Number.MAX_VALUE;
  const s = new LinearScale([-m,m],[0,100]);
  assert.equal(s.map(0),50); assert.equal(s.invert(50),0);
  let previous = -Infinity;
  for (const x of [-m,-m/2,0,m/2,m]) { const p = s.map(x); assert.ok(Number.isFinite(p) && p >= previous); previous = p; }
  const tiny = new LinearScale([0,2*Number.MIN_VALUE],[0,100]);
  assert.equal(tiny.map(Number.MIN_VALUE),50);
  assert.equal(tiny.invert(50),Number.MIN_VALUE);
  assert.deepEqual(tiny.ticks(8),[0,Number.MIN_VALUE,2*Number.MIN_VALUE]);
});
test('extent handles empty and constant values without invalid bounds', () => {
  assert.deepEqual(extent([]),[0,1]); assert.deepEqual(extent([-4,7,-2]),[-4,7]);
  for (const value of [0,2,-2,Number.MIN_VALUE,-Number.MIN_VALUE,Number.MAX_VALUE,-Number.MAX_VALUE]) {
    const [a,b] = extent([value]); assert.ok(Number.isFinite(a) && Number.isFinite(b) && a < b && a <= value && b >= value);
  }
  assert.throws(() => extent([1,NaN]),RangeError);
});
test('fixed-seed randomized scale invariants on well-conditioned domains', () => {
  let state = 3421;
  const rand = () => { state = (Math.imul(state,1664525)+1013904223)>>>0; return state / 2**32; };
  for (let i=0;i<1000;i++) {
    const a=rand()*2e6-1e6, span=1+rand()*1e6, b=a+span;
    const s=new LinearScale([a,b],[0,1000]);
    const x=a+span*rand(); const y=x+(b-x)*rand();
    assert.ok(s.map(x)<=s.map(y));
    assert.ok(Math.abs(s.invert(s.map(x))-x)<=1e-8);
    const ticks=s.ticks(7); assert.equal(ticks[0],a); assert.equal(ticks.at(-1),b);
    assert.ok(ticks.every((v,j)=>j===0||v>ticks[j-1]));
  }
});
test('line gaps, singleton points and source order are preserved', () => {
  const data = Object.freeze([pt(4,4),pt(2,2),pt(3,null),pt(1,1)].map(Object.freeze));
  const s = buildScene(spec([line(data)]));
  assert.equal(s.marks.length,2); assert.equal(s.marks[0].type,'polyline'); assert.equal(s.marks[1].type,'dots');
  assert.deepEqual([...s.marks[0].coordinates],[s.xScale.map(4),s.yScale.map(4),s.xScale.map(2),s.yScale.map(2)]);
  assert.deepEqual([...s.marks[1].coordinates],[s.xScale.map(1),s.yScale.map(1)]);
  assert.deepEqual(data.map(x=>x.y),[4,2,null,1]);
});
test('null is not zero; independent x values and no-data bounds', () => {
  const s = buildScene(spec([line([pt(0,null),pt(3,10)]),line([pt(9,20)],{id:'b',kind:'scatter'})]));
  assert.deepEqual(s.xScale.domain,[0,9]); assert.deepEqual(s.yScale.domain,[10,20]);
  const empty=buildScene(spec([line([pt(4,null)])])); assert.deepEqual(empty.yScale.domain,[0,1]); assert.equal(empty.marks.length,0);
  const none=buildScene(spec([])); assert.deepEqual(none.xScale.domain,[0,1]); assert.deepEqual(none.yScale.domain,[0,1]);
});
test('invalid data, dimensions, duplicate IDs and unknown types fail', () => {
  for (const p of [pt(NaN,1),pt(1,Infinity),pt(1,undefined),pt('1',2),null]) assert.throws(()=>buildScene(spec([line([p])])),{"name":"TypeError","message":"Invalid point in series a"});
  assert.throws(()=>buildScene(spec([line([]),line([])])),{"name":"Error","message":"Duplicate series ID: a"});
  assert.throws(()=>buildScene(spec([line([],{kind:'absent'})])),{"name":"Error","message":"Unknown series kind: absent"});
  for(const width of [0,NaN,40,Infinity]) assert.throws(()=>buildScene(spec([],{width})),{"name":"RangeError","message":"Expected a finite positive number"});
});
test('theme precedence, palette wrap, registry isolation and custom builders', () => {
  const r=createRegistry();
  r.register('custom',{build(series,ctx){return [{type:'dots',coordinates:new Float64Array([ctx.x.map(series.data[0].x),ctx.y.map(series.data[0].y)]),color:ctx.style.fill,radius:ctx.style.radius}];}});
  const s=buildScene(spec([line([pt(0,1)],{kind:'custom',style:{fill:'#abc'}}),line([pt(1,2)],{id:'b',kind:'scatter'})],{theme:{palette:['#def']}}),r);
  assert.equal(s.marks[0].color,'#abc');assert.equal(s.marks[1].color,'#def');
  assert.throws(()=>r.register('line',{build(){return [];}}),{"name":"Error","message":"Duplicate series kind: line"});
  assert.throws(()=>buildScene(spec([line([],{kind:'custom'})])),{"name":"Error","message":"Unknown series kind: custom"});
  assert.throws(()=>buildScene(spec([],{theme:{palette:[]}})),{"name":"TypeError","message":"Palette must not be empty"});
});
test('colliding default labels preserve every tick value; custom labels remain caller-owned', () => {
  const s=buildScene(spec([line([pt(1e15,0),pt(1e15+1,1)])],{xAxis:{ticks:5}}));
  const values=[1e15,1e15+.25,1e15+.5,1e15+.75,1e15+1];
  const labels=['1000000000000000','1000000000000000.2','1000000000000000.5','1000000000000000.8','1000000000000001'];
  assert.deepEqual(s.xTicks.map(t=>t.value),values);
  assert.deepEqual(s.xTicks.map(t=>t.label),labels);
  assert.deepEqual(s.xTicks.map(t=>t.position),[64,202,340,478,616]);
  const data=[line([pt(0,0),pt(2,2)])];
  const custom=buildScene(spec(data,{xAxis:{ticks:5,format:v=>'USD '+v}}));
  assert.deepEqual(custom.xTicks.map(t=>t.label),['USD 0','USD 0.5','USD 1','USD 1.5','USD 2']);
  const repeated=buildScene(spec(data,{xAxis:{ticks:5,format:()=> 'same'}}));
  assert.deepEqual(repeated.xTicks.map(t=>[t.value,t.label]),[0,.5,1,1.5,2].map(value=>[value,'same']));
});
test('extreme finite domains retain all ticks and numerically meaningful finite labels', () => {
  // These decimal values are exactly representable as the displayed
  // Number strings, so no assumptions about formatting precision are needed.
  const signed=buildScene(spec([line([pt(-1e308,0),pt(1e308,1)])],{xAxis:{ticks:5}}));
  const expected=[-1e308,-5e307,0,5e307,1e308];
  assert.deepEqual(signed.xTicks.map(t=>t.value),expected);
  assert.deepEqual(signed.xTicks.map(t=>Number(t.label)),expected);
  const max=Number.MAX_VALUE;
  const s=buildScene(spec([line([pt(0,0),pt(max,1)])],{xAxis:{ticks:5}}));
  assert.deepEqual(s.xTicks.map(t=>t.value),[0,max/4,max/2,max*.75,max]);
  const numbers=s.xTicks.map(t=>Number(t.label));
  assert.equal(numbers[0],0);
  assert.ok(numbers.every((v,i)=>Number.isFinite(v)&&(i===0||v>numbers[i-1])));
});
test('invalid tick counts and plugin mark buffers are rejected', () => {
  const s = new LinearScale([0,1],[0,1]);
  for(const n of [0,1,1.5,NaN,Infinity,1001])assert.throws(()=>s.ticks(n),RangeError);
  const r=createRegistry();r.register('broken',{build(){return [{type:'dots',coordinates:new Float64Array([NaN,0]),color:'red',radius:1}];}});
  assert.throws(()=>buildScene(spec([line([pt(0,0)],{kind:'broken'})]),r),RangeError);
});


test('registry captures validated callbacks exactly once and preserves their receiver',()=>{
 const r=createRegistry();let builds=0,measures=0;
 const build=function(){assert.equal(this,definition);return [];};
 // A valid callable can have a nonstandard own bind property.
 Object.defineProperty(build,'bind',{value:null});
 const measure=function(){assert.equal(this,definition);return {yPadding:2};};
 const definition={
  get build(){builds++;return builds===1?build:null;},
  get measure(){measures++;return measures===1?measure:null;}
 };
 assert.equal(r.register('once',definition),r);
 const captured=r.get('once');
 assert.equal(builds,1);assert.equal(measures,1);
 assert.ok(Object.isFrozen(captured));
 assert.deepEqual(captured.build({},{}),[]);
 assert.deepEqual(captured.measure({},{}),{yPadding:2});
 assert.equal(builds,1);assert.equal(measures,1);
 assert.throws(()=>r.register('once',{build(){return [];}}),/Duplicate series kind/);
});
test('reentrant registration cannot overwrite a reserved series kind and failed captures release the reservation',()=>{
 const r=createRegistry(),definition={get build(){
  assert.throws(()=>r.get('outer'),/Unknown series kind/);
  assert.throws(()=>r.register('outer',{build(){return [];}}),/Duplicate series kind/);
  r.register('other',{build(){return [];}});return ()=>[];
 }};
 r.register('outer',definition);
 assert.ok(r.get('other'));assert.ok(r.get('outer'));
 const invalid={get build(){r.register('retry',{build(){return [];}});return ()=>[];}};
 assert.throws(()=>r.register('retry',invalid),/Duplicate series kind/);
 assert.throws(()=>r.get('retry'),/Unknown series kind/);
 assert.throws(()=>r.register('retry',{build(){return [];},get measure(){throw Error('capture failed');}}),/capture failed/);
 assert.throws(()=>r.get('retry'),/Unknown series kind/);
 assert.throws(()=>r.register('retry',{build(){return [];},measure:5}),/Invalid series measurement/);
 r.register('retry',{build(){return [];}});assert.ok(r.get('retry'));
});
