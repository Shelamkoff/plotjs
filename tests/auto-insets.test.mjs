import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,buildScene,createChartEngine,createRegistry} from '../dist/index.js';
import {reserveAxisInsets,secondaryAxisBand} from '../dist/axis-label-layout.js';

const measure=label=>label.startsWith('X')?{width:160,height:40}:label.startsWith('Y')?{width:120,height:24}:{width:150,height:80};
const base={width:640,height:400,hitTesting:true,
 xAxis:{domain:[0,8],ticks:9,format:v=>'X'+v},yAxis:{domain:[0,8],ticks:9,format:v=>'Y'+v},
 yAxes:[{id:'alt',offset:64,domain:[0,8],ticks:9,format:v=>'A'+v}],
 series:[{id:'a',kind:'line',data:[{x:0,y:0},{x:8,y:8}]},{id:'b',kind:'scatter',yAxis:'alt',data:[{x:4,y:4}]}]};
const auto={measure,minGap:6,autoInsets:true},manual={measure,minGap:6};
function insetOf(scene){const p=scene.plot;return {left:p.x,top:p.y,right:scene.width-p.x-p.width,bottom:scene.height-p.y-p.height};}
function assertContained(scene,measure){
 const p=scene.plot,gap=scene.theme.tickGap;
 function axis(ticks,side,position){
  const horizontal=side==='top'||side==='bottom';
  for(const tick of ticks){
   const {width:w,height:h}=measure(tick.label);
   const left=horizontal?tick.position-w/2:side==='left'?position-gap-w:position+gap;
   const right=horizontal?tick.position+w/2:side==='left'?position-gap:position+gap+w;
   const top=!horizontal?tick.position-h/2:side==='top'?position-gap-h:position+gap;
   const bottom=!horizontal?tick.position+h/2:side==='top'?position-gap:position+gap+h;
   assert.ok(left>=-1e-8&&top>=-1e-8&&right<=scene.width+1e-8&&bottom<=scene.height+1e-8,JSON.stringify({side,tick,left,right,top,bottom}));
  }
 }
 axis(scene.xTicks,'bottom',p.y+p.height);
 axis(scene.yTicks,'left',p.x);
 for(const a of scene.valueAxes.slice(1))axis(a.ticks,a.side,a.position);
}

