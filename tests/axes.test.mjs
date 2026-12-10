import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LogScale, TimeScale, buildScene, createRegistry } from '../dist/index.js';
const points = (...pairs) => pairs.map(([x,y])=>({x,y}));
const spec = (data,options={})=>({width:640,height:320,series:[{id:'a',kind:'line',data}],...options});
test('log scale endpoints, geometric midpoint, reversed range and strict domain',()=>{
  const s=new LogScale([1,100],[100,0]);
  assert.equal(s.map(1),100);assert.equal(s.map(100),0);assert.ok(Math.abs(s.map(10)-50)<1e-12);
  assert.ok(Math.abs(s.invert(50)-10)<1e-12);
  assert.deepEqual(s.ticks(2),[1,100]);assert.ok(Math.abs(s.ticks(3)[1]-10)<1e-12);
  for(const x of [0,-1,NaN,Infinity,101])assert.throws(()=>s.map(x),RangeError);
  assert.throws(()=>s.invert(-1),RangeError);assert.throws(()=>new LogScale([0,1],[0,1]),RangeError);
});
test('log scale handles adjacent, subnormal and huge finite domains',()=>{
  for(const [a,b] of [[Number.MIN_VALUE,2*Number.MIN_VALUE],[1,1+Number.EPSILON],[1e300,1e300+1e284],[Number.MIN_VALUE,Number.MAX_VALUE],[Number.MAX_VALUE/2,Number.MAX_VALUE]]){
    const s=new LogScale([a,b],[0,100]);assert.equal(s.map(a),0);assert.equal(s.map(b),100);
    assert.equal(s.invert(0),a);assert.equal(s.invert(100),b);
    const ticks=s.ticks(100);assert.equal(ticks[0],a);assert.equal(ticks.at(-1),b);
    for(let i=0;i<ticks.length;i++){assert.ok(Number.isFinite(ticks[i]));if(i)assert.ok(ticks[i]>ticks[i-1]&&s.map(ticks[i])>=s.map(ticks[i-1]));}
  }
  for(const n of [1,1.5,NaN,1001])assert.throws(()=>new LogScale([1,10],[0,1]).ticks(n),RangeError);
});
test('time scale uses integral epoch milliseconds including Date limits',()=>{
  const max=8640000000000000,s=new TimeScale([-max,max],[0,100]);
  assert.equal(s.map(-max),0);assert.equal(s.map(max),100);assert.equal(s.invert(50),0);
  const small=new TimeScale([0,2],[0,100]);assert.deepEqual(small.ticks(10),[0,1,2]);assert.equal(small.invert(25),1);
  for(const v of [0.1,NaN,max+1])assert.throws(()=>s.map(v),RangeError);
  assert.throws(()=>new TimeScale([0,1.5],[0,1]),RangeError);
});
test('manual domains validate data and measurement before series build',()=>{
  const s=buildScene(spec(points([1,2],[3,4]),{xAxis:{domain:[0,10]},yAxis:{domain:[-10,10]}}));
  assert.deepEqual(s.xScale.domain,[0,10]);assert.deepEqual(s.yScale.domain,[-10,10]);
  for(const [bad,error] of [
   [{xAxis:{domain:[2,4]}},{name:'RangeError',message:'Value outside fixed domain'}],
   [{yAxis:{domain:[0,3]}},{name:'RangeError',message:'Value outside fixed domain'}],
   [{xAxis:{domain:[3,1]}},{name:'RangeError',message:'Value outside fixed domain'}],
   [{xAxis:{scale:'unknown'}},{name:'TypeError',message:'Unknown numeric scale'}]
  ])assert.throws(()=>buildScene(spec(points([1,2],[3,4]),bad)),error);
  assert.throws(()=>buildScene(spec(points([1,null]),{xAxis:{domain:[2,3]}})),RangeError);
  const registry=createRegistry();let built=0;registry.register('test',{measure(){return {yValues:[10]};},build(){built++;return [];}});
  assert.throws(()=>buildScene({...spec([],{yAxis:{domain:[0,1]}}),series:[{id:'x',kind:'test',data:[]}]},registry),RangeError);assert.equal(built,0);
});
test('log axis auto bounds, gaps and required positive bar baseline',()=>{
  const s=buildScene(spec(points([1,1],[2,100]),{yAxis:{scale:'log'}}));assert.ok(s.yScale instanceof LogScale);
  assert.deepEqual(s.yScale.domain,[1,100]);
  for(const v of [Number.MIN_VALUE,1,Number.MAX_VALUE]){const a=buildScene(spec(points([0,v]),{yAxis:{scale:'log'}}));assert.ok(a.yScale.domain[0]>0&&a.yScale.domain[0]<a.yScale.domain[1]);}
  assert.deepEqual(buildScene(spec([],{yAxis:{scale:'log'}})).yScale.domain,[1,10]);
  assert.throws(()=>buildScene(spec(points([0,0]),{yAxis:{scale:'log'}})),RangeError);
  const bar={id:'a',kind:'bar',data:points([1,10])};
  assert.throws(()=>buildScene({...spec([],{yAxis:{scale:'log'}}),series:[bar]}),RangeError);
  assert.deepEqual(buildScene({...spec([],{yAxis:{scale:'log'}}),series:[{...bar,baseline:1}]}).yScale.domain,[1,10]);
});
test('time axes UTC labels and boundary extent',()=>{
  const max=8640000000000000;
  const cases=[
    [-max,[-max,-max+1],['-271821-04-20T00:00:00.000Z','-271821-04-20T00:00:00.001Z']],
    [0,[-1,0,1],['1969-12-31T23:59:59.999Z','1970-01-01T00:00:00.000Z','1970-01-01T00:00:00.001Z']],
    [max,[max-1,max],['+275760-09-12T23:59:59.999Z','+275760-09-13T00:00:00.000Z']]
  ];
  for(const [v,values,labels] of cases){
    const s=buildScene(spec(points([v,1]),{xAxis:{scale:'time',ticks:5}}));
    assert.ok(s.xScale instanceof TimeScale);
    assert.deepEqual(s.xScale.domain,[values[0],values.at(-1)]);
    assert.deepEqual(s.xTicks.map(t=>t.value),values);
    assert.deepEqual(s.xTicks.map(t=>t.label),labels);
  }
  assert.deepEqual(buildScene(spec([],{xAxis:{scale:'time'}})).xScale.domain,[0,1000]);
  assert.throws(()=>buildScene(spec(points([0.5,null]),{xAxis:{scale:'time'}})),RangeError);
});
test('category axis stable centers, labels, tick thinning and snapshot',()=>{
  const categories=['Alpha','Beta','Gamma','Delta','Epsilon'];
  const s=buildScene(spec(points([0,1],[4,2]),{xAxis:{scale:'category',categories,ticks:3}}));
  assert.deepEqual(s.xTicks.map(t=>t.label),['Alpha','Gamma','Epsilon']);assert.deepEqual(s.xScale.domain,[-0.5,4.5]);
  assert.ok(s.xScale.map(0)>s.plot.x);assert.ok(s.xScale.map(4)<s.plot.x+s.plot.width);
  assert.ok(Math.abs(s.xScale.invert(s.xScale.map(2))-2)<1e-12);
  categories[0]='changed';assert.equal(s.xTicks[0].label,'Alpha');
  const one=buildScene(spec(points([0,1]),{xAxis:{scale:'category',categories:['one']}}));assert.equal(one.xTicks.length,1);assert.equal(one.xTicks[0].position,one.plot.x+one.plot.width/2);
});
test('invalid categories, fractional/absent indices and Y category reject',()=>{
  for(const [categories,message] of [[[],'Categories must be a nonempty array'],[['a','a'],'Duplicate category label'],
   [[''],'Expected a nonempty string'],[['a',1],'Expected a nonempty string']])
   assert.throws(()=>buildScene(spec([],{xAxis:{scale:'category',categories}})),{name:'TypeError',message});
  for(const x of [-1,0.5,2])assert.throws(()=>buildScene(spec(points([x,null]),{xAxis:{scale:'category',categories:['a','b']}})),RangeError);
  assert.throws(()=>buildScene(spec([],{xAxis:{scale:'category',categories:['a'],domain:[0,1]}})),{name:'TypeError',message:'Category axes do not support explicit domains'});
  assert.throws(()=>buildScene(spec([],{yAxis:{scale:'category',categories:['a']}})),{name:'TypeError',message:'Unknown numeric scale'});
});
test('log inverse avoids intermediate overflow and large relative drift',()=>{
  const s=new LogScale([Number.MIN_VALUE,Number.MAX_VALUE],[0,1]);
  let previous=0;
  for(let i=0;i<=10000;i++){const value=s.invert(i/10000);assert.ok(Number.isFinite(value)&&value>=previous);previous=value;}
  for(const n of [1e-300,1e-150,1,1e150,1e300])assert.ok(Math.abs(s.invert(s.map(n))/n-1)<5e-13);
  const adjacent=new LogScale([1e300,1e300+1e284],[0,1]);assert.ok(adjacent.invert(0.75)>=adjacent.invert(0.25));
});
test('theme provides common geometry defaults and series overrides',()=>{
  const s=buildScene({width:640,height:320,theme:{gridWidth:0,axisWidth:2,tickGap:10,barWidth:24},series:[{id:'a',kind:'bar',data:points([0,2])},{id:'b',kind:'bar',style:{barWidth:8},data:points([1,3])}]});
  assert.equal(s.theme.gridWidth,0);assert.equal(s.theme.axisWidth,2);assert.equal(s.theme.tickGap,10);
  assert.equal(s.marks[0].coordinates[2],24);assert.equal(s.marks[1].coordinates[2],8);
  for(const theme of [{gridWidth:-1},{axisWidth:Infinity},{tickGap:-1},{barWidth:0}])assert.throws(()=>buildScene(spec([],{theme})),RangeError);
});
test('axis label positions must be representable',()=>{
  assert.throws(()=>buildScene({width:640,height:Number.MAX_VALUE,insets:{top:0,bottom:0},series:[],theme:{tickGap:Number.MAX_VALUE}}),RangeError);
});
test('seeded log projection stays finite and monotone over hundreds of decades',()=>{
  let state=43;const rand=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32);
  let evaluated=0,degenerate=0;
  for(let i=0;i<1000;i++){
    const a=10**(-308+616*rand()),b=10**(-308+616*rand());
    if(a===b){assert.throws(()=>new LogScale([a,b],[0,1]),RangeError);degenerate++;}
    else{evaluated++;
    const s=new LogScale([Math.min(a,b),Math.max(a,b)],[0,1]);let previous=0;
    for(let j=0;j<=10;j++){const v=s.invert(j/10);assert.ok(Number.isFinite(v)&&v>=previous);assert.ok(Math.abs(s.map(v)-j/10)<1e-10);previous=v;}
    }
  }
  assert.equal(evaluated+degenerate,1000);assert.ok(evaluated>990);
});
