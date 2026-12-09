import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,LinearScale,LogScale,TimeScale,buildScene,createChartEngine,prepareViewportLayout,previewChartLayout} from '../dist/index.js';

const base={width:400,height:300,series:[],xAxis:{domain:[0,100],ticks:'auto'},yAxis:{domain:[0,100],ticks:'auto'}};
const logicalX=s=>s.orientation==='horizontal'?s.yTicks:s.xTicks;
const gap=(ticks,spacing)=>{for(let i=1;i<ticks.length;i++)assert.ok(Math.abs(ticks[i].position-ticks[i-1].position)>=spacing,JSON.stringify({spacing,ticks}));};
const count=(span,spacing)=>Math.min(1000,Math.max(2,Math.floor(span/spacing)+1));
function assertSubset(actual,all,spacing){
 // Independently enumerate feasible subsets for small candidate grids.
 assert.ok(all.length<=14);
 let best=0;
 for(let mask=0;mask<2**all.length;mask++){
  let last,selected=0,ok=true;
  for(let i=0;i<all.length;i++)if(mask&(1<<i)){
   const p=all[i].position;
   if(last!==undefined&&Math.abs(p-last)<spacing){ok=false;break;}
   selected++;last=p;
  }
  if(ok)best=Math.max(best,selected);
 }
 assert.equal(actual.length,best);gap(actual,spacing);
 for(const t of actual)assert.ok(all.some(a=>a.value===t.value&&a.position===t.position&&a.label===t.label));
 if(all.length)assert.equal(actual[0].value,all[0].value);
}
test('automatic tick density adapts on resize, preserves default numeric mode and permits one tick in a tiny range',()=>{
 const small=buildScene(base),wide=buildScene({...base,width:640,height:500});
 assert.equal(small.xTicks.length,5);assert.equal(small.yTicks.length,4);
 assert.equal(wide.xTicks.length,9);assert.equal(wide.yTicks.length,8);
 gap(wide.xTicks,64);gap(wide.yTicks,64);
 const manual={...base,xAxis:{domain:[0,100],ticks:5},yAxis:{domain:[0,100],ticks:5}};
 assert.deepEqual(buildScene(manual),buildScene({...base,xAxis:{domain:[0,100]},yAxis:{domain:[0,100]}}));
 const tiny=buildScene({...base,width:90,height:49});
 assert.deepEqual(tiny.xTicks.map(t=>t.value),[0]);assert.deepEqual(tiny.yTicks.map(t=>t.value),[0]);
 assert.deepEqual(tiny.xScale.domain,[0,100]);assert.equal(tiny.xScale.map(100),tiny.plot.x+tiny.plot.width);
 const hugeSpacing=buildScene({...base,xAxis:{...base.xAxis,tickSpacing:Number.MAX_VALUE}});
 assert.equal(hugeSpacing.xTicks.length,1);
 const capped=buildScene({...base,xAxis:{...base.xAxis,tickSpacing:Number.MIN_VALUE}});
 assert.equal(capped.xTicks.length,1000);gap(capped.xTicks,Number.MIN_VALUE);
});
test('final projected spacing is enforced after all measured reservations, preserving marks and hits',()=>{
 const data=new ColumnarData({x:Float64Array.of(0,20,50,80,100),y:Float64Array.of(0,20,50,80,100)});
 const spec={...base,width:720,height:500,series:[{id:'p',kind:'line',data}],hitTesting:true,
  xAxis:{...base.xAxis,tickSpacing:60,format:v=>'X'+v},yAxis:{...base.yAxis,tickSpacing:64,format:v=>'Y'+v},
  axisLabelLayout:{measure:label=>label.startsWith('Y')?{width:210,height:22}:{width:30,height:90},autoInsets:true,avoidCornerCollisions:true}};
 const s=buildScene(spec),manual=buildScene({...spec,xAxis:{...spec.xAxis,ticks:count(632,60),tickSpacing:undefined},yAxis:{...spec.yAxis,ticks:count(452,64),tickSpacing:undefined}});
 assert.deepEqual(s.plot,manual.plot);assert.deepEqual(s.navigation,manual.navigation);
 assert.deepEqual(s.marks,manual.marks);assert.deepEqual(s.hitTargets,manual.hitTargets);
 assert.ok(s.xTicks.length<manual.xTicks.length&&s.yTicks.length<manual.yTicks.length);
 assertSubset(s.xTicks,manual.xTicks,60);assertSubset(s.yTicks,manual.yTicks,64);
 assert.equal(s.valueAxes[0].ticks,s.yTicks);
});
test('seeded maximum-cardinality tick oracle covers nice, calendar, geometric and category candidates on both orientations',()=>{
 let state=0x9e3779b9;const next=()=>state=(Math.imul(state,1664525)+1013904223)>>>0;
 const families=[
  {domain:[-.43,8.91],tickMode:'nice'},
  {scale:'log',domain:[1e-150,1e150]},
  {scale:'time',domain:[Date.UTC(2023,0,1),Date.UTC(2024,11,31)],tickMode:'calendar'},
  {scale:'category',categories:Array.from({length:31},(_,i)=>'Category '+i),viewport:[.2,29.3]}
 ];
 for(let i=0;i<160;i++){
  const orientation=next()>>>31?'horizontal':'vertical',width=500+next()%130,height=380+next()%130,spacing=60+next()%40;
  const spec={...base,width,height,orientation,xAxis:{...families[i%4],ticks:'auto',tickSpacing:spacing},
   yAxis:{domain:[0,100],ticks:5,format:()=> 'Y'},
   axisLabelLayout:{measure:label=>({width:label==='Y'?100:30,height:label==='Y'?30:65}),autoInsets:true}};
  const referenceSpan=orientation==='horizontal'?height-48:width-88;
  const manual=buildScene({...spec,xAxis:{...spec.xAxis,ticks:count(referenceSpan,spacing),tickSpacing:undefined}});
  const actual=buildScene(spec);
  assert.deepEqual(actual.navigation,manual.navigation);assert.deepEqual(actual.plot,manual.plot);
  assertSubset(logicalX(actual),logicalX(manual),spacing);
  assert.ok(logicalX(actual).every(Object.isFrozen));
 }
});
test('density works with extreme domains, quantized time, empty category windows and reversed named axes',()=>{
 for(const [xAxis,Scale] of [
  [{domain:[-Number.MAX_VALUE,Number.MAX_VALUE]},LinearScale],
  [{domain:[1,1+Number.EPSILON],scale:'log'},LogScale],
  [{domain:[0,1],scale:'time'},TimeScale]
 ]){
  const scene=buildScene({...base,xAxis:{...xAxis,ticks:'auto',tickSpacing:1}});
  assert.equal(scene.xScale.constructor,Scale);gap(scene.xTicks,1);
  assert.ok(scene.xTicks.every(t=>Number.isFinite(t.position)&&Number.isFinite(t.value)));
  assert.deepEqual(scene.xScale.domain,xAxis.domain);
 }
 const empty=buildScene({...base,xAxis:{scale:'category',categories:['A','B'],viewport:[.1,.2],ticks:'auto'}});
 assert.equal(empty.xTicks.length,0);
 for(const orientation of ['vertical','horizontal']){
  const spec={...base,width:900,height:500,orientation,yAxes:[{id:'r',domain:[1,1000],scale:'log',ticks:'auto',tickSpacing:45}]};
  const s=buildScene(spec);
  assert.equal(s.valueAxes[0].ticks,orientation==='horizontal'?s.xTicks:s.yTicks);
  gap(logicalX(s),64);gap(s.valueAxes[0].ticks,64);gap(s.valueAxes[1].ticks,45);
  assert.equal(s.valueAxes[1].side,orientation==='horizontal'?'top':'right');
  assert.ok(s.valueAxes[1].ticks.every(t=>t.position===s.valueAxes[1].scale.map(t.value)));
 }
});
test('automatic candidate count includes mark padding, and explicit viewport removes that padding',()=>{
 let measureCount=0,formats=0;
 const spec={...base,width:650,height:350,series:[{id:'p',kind:'bar',data:[{x:0,y:1},{x:100,y:2}],style:{barWidth:100}}],yAxis:{domain:[0,100]},
  xAxis:{...base.xAxis,tickSpacing:60,format:v=>{formats++;return 'X'+v;}},
  axisLabelLayout:{measure:label=>{if(label.startsWith('X'))measureCount++;return {width:12,height:10};},autoInsets:true}};
 const s=buildScene(spec);
 const expected=count(562-100,60);
 assert.equal(formats,expected);assert.equal(measureCount,expected);gap(s.xTicks,60);
 const prep=prepareViewportLayout(spec);formats=0;measureCount=0;
 const window=[10,90],candidate=prep.preview(window),next={...spec,xAxis:{...spec.xAxis,viewport:window}};
 assert.equal(formats,count(562,60));assert.equal(measureCount,formats);
 assert.deepEqual(candidate,previewChartLayout(next));
});
test('adaptive label metrics stay aligned with retained ticks, prepared previews agree on all axis kinds',()=>{
 const axes=[
  [{domain:[0,100],tickMode:'nice'},[[0,100],[20,70]]],
  [{scale:'log',domain:[1,10000]},[[1,10000],[2,50]]],
  [{scale:'time',domain:[0,86400000*400],tickMode:'calendar'},[[0,86400000],[1000,90000]]],
  [{scale:'category',categories:Array.from({length:40},(_,i)=>'Long category '+i)},[[-.5,39.5],[.1,.2],[1,8]]]
 ];
 for(const [xAxis,windows] of axes)for(const orientation of ['vertical','horizontal'])for(const autoInsets of [false,true]){
  const spec={...base,width:950,height:700,orientation,xAxis:{...xAxis,ticks:'auto',tickSpacing:65,labelRotation:'auto',labelMaxWidth:'auto'},
   yAxis:{...base.yAxis,labelMaxWidth:'auto',labelRotation:'auto',format:v=>'Primary value '+v},
   yAxes:[{id:'a',domain:[0,1000],ticks:'auto',tickSpacing:75,labelMaxWidth:80,labelRotation:-30,format:v=>'Alternate '+v}],
   axisLabelLayout:{measure:label=>({width:label.length*8,height:16}),minGap:6,autoInsets,autoAxisSpacing:autoInsets,avoidCornerCollisions:autoInsets}};
  const prep=prepareViewportLayout(spec);
  for(const viewport of windows){
   const next={...spec,xAxis:{...spec.xAxis,viewport}},p=prep.preview(viewport),s=buildScene(next);
   assert.deepEqual(p,previewChartLayout(next));assert.deepEqual(p.navigation,s.navigation);
   gap(logicalX(s),65);gap(s.valueAxes[0].ticks,64);gap(s.valueAxes[1].ticks,75);
   for(const t of [...s.xTicks,...s.yTicks,...s.valueAxes[1].ticks]){
    assert.ok(t.displayLabel===undefined||t.displayLabel===''||t.label.startsWith(t.displayLabel.slice(0,-1)));
    assert.ok(t.labelPlacement===undefined||Number.isFinite(t.labelPlacement.x)&&Number.isFinite(t.labelPlacement.y));
   }
  }
 }
});
test('invalid density options reject atomically; numeric ticks retain their legacy meaning',()=>{
 let renders=0;
 const chart=createChartEngine(base,{render(){renders++;},destroy(){}}),old=chart.getScene();
 for(const tickSpacing of [0,-1,NaN,Infinity,null,'30',true])assert.throws(()=>chart.update({...base,xAxis:{...base.xAxis,tickSpacing}}),/tick spacing/);
 for(const ticks of [undefined,5])assert.throws(()=>chart.update({...base,yAxis:{...base.yAxis,ticks,tickSpacing:64}}),/tickSpacing requires/);
 for(const ticks of [1,1001,1.5,'automatic'])assert.throws(()=>chart.update({...base,xAxis:{...base.xAxis,ticks}}),/Tick count/);
 assert.equal(renders,1);assert.deepEqual(chart.getScene(),old);
 const fixed=buildScene({...base,width:90,xAxis:{domain:[0,100],ticks:10}});
 assert.equal(fixed.xTicks.length,10);
 chart.destroy();
});