test('automatic insets reserve full outward label sizes, half along-axis extents and secondary offsets',()=>{
 for(const [orientation,expected] of [
  ['vertical',{left:126,right:220,top:40,bottom:46}],
  ['horizontal',{left:166,right:75,top:150,bottom:32}]
 ]){
  const config={...base,orientation},scene=buildScene({...config,axisLabelLayout:auto});
  assert.deepEqual(insetOf(scene),expected);
  assert.deepEqual(scene,buildScene({...config,insets:expected,axisLabelLayout:manual}));
  assertContained(scene,measure);
  assert.equal(scene.xTicks.length,9);assert.equal(scene.yTicks.length,9);
  assert.equal(scene.valueAxes[1].ticks.length,9);
  assert.equal(scene.valueAxes[0].ticks,orientation==='horizontal'?scene.xTicks:scene.yTicks);
 }
});
test('explicit insets and existing defaults are floors; turning the option off preserves previous behavior',()=>{
 const insets={left:140,top:10,right:230,bottom:20};
 const scene=buildScene({...base,insets,axisLabelLayout:auto});
 assert.deepEqual(insetOf(scene),{left:140,top:40,right:230,bottom:46});
 assert.deepEqual(scene,buildScene({...base,insets:insetOf(scene),axisLabelLayout:manual}));
 const explicit=buildScene({...base,insets,axisLabelLayout:{...manual,autoInsets:false}});
 assert.deepEqual(explicit,buildScene({...base,insets,axisLabelLayout:manual}));
 const tinyMetrics=()=>({width:0,height:0});
 assert.deepEqual(buildScene({...base,axisLabelLayout:{measure:tinyMetrics,autoInsets:true}}).plot,buildScene(base).plot);
});
test('auto layout captures each formatter and metric once and does not repeat extension measurement or build',()=>{
 const counts={format:0,measure:0,seriesMeasure:0,build:0,metricWidth:0,metricHeight:0};
 const registry=createRegistry().register('probe',{
  measure(){counts.seriesMeasure++;return {xPadding:12,yPadding:8};},
  build(){counts.build++;return [];}
 });
 const format=prefix=>v=>{counts.format++;return prefix+v;};
 const config={...base,series:[{id:'p',kind:'probe',data:[{x:0,y:0},{x:8,y:8}]}],
  xAxis:{...base.xAxis,format:format('X')},yAxis:{...base.yAxis,format:format('Y')},yAxes:[{...base.yAxes[0],format:format('A')}],
  axisLabelLayout:{autoInsets:true,measure(label){
   counts.measure++;const m=measure(label);
   return {get width(){counts.metricWidth++;return m.width;},get height(){counts.metricHeight++;return m.height;}};
  }}};
 const scene=buildScene(config,registry);
 assert.deepEqual(counts,{format:27,measure:27,seriesMeasure:1,build:1,metricWidth:27,metricHeight:27});
 assert.deepEqual(scene.xScale.range,[scene.plot.x+12,scene.plot.x+scene.plot.width-12]);
 assert.deepEqual(scene.yScale.range,[scene.plot.y+scene.plot.height-8,scene.plot.y+8]);
});
test('auto layout preserves domains, viewport projection, composed bars and hits against manual final-layout oracle',()=>{
 const columns=new ColumnarData({x:Float64Array.of(0,2,4,6,8),y:Float64Array.of(1,2,NaN,4,5)});
 for(const orientation of ['vertical','horizontal'])for(const barLayout of ['overlay','grouped','stacked']){
  const config={...base,width:900,height:620,orientation,barLayout,
   xAxis:{...base.xAxis,viewport:[1,7],tickMode:'nice'},
   series:[{id:'bar',kind:'bar',data:columns},{id:'bar2',kind:'bar',data:[{x:0,y:1},{x:6,y:1}]},{id:'bubble',kind:'bubble',yAxis:'alt',data:[{x:2,y:4,size:3}]}]};
  const scene=buildScene({...config,axisLabelLayout:auto});
  const exact=buildScene({...config,insets:insetOf(scene),axisLabelLayout:manual});
  assert.deepEqual(scene,exact);
  assert.deepEqual(scene.navigation.x.domain,[1,7]);assert.deepEqual(scene.navigation.x.fullDomain,[0,8]);
  assertContained(scene,measure);
 }
 const category={...base,series:[],xAxis:{scale:'category',categories:['Long category A','Long category B'],viewport:[.1,.2]},yAxis:{scale:'time',domain:[0,86400000],tickMode:'calendar'},yAxes:[]};
 const empty=buildScene({...category,axisLabelLayout:auto});
 assert.equal(empty.xTicks.length,0);
 assert.deepEqual(empty,buildScene({...category,insets:insetOf(empty),axisLabelLayout:manual}));
});
test('new physical ranges invalidate geometry and hit caches, equal final ranges reuse immutable marks',()=>{
 let factor=1;const data=new ColumnarData({x:Float64Array.of(0,4,8),y:Float64Array.of(0,4,8)});
 const config={...base,series:[{id:'a',kind:'line',data}],yAxes:[],axisLabelLayout:{autoInsets:true,measure:label=>{const m=measure(label);return {width:m.width*factor,height:m.height};}}};
 const renders=[],chart=createChartEngine(config,{render(scene){renders.push(scene);},destroy(){}});
 const first=renders[0],firstHit=chart.hitTest(first.xScale.map(4),first.yScale.map(4),0);
 assert.equal(firstHit.source.pointIndex,1);
 factor=1.5;chart.update(config);
 const second=renders[1];assert.notDeepEqual(second.plot,first.plot);assert.notEqual(second.marks[0],first.marks[0]);
 assert.deepEqual(chart.getScene(),buildScene(config));assert.equal(chart.hitTest(second.xScale.map(4),second.yScale.map(4),0).source.pointIndex,1);
 chart.update(config);assert.equal(renders[2].marks[0],second.marks[0]);
 factor=1;chart.update(config);assert.deepEqual(chart.getScene(),first);
 chart.destroy();
});
test('invalid auto settings and exhausted plots fail before rendering and leave the prior commit intact',()=>{
 let calls=0;
 const chart=createChartEngine(base,{render(){calls++;},destroy(){}});
 const old=chart.getScene();
 for(const invalid of [null,1,'true'])assert.throws(()=>chart.update({...base,axisLabelLayout:{measure,autoInsets:invalid}}),/automatic axis insets/);
 for(const size of [1000,Number.MAX_VALUE])assert.throws(()=>chart.update({...base,axisLabelLayout:{autoInsets:true,measure:()=>({width:size,height:size})}}),RangeError);
 for(const width of [345,346])assert.throws(()=>chart.update({...base,width,axisLabelLayout:auto}),RangeError);
 const narrow=buildScene({...base,width:347,axisLabelLayout:auto});
 assert.equal(narrow.plot.width,1);assertContained(narrow,measure);
 const registry=createRegistry().register('huge',{measure(){return {xPadding:160};},build(){throw Error('must not build');}});
 assert.throws(()=>buildScene({...base,series:[{id:'p',kind:'huge',data:[]}],axisLabelLayout:auto},registry),/padding exhausts/);
 assert.equal(calls,1);assert.deepEqual(chart.getScene(),old);
 chart.update({...base,axisLabelLayout:auto});assert.equal(calls,2);chart.destroy();
});
test('randomized measured insets contain every candidate and match manually specified final projections',()=>{
 let state=0x9e3779b9;
 const next=()=>state=(Math.imul(state,1664525)+1013904223)>>>0;
 for(let i=0;i<150;i++){
  const sizes={X:{width:next()%200,height:next()%60},Y:{width:next()%160,height:next()%60},A:{width:next()%180,height:next()%90}};
  const measure=label=>sizes[label[0]];
  const config={...base,width:1000+next()%200,height:600+next()%200,orientation:(next()>>>31)?'horizontal':'vertical',
   insets:{left:next()%90,right:next()%90,top:next()%90,bottom:next()%90},
   axisLabelLayout:{autoInsets:true,minGap:next()%10,measure}};
  const scene=buildScene(config);
  assertContained(scene,measure);
  assert.deepEqual(scene,buildScene({...config,insets:insetOf(scene),axisLabelLayout:{...config.axisLabelLayout,autoInsets:false}}));
 }
});

