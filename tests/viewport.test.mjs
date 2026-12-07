import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildScene,createChartEngine,createHitIndex,zoomViewport,panViewport} from '../dist/index.js';
const config=(extra={})=>({width:400,height:300,hitTesting:true,series:[{id:'a',kind:'line',data:[{x:0,y:0},{x:5,y:5},{x:10,y:10}]}],...extra});
test('viewport retains crossing line and strict visible scale, source and full domain',()=>{
 const s=buildScene(config({xAxis:{viewport:[2,8]}}));
 assert.deepEqual(s.navigation.x.fullDomain,[0,10]);assert.deepEqual(s.xScale.domain,[2,8]);
 const c=s.marks[0].coordinates;assert.ok(c[0]<s.plot.x);assert.ok(c[4]>s.plot.x+s.plot.width);
 assert.equal(c[2],s.xScale.map(5));assert.throws(()=>s.xScale.map(0));
 assert.equal(createHitIndex(s).hitTest(c[2],c[3],0).source.point.y,5);
 assert.equal(createHitIndex(s).hitTest(s.plot.x,c[1],0),undefined);
});
test('validation preserves full domain semantics and atomicity',()=>{
 const c=createChartEngine(config(),{render(){},destroy(){}});const frame=c.getFrame();
 for(const xAxis of [{viewport:[-1,8]},{viewport:[8,2]},{viewport:[3,3]},{viewport:[0,Infinity]},{viewport:null},{domain:[2,8],viewport:[3,7]}])assert.throws(()=>c.update(config({xAxis})));
 assert.equal(c.getFrame(),frame);c.destroy();
});
test('horizontal signed stacked bars retain cumulative endpoints and named axes',()=>{
 const s=buildScene(config({orientation:'horizontal',barLayout:'stacked',xAxis:{scale:'category',categories:['A','B','C'],viewport:[.5,2.5]},yAxis:{viewport:[-3,3]},yAxes:[{id:'r',viewport:[12,18]}],series:[{id:'a',kind:'bar',data:[{x:1,y:2},{x:2,y:-4}]},{id:'b',kind:'bar',data:[{x:1,y:4},{x:2,y:-2}]},{id:'r',kind:'line',yAxis:'r',data:[{x:0,y:10},{x:2,y:20}]}]}));
 assert.deepEqual(s.navigation.yAxes[0].fullDomain,[-6,6]);assert.deepEqual(s.navigation.yAxes[1].domain,[12,18]);
 assert.deepEqual(s.navigation.x.domain,[.5,2.5]);assert.deepEqual(s.yTicks.map(t=>t.label),['B','C']);
 const [x,y,w,h]=s.marks[1].coordinates;assert.ok(x+w>s.plot.x+s.plot.width);const result=createHitIndex(s).hitTest(x+w/8,y+h/2,0);assert.equal(result.source.point.y,4);
});
test('category window with no category centers and time/log extrapolation',()=>{
 const cat=buildScene(config({series:[{id:'a',kind:'line',data:[{x:0,y:0},{x:1,y:1}]}],xAxis:{scale:'category',categories:['a','b'],viewport:[.2,.8]}}));assert.deepEqual(cat.xTicks,[]);
 const time=buildScene(config({xAxis:{scale:'time',viewport:[2,8]}}));assert.deepEqual(time.xScale.domain,[2,8]);assert.throws(()=>buildScene(config({xAxis:{scale:'time',viewport:[2.1,8]}})));
 const log=buildScene(config({series:[{id:'a',kind:'line',data:[{x:Number.MIN_VALUE,y:0},{x:1,y:1},{x:1000,y:2}]}],xAxis:{scale:'log',viewport:[1,10]}}));assert.ok(log.marks[0].coordinates[0]<log.plot.x);assert.ok(log.marks[0].coordinates[4]>log.plot.x+log.plot.width);assert.ok(log.marks[0].coordinates.every(Number.isFinite));
});
test('zoom and pan are bounded, anchor-aware and independent of orientation',()=>{
 const x=buildScene(config()).navigation.x;
 assert.deepEqual(zoomViewport(x,2),[2.5,7.5]);assert.deepEqual(zoomViewport(x,2,0),[0,5]);assert.deepEqual(zoomViewport(x,2,1),[5,10]);
 const a=buildScene(config({xAxis:{viewport:[2,6]}})).navigation.x;
 assert.deepEqual(panViewport(a,.5),[4,8]);assert.ok(Math.abs(panViewport(a,10)[0]-6)<1e-12);assert.equal(panViewport(a,10)[1],10);assert.equal(panViewport(a,-10)[0],0);assert.ok(Math.abs(panViewport(a,-10)[1]-4)<1e-12);assert.deepEqual(zoomViewport(a,.1),[0,10]);
 assert.throws(()=>zoomViewport(a,0));assert.throws(()=>zoomViewport(a,2,2));assert.throws(()=>panViewport(a,NaN));
});
test('log-space zoom, millisecond rounding and detached immutable frame metadata',()=>{
 const log=buildScene(config({xAxis:{scale:'log',domain:[1,10000]},series:[]})).navigation.x;
 const [a,b]=zoomViewport(log,2);assert.ok(Math.abs(a-10)<1e-10&&Math.abs(b-1000)<1e-9);
 const time=buildScene(config({xAxis:{scale:'time',domain:[0,1]},series:[]})).navigation.x;assert.deepEqual(zoomViewport(time,100),[0,1]);
 const c=createChartEngine(config(),{render(){},destroy(){}});const n=c.getFrame().navigation;assert.ok(Object.isFrozen(n)&&Object.isFrozen(n.x)&&Object.isFrozen(n.x.fullDomain)&&Object.isFrozen(n.yAxes));c.destroy();
});
test('deterministic zoom and pan preserve ascending bounds on linear and log scales',()=>{
 let seed=1234567;const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
 for(const kind of ['linear','log']){
  const full=kind==='log'?[1e-300,1e300]:[-Number.MAX_VALUE,Number.MAX_VALUE];
  const axis=buildScene(config({series:[],xAxis:{scale:kind,domain:full}})).navigation.x;
  for(let i=0;i<1000;i++){
   const factor=1+9*rnd(),anchor=rnd(),window=zoomViewport(axis,factor,anchor),shift=panViewport({...axis,domain:window},(rnd()-.5)*8);
   for(const [a,b] of [window,shift])assert.ok(Number.isFinite(a)&&Number.isFinite(b)&&a<b&&a>=full[0]&&b<=full[1]);
  }
 }
});
test('unrepresentable projection is rejected, very narrow normalized windows remain navigable',()=>{
 const spec=config({series:[{id:'a',kind:'line',data:[{x:0,y:0},{x:Number.MAX_VALUE,y:1}]}],xAxis:{viewport:[0,Number.MIN_VALUE]}});
 assert.throws(()=>buildScene(spec),/Unrepresentable viewport projection/);
 const axis={kind:'linear',fullDomain:[-Number.MAX_VALUE,Number.MAX_VALUE],domain:[0,1],range:[0,100]};
 assert.deepEqual(zoomViewport(axis,2),[.25,.75]);assert.deepEqual(panViewport(axis,1),[1,2]);
});
test('custom builders receive full-domain projection but visible inversion and ticks',async()=>{
 const {createRegistry}=await import('../dist/index.js');
 let observed=false;
 const registry=createRegistry().register('probe',{build(series,c){
  assert.deepEqual(c.x.domain,[2,8]);assert.equal(c.x.invert(c.x.map(4)),4);assert.deepEqual(c.x.ticks(3),[2,5,8]);
  assert.ok(c.x.map(0)<c.x.range[0]);assert.throws(()=>c.x.map(-1));assert.throws(()=>c.x.map(NaN));
  observed=true;return [];
 }});
 buildScene(config({series:[{id:'p',kind:'probe',data:[{x:0,y:0},{x:10,y:1}]}],xAxis:{viewport:[2,8]}}),registry);assert.equal(observed,true);
});
