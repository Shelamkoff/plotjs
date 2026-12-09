import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LinearScale,niceLinearTicks,buildScene,createChartEngine} from '../dist/index.js';

const spec={width:400,height:240,series:[{id:'a',kind:'line',data:[{x:0,y:0},{x:10,y:2}]}]};

test('nice linear ticks use the smallest qualifying decimal 1/2/5 grid without expanding the domain',()=>{
 assert.deepEqual(niceLinearTicks([1.1,8.9],5),[2,4,6,8]);
 assert.deepEqual(niceLinearTicks([-8.9,-1.1],5),[-8,-6,-4,-2]);
 assert.deepEqual(niceLinearTicks([-.3,.3],7),[-.3,-.2,-.1,0,.1,.2,.3]);
 assert.deepEqual(niceLinearTicks([0,.8],5),[0,.2,.4,.6,.8]);
 assert.deepEqual(niceLinearTicks([0,2],5),[0,.5,1,1.5,2]);
 assert.deepEqual(niceLinearTicks([1e15,1e15+1],5),[1e15,1e15+.5,1e15+1]);
 assert.deepEqual(niceLinearTicks([1.01,1.19],2),[1.01,1.19]);
 assert.deepEqual(niceLinearTicks([.91,1.09],2),[.91,1.09]);
 for(const count of [1,1001,NaN,Infinity,2.5,null,'3'])assert.throws(()=>niceLinearTicks([0,1],count),RangeError);
 for(const domain of [[1,1],[2,1],[0,Infinity],[NaN,1]])assert.throws(()=>niceLinearTicks(domain),RangeError);
});

test('nice ticks stay finite, strictly increasing and bounded across extreme binary64 domains',()=>{
 const m=Number.MAX_VALUE,t=Number.MIN_VALUE;
 assert.deepEqual(niceLinearTicks([-m,m],5),[-1e308,0,1e308]);
 assert.deepEqual(niceLinearTicks([0,2*t],8),[0,t,2*t]);
 const domains=[[-m,m],[-m,0],[0,m],[m*(1-Number.EPSILON),m],[-2*t,2*t],[t,2*t],[-2*t,-t],[1,1+Number.EPSILON],[-1-Number.EPSILON,-1],[-1e-300,1e300],[1e-323,1e-300]];
 const assertInvariants=(domain,count)=>{
  const ticks=niceLinearTicks(domain,count);
  assert.ok(ticks.length>=2&&ticks.length<=count,JSON.stringify({domain,count,ticks}));
  const scale=new LinearScale(domain,[500,0]);
  for(let i=0;i<ticks.length;i++){
   const tick=ticks[i];
   assert.ok(Number.isFinite(tick)&&tick>=domain[0]&&tick<=domain[1]);
   assert.ok(i===0||tick>ticks[i-1]);
   assert.ok(Number.isFinite(scale.map(tick)));
  }
 };
 for(const domain of domains)for(const count of [2,3,7,25,1000])assertInvariants(domain,count);
 // Draw arbitrary finite binary64 endpoints, not just normal decimal values.
 let state=0x5f3759df;
 const next=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state;};
 const buf=new DataView(new ArrayBuffer(8));
 const random=()=>{buf.setUint32(0,next());buf.setUint32(4,next());return buf.getFloat64(0);};
 let cases=0;
 for(let i=0;i<3000;i++){
  const a=random(),b=random();if(!Number.isFinite(a)||!Number.isFinite(b)||a===b)continue;
  const domain=[Math.min(a,b),Math.max(a,b)];
  assertInvariants(domain,2+next()%50);cases++;
 }
 assert.ok(cases>2900);
});