// Independent exact-pixel witnesses: a 640px chart with 64px floors
// starts with a 512px reference span. At 64px spacing there are nine
// candidate values 0..8. Reservations reduce one span to 256px;
// the final 32px candidate separation retains values 0,2,4,6,8.
// Distinct label metrics catch any misalignment after tick thinning.
const retainedValues=[0,2,4,6,8];
const measuredAxis=(prefix)=>({domain:[0,8],ticks:'auto',tickSpacing:64,labelRotation:-90,format:v=>prefix+v});
function assertMeasuredTicks(ticks,prefix,positions,placement){
 assert.deepEqual(ticks.map(t=>t.value),retainedValues);
 assert.deepEqual(ticks.map(t=>t.position),positions);
 assert.deepEqual(ticks.map(t=>t.label),retainedValues.map(v=>prefix+v));
 assert.ok(ticks.every(t=>t.labelVisible!==false&&t.displayLabel===undefined));
 assert.deepEqual(ticks.map(t=>t.labelPlacement),retainedValues.map((v,i)=>placement(v,positions[i])));
 assert.ok(Object.isFrozen(ticks)&&ticks.every(t=>Object.isFrozen(t)&&Object.isFrozen(t.labelPlacement)));
}
function exactDensitySpec(orientation){
 return {width:640,height:640,orientation,series:[],
  insets:{left:64,right:64,top:64,bottom:64},theme:{tickGap:6}};
}
for(const orientation of ['vertical','horizontal']){
 test('adaptive logical X preserves the original rotated metrics after final density thinning ('+orientation+')',()=>{
  const horizontal=orientation==='horizontal',calls=[];
  const measured=label=>{
   calls.push(label);
   if(label[0]!=='X')return horizontal?{width:16,height:186}:{width:186,height:16};
   const v=Number(label.slice(1));
   // The largest outward extent belongs to a dropped candidate X7.
   // In the vertical orientation it must still reserve bottom space.
   return {width:v===7?74:10+5*v,height:12+2*v};
  };
  const scene=buildScene({...exactDensitySpec(orientation),xAxis:measuredAxis('X'),
   yAxis:{domain:[0,8],ticks:2,format:v=>'P'+v},
   yAxes:[{id:'alt',offset:0,domain:[0,8],ticks:2,format:v=>'A'+v}],
   axisLabelLayout:{measure:measured,minGap:6,autoInsets:true}});
  assert.deepEqual(scene.plot,horizontal?{x:64,y:192,width:512,height:256}:{x:192,y:64,width:256,height:496});
  assert.deepEqual(scene.navigation.x.range,[192,448]);
  assert.deepEqual(calls.filter(s=>s[0]==='X'),Array.from({length:9},(_,i)=>'X'+i));
  assert.equal(calls.length,13);
  assertMeasuredTicks(logicalX(scene),'X',[192,256,320,384,448],(v,p)=>horizontal
   ?{x:52-v,y:p,rotation:-90}:{x:p,y:571+2.5*v,rotation:-90});
 });
 test('adaptive primary and named value axes preserve metric identities in logical order ('+orientation+')',()=>{
  const horizontal=orientation==='horizontal',calls=[];
  const measured=label=>{
   calls.push(label);
   if(label[0]==='X')return horizontal?{width:314,height:16}:{width:16,height:314};
   const v=Number(label.slice(1)),alt=label[0]==='A';
   return alt?{width:18+4*v,height:14+3*v}:{width:10+5*v,height:12+2*v};
  };
  const scene=buildScene({...exactDensitySpec(orientation),
   xAxis:{domain:[0,8],ticks:2,format:v=>'X'+v},yAxis:measuredAxis('P'),
   yAxes:[{id:'alt',offset:0,...measuredAxis('A')}],
   axisLabelLayout:{measure:measured,minGap:6,autoInsets:true}});
  const positions=horizontal?[320,384,448,512,576]:[320,256,192,128,64];
  assert.deepEqual(scene.plot,horizontal?{x:320,y:64,width:256,height:512}:{x:64,y:64,width:512,height:256});
  assert.deepEqual(scene.navigation.yAxes.map(axis=>axis.range),horizontal?[[320,576],[320,576]]:[[320,64],[320,64]]);
  for(const prefix of ['P','A'])assert.deepEqual(calls.filter(s=>s[0]===prefix),Array.from({length:9},(_,i)=>prefix+i));
  assert.equal(calls.length,20);
  assert.equal(scene.valueAxes[0].ticks,horizontal?scene.xTicks:scene.yTicks);
  assertMeasuredTicks(scene.valueAxes[0].ticks,'P',positions,(v,p)=>horizontal
   ?{x:p,y:587+2.5*v,rotation:-90}:{x:52-v,y:p,rotation:-90});
  assertMeasuredTicks(scene.valueAxes[1].ticks,'A',positions,(v,p)=>horizontal
   ?{x:p,y:49-2*v,rotation:-90}:{x:589+1.5*v,y:p,rotation:-90});
 });
}