test('measured reservations use complete outward extent, half along-axis extent and exclude hidden candidates',()=>{
 const insets=Object.freeze({left:11,right:23,top:7,bottom:13});
 const metrics=Object.freeze([
  Object.freeze({width:80,height:20}),
  Object.freeze({width:20,height:48}),
  Object.freeze({width:1000,height:2000,hidden:true})
 ]);
 // Independent worked bounds: half width 40, half height 24,
 // outward width 80+5+9=94, outward height 48+5+9=62.
 const cases=[
  ['top',{left:40,right:40,top:62,bottom:13}],
  ['bottom',{left:40,right:40,top:7,bottom:62}],
  ['left',{left:94,right:23,top:24,bottom:24}],
  ['right',{left:11,right:94,top:24,bottom:24}]
 ];
 for(const [side,wanted] of cases){
  assert.deepEqual(reserveAxisInsets(insets,side,9,5,metrics),wanted);
  for(const absent of [[],[metrics[2]]])assert.equal(reserveAxisInsets(insets,side,9,5,absent),insets);
 }
 assert.deepEqual(insets,{left:11,right:23,top:7,bottom:13});
 assert.deepEqual(metrics,[{width:80,height:20},{width:20,height:48},{width:1000,height:2000,hidden:true}]);
 assert.equal(secondaryAxisBand(metrics,true,5,2),53);
 assert.equal(secondaryAxisBand(metrics,false,5,2),85);
 assert.equal(secondaryAxisBand([metrics[2]],true,5,12),6);
 assert.equal(secondaryAxisBand([],false,5,12),6);
 assert.equal(secondaryAxisBand([{width:0,height:0}],true,5,2),5);
 assert.equal(secondaryAxisBand(metrics,false,5,200),100);
 assert.throws(()=>reserveAxisInsets(insets,'right',Number.MAX_VALUE,0,[{width:Number.MAX_VALUE,height:1}]),
  {name:'RangeError',message:'Unrepresentable automatic axis inset'});
});