test('nice ticks honor viewport, logical orientation, named value axes and custom formatters',()=>{
 const config={...spec,xAxis:{domain:[0,10],viewport:[1.1,8.9],ticks:5,tickMode:'nice',format:x=>'x='+x},
  yAxis:{domain:[0,2],ticks:5,tickMode:'nice'},yAxes:[{id:'alt',domain:[-10,10],viewport:[-8.9,-1.1],ticks:5,tickMode:'nice'}]};
 const normal=buildScene(config);
 assert.deepEqual(normal.xScale.domain,[1.1,8.9]);
 assert.deepEqual(normal.navigation.x.fullDomain,[0,10]);
 assert.deepEqual(normal.xTicks.map(t=>t.value),[2,4,6,8]);
 assert.deepEqual(normal.xTicks.map(t=>t.label),['x=2','x=4','x=6','x=8']);
 assert.deepEqual(normal.yTicks.map(t=>t.value),[0,.5,1,1.5,2]);
 assert.deepEqual(normal.valueAxes[1].ticks.map(t=>t.value),[-8,-6,-4,-2]);
 for(const t of normal.xTicks)assert.equal(t.position,normal.xScale.map(t.value));
 const horizontal=buildScene({...config,orientation:'horizontal'});
 assert.deepEqual(horizontal.yTicks.map(t=>t.value),[2,4,6,8]);
 assert.deepEqual(horizontal.xTicks.map(t=>t.value),[0,.5,1,1.5,2]);
 const even=buildScene({...config,xAxis:{...config.xAxis,tickMode:'even'},yAxis:{...config.yAxis,tickMode:'even'},yAxes:[{...config.yAxes[0],tickMode:'even'}]});
 assert.deepEqual(even.marks,normal.marks);
 assert.deepEqual(even.navigation,normal.navigation);
 assert.deepEqual(even.xTicks.map(t=>t.value),even.xScale.ticks(5));
 assert.deepEqual(buildScene(spec).xTicks.map(t=>t.value),[0,2.5,5,7.5,10]);
});

test('nice mode rejects unsupported scales and invalid options without committing a chart update',()=>{
 const wrong=[{scale:'log',tickMode:'nice'},{scale:'time',tickMode:'nice'},{scale:'category',categories:['A'],tickMode:'nice'},{tickMode:'auto'},{tickMode:null}];
 for(const xAxis of wrong)assert.throws(()=>buildScene({...spec,series:[],xAxis}),TypeError);
 for(const xAxis of [{scale:'log',tickMode:'even'},{scale:'time',tickMode:'even'},{scale:'category',categories:['A'],tickMode:'even'}])assert.doesNotThrow(()=>buildScene({...spec,series:[],xAxis}));
 let renders=0;
 const chart=createChartEngine(spec,{render(){renders++;},destroy(){}});
 const old=chart.getScene();assert.throws(()=>chart.update({...spec,yAxis:{tickMode:'auto'}}),TypeError);
 assert.equal(renders,1);assert.deepEqual(chart.getScene().xTicks,old.xTicks);
 chart.update({...spec,xAxis:{tickMode:'nice'}});assert.equal(renders,2);chart.destroy();
});

test('nice decimal grids match an enumerated lattice, including full even fallback',()=>{
 // Finite exhaustive domain: integer endpoints -20..20. A fixed
 // table of decimal grids in tenths avoids the production decimal
 // decomposition, exponent selection and signed floor/ceiling code.
 const counts=[2,3,5,9,17],grids=[1,2,5,10,20,50,100,200,500].map(step=>({step,
  ticks:Array.from({length:1001},(_,i)=>i-500).filter(i=>i%step===0)}));
 let cases=0,interiorFallbacks=0;
 for(let a=-20;a<20;a++)for(let b=a+1;b<=20;b++)for(const count of counts){
  const grid=grids.find(g=>g.step*(count-1)>=(b-a)*10);
  const selected=grid.ticks.filter(v=>v>=10*a&&v<=10*b).map(v=>v/10);
  // Powers-of-two subdivision denominators make every fallback value
  // exactly representable. Never use LinearScale as the oracle.
  const expected=selected.length>=2?selected:Array.from({length:count},(_,i)=>a+(b-a)*i/(count-1));
  if(selected.length<2&&count>2)interiorFallbacks++;
  assert.deepEqual(niceLinearTicks([a,b],count),expected,JSON.stringify({a,b,count,step:grid.step}));
  cases++;
 }
 assert.equal(cases,4100);
 assert.ok(interiorFallbacks>0,'must exercise fallback with interior ticks');
});
