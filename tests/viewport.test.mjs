import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildScene,createChartEngine,createHitIndex,zoomViewport,panViewport} from '../dist/index.js';
const config=(extra={})=>({width:400,height:300,hitTesting:true,series:[{id:'a',kind:'line',data:[{x:0,y:0},{x:5,y:5},{x:10,y:10}]}],...extra});
test('viewport retains crossing line and strict visible scale, source and full domain',()=>{
 const s=buildScene(config({xAxis:{viewport:[2,8]}}));
 assert.deepEqual(s.navigation.x.fullDomain,[0,10]);assert.deepEqual(s.xScale.domain,[2,8]);
 const c=s.marks[0].coordinates;assert.ok(c[0]<s.plot.x);assert.ok(c[4]>s.plot.x+s.plot.width);
 assert.equal(c[2],s.xScale.map(5));assert.throws(()=>s.xScale.map(0),{name:'RangeError',message:'Value outside scale domain'});
 assert.equal(createHitIndex(s).hitTest(c[2],c[3],0).source.point.y,5);
 assert.equal(createHitIndex(s).hitTest(s.plot.x,c[1],0),undefined);
});
test('validation preserves full domain semantics and atomicity',()=>{
 const c=createChartEngine(config(),{render(){},destroy(){}});const frame=c.getFrame();
 const invalid={name:'RangeError',message:'Viewport must ascend within the full domain'};
 for(const [xAxis,error] of [[{viewport:[-1,8]},invalid],[{viewport:[8,2]},invalid],[{viewport:[3,3]},invalid],
  [{viewport:[0,Infinity]},invalid],[{viewport:null},{name:'TypeError',message:'Viewport must be a pair'}],
  [{domain:[2,8],viewport:[3,7]},{name:'RangeError',message:'Value outside fixed domain'}]]){
  assert.throws(()=>c.update(config({xAxis})),error);
  assert.equal(c.getFrame(),frame);
 }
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
 const time=buildScene(config({xAxis:{scale:'time',viewport:[2,8]}}));assert.deepEqual(time.xScale.domain,[2,8]);assert.throws(()=>buildScene(config({xAxis:{scale:'time',viewport:[2.1,8]}})),{name:'RangeError',message:'Expected integral UTC epoch milliseconds in Date range'});
 const log=buildScene(config({series:[{id:'a',kind:'line',data:[{x:Number.MIN_VALUE,y:0},{x:1,y:1},{x:1000,y:2}]}],xAxis:{scale:'log',viewport:[1,10]}}));assert.ok(log.marks[0].coordinates[0]<log.plot.x);assert.ok(log.marks[0].coordinates[4]>log.plot.x+log.plot.width);assert.ok(log.marks[0].coordinates.every(Number.isFinite));
});
test('zoom and pan are bounded, anchor-aware and independent of orientation',()=>{
 const x=buildScene(config()).navigation.x;
 assert.deepEqual(zoomViewport(x,2),[2.5,7.5]);assert.deepEqual(zoomViewport(x,2,0),[0,5]);assert.deepEqual(zoomViewport(x,2,1),[5,10]);
 const a=buildScene(config({xAxis:{viewport:[2,6]}})).navigation.x;
 assert.deepEqual(panViewport(a,.5),[4,8]);assert.ok(Math.abs(panViewport(a,10)[0]-6)<1e-12);assert.equal(panViewport(a,10)[1],10);assert.equal(panViewport(a,-10)[0],0);assert.ok(Math.abs(panViewport(a,-10)[1]-4)<1e-12);assert.deepEqual(zoomViewport(a,.1),[0,10]);
 assert.throws(()=>zoomViewport(a,0),{name:'RangeError',message:'Invalid zoom factor or anchor'});assert.throws(()=>zoomViewport(a,2,2),{name:'RangeError',message:'Invalid zoom factor or anchor'});assert.throws(()=>panViewport(a,NaN),{name:'RangeError',message:'Invalid pan delta'});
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
  assert.ok(c.x.map(0)<c.x.range[0]);assert.throws(()=>c.x.map(-1),{name:'RangeError',message:'Value outside full scale domain'});assert.throws(()=>c.x.map(NaN),{name:'RangeError',message:'Value outside full scale domain'});
  observed=true;return [];
 }});
 buildScene(config({series:[{id:'p',kind:'probe',data:[{x:0,y:0},{x:10,y:1}]}],xAxis:{viewport:[2,8]}}),registry);assert.equal(observed,true);
});

test('zoom and pan preserve exact dyadic anchors, span and full-domain limits without mutating axis metadata',()=>{
 // The source is [16,48] inside [0,64]. For a factor of two,
 // the new span is sixteen; anchor fractions choose a displacement
 // of 0,4,8,12 or 16. The values below are independent literals.
 const zooms=[[2,0,[16,32]],[2,.25,[20,36]],[2,.5,[24,40]],[2,.75,[28,44]],[2,1,[32,48]],
  [4,.25,[22,30]],[4,.75,[34,42]],[1,.25,[16,48]],[.5,.5,[0,64]],[.25,1,[0,64]]];
 const pans=[[0,[16,48]],[.125,[20,52]],[-.125,[12,44]],[.25,[24,56]],[-.25,[8,40]],
  [.5,[32,64]],[-.5,[0,32]],[4,[32,64]],[-4,[0,32]]];
 let checked=0;
 for(const kind of ['linear','time','category'])for(const range of [[32,160],[160,32]]){
  const shift=kind==='category'?-.5:0,translate=pair=>pair.map(v=>v+shift);
  const axis=Object.freeze({kind,fullDomain:Object.freeze(translate([0,64])),
   domain:Object.freeze(translate([16,48])),range:Object.freeze(range)});
  for(const [factor,anchor,expected] of zooms){
   const result=zoomViewport(axis,factor,anchor);
   assert.deepEqual(result,translate(expected));assert.ok(Object.isFrozen(result));assert.notEqual(result,axis.domain);checked++;
  }
  for(const [delta,expected] of pans){
   const result=panViewport(axis,delta);
   assert.deepEqual(result,translate(expected));assert.ok(Object.isFrozen(result));assert.notEqual(result,axis.domain);checked++;
  }
  assert.deepEqual(axis.domain,translate([16,48]));assert.deepEqual(axis.fullDomain,translate([0,64]));
  for(const factor of [0,-1,NaN,Infinity,-Infinity])
   assert.throws(()=>zoomViewport(axis,factor),{name:'RangeError',message:'Invalid zoom factor or anchor'});
  for(const anchor of [-.25,1.25,NaN,Infinity])
   assert.throws(()=>zoomViewport(axis,2,anchor),{name:'RangeError',message:'Invalid zoom factor or anchor'});
  for(const delta of [NaN,Infinity,-Infinity])
   assert.throws(()=>panViewport(axis,delta),{name:'RangeError',message:'Invalid pan delta'});
 }
 assert.equal(checked,114);
});

test('explicit viewport retains offscreen vertices and exact hit provenance across horizontal and vertical updates',()=>{
 const points=[{x:0,y:2,size:1},{x:4,y:4,size:2},{x:8,y:6,size:3},{x:12,y:8,size:4},{x:16,y:10,size:5}];
 for(const orientation of ['vertical','horizontal']){
  const horizontal=orientation==='horizontal';
  const make=window=>config({width:192,height:192,insets:{left:32,right:32,top:32,bottom:32},orientation,
   xAxis:{domain:[0,16],viewport:window},yAxis:{domain:[0,16],viewport:[0,16]},
   series:[{id:'a',kind:'line',style:{stroke:'blue',lineWidth:2},data:points}]});
  let renders=0,updates=0;
  const chart=createChartEngine(make([4,12]),{render(){renders++;},destroy(){}});chart.on('update',()=>updates++);
  function verify(scene,index,window,category){
   const physical=points.map((p,i)=>horizontal?[32+8*p.y,category[i]]:[category[i],160-8*p.y]);
   const hits=points.map((point,i)=>({source:{kind:'cartesian',seriesId:'a',pointIndex:i,point},
    geometry:{kind:'point',x:physical[i][0],y:physical[i][1]}}));
   assert.deepEqual(scene.navigation.x,{kind:'linear',fullDomain:[0,16],domain:window,range:[32,160]});
   assert.deepEqual(scene.plot,{x:32,y:32,width:128,height:128});
   assert.deepEqual(scene.marks,[{type:'polyline',color:'blue',lineWidth:2,coordinates:Float64Array.from(physical.flat())}]);
   assert.deepEqual(scene.hitTargets,hits);
   const scale=horizontal?scene.yScale:scene.xScale;
   assert.deepEqual(scale.domain,window);
   for(const [i,p] of points.entries()){
    const [x,y]=physical[i];
    if(p.x>=window[0]&&p.x<=window[1]){
     assert.equal(scale.map(p.x),category[i]);
     assert.deepEqual(index.hitTest(x,y,0),{...hits[i],distance:0});
    }else{
     assert.throws(()=>scale.map(p.x),{name:'RangeError',message:'Value outside scale domain'});
     assert.equal(index.hitTest(x,y,0),undefined);
    }
   }
  }
  try{
   const first=chart.getScene(),oldIndex=createHitIndex(first),oldFrame=chart.getFrame();
   verify(first,chart,[4,12],[-32,32,96,160,224]);
   assert.equal(chart.getHitTargetCount(),5);
   assert.throws(()=>chart.update(make([12,4])),{name:'RangeError',message:'Viewport must ascend within the full domain'});
   assert.equal(chart.getFrame(),oldFrame);assert.deepEqual([renders,updates],[1,0]);
   chart.update(make([0,8]));
   verify(chart.getScene(),chart,[0,8],[32,96,160,224,288]);
   verify(first,oldIndex,[4,12],[-32,32,96,160,224]);
   assert.deepEqual([renders,updates],[2,1]);
  }finally{chart.destroy();}
 }
});
