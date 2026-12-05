import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,buildScene,createChartEngine} from '../dist/index.js';

const base={width:400,height:240,series:[{id:'a',kind:'line',data:[{x:0,y:0},{x:8,y:8}]}],
 xAxis:{domain:[0,8],ticks:9,format:v=>'X'+v},yAxis:{domain:[0,8],ticks:9,format:v=>'Y'+v}};
const visible=ticks=>ticks.filter(t=>t.labelVisible!==false);
const measure=()=>({width:64,height:24});
const plain=ticks=>ticks.map(({labelVisible,...t})=>t);
function check(ticks,dimension,measure,minGap){
 const boxes=visible(ticks).map(t=>[t.position-measure(t.label)[dimension]/2,t.position+measure(t.label)[dimension]/2]).sort((a,b)=>a[0]-b[0]);
 for(let i=1;i<boxes.length;i++)assert.ok(boxes[i][0]-boxes[i-1][1]>=minGap,JSON.stringify(boxes));
}
test('opt-in label layout preserves every tick, mark, axis and hit geometry; density follows available size',()=>{
 const original=buildScene({...base,hitTesting:true}),options={measure,minGap:6};
 const scene=buildScene({...base,hitTesting:true,axisLabelLayout:options});
 assert.deepEqual(plain(scene.xTicks),original.xTicks);assert.deepEqual(plain(scene.yTicks),original.yTicks);
 assert.deepEqual(scene.marks,original.marks);assert.deepEqual(scene.hitTargets,original.hitTargets);
 assert.deepEqual(scene.navigation,original.navigation);assert.deepEqual(scene.plot,original.plot);
 assert.equal(visible(scene.xTicks).length,5);assert.equal(visible(scene.yTicks).length,5);
 assert.equal(scene.valueAxes[0].ticks,scene.yTicks);
 check(scene.xTicks,'width',measure,6);check(scene.yTicks,'height',measure,6);
 assert.ok(scene.xTicks.every(Object.isFrozen)&&Object.isFrozen(scene.xTicks));
 assert.ok(original.xTicks.every(t=>!('labelVisible' in t)));
 const wide=buildScene({...base,width:1000,height:600,axisLabelLayout:options});
 assert.equal(visible(wide.xTicks).length,9);assert.equal(visible(wide.yTicks).length,9);
});
test('label layout respects physical orientation, secondary axes and independent font measurement',()=>{
 const seen=[],options={minGap:4,measure(label,font){assert.equal(this,options);seen.push([label,font]);return {width:64,height:24};}};
 const theme={font:'18px monospace'},yAxes=[{id:'other',domain:[0,8],ticks:9,format:v=>'A'+v}];
 for(const orientation of ['vertical','horizontal']){
  seen.length=0;
  const scene=buildScene({...base,width:640,height:400,orientation,yAxes,theme,axisLabelLayout:options});
  assert.equal(seen.length,27);assert.ok(seen.every(([,font])=>font===theme.font));
  const axis=scene.valueAxes[1];
  check(scene.xTicks,'width',measure,4);check(scene.yTicks,'height',measure,4);
  check(axis.ticks,orientation==='horizontal'?'width':'height',measure,4);
  assert.equal(scene.valueAxes[0].ticks,orientation==='horizontal'?scene.xTicks:scene.yTicks);
  assert.equal(axis.ticks.length,9);
 }
});
test('earliest-finish interval selection yields maximum label cardinality against exhaustive small-axis oracle',()=>{
 let state=17;
 const rand=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32);
 for(let trial=0;trial<150;trial++){
  const n=2+Math.floor(rand()*7),widths=Array.from({length:n},()=>Math.floor(rand()*180));
  const gap=Math.floor(rand()*15),measure=label=>({width:widths[Number(label)]??0,height:0});
  const scene=buildScene({...base,width:300,xAxis:{domain:[0,n-1],ticks:n},series:[],axisLabelLayout:{measure,minGap:gap}});
  const ticks=scene.xTicks,boxes=ticks.map((t,i)=>[t.position-widths[i]/2,t.position+widths[i]/2]);
  let best=0;
  for(let mask=0;mask<2**n;mask++){
   const selected=boxes.filter((_,i)=>mask&(1<<i)).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
   if(selected.every((b,i)=>!i||(b[0]>=selected[i-1][1]&&b[0]-selected[i-1][1]>=gap)))best=Math.max(best,selected.length);
  }
  assert.equal(visible(ticks).length,best);check(ticks,'width',measure,gap);
  assert.deepEqual(buildScene({...base,width:300,xAxis:{domain:[0,n-1],ticks:n},series:[],axisLabelLayout:{measure,minGap:gap}}).xTicks,ticks);
 }
});
test('measurement failures and reentrant callbacks preserve committed model and renderer state',()=>{
 let renders=0;
 const chart=createChartEngine(base,{render(){renders++;},destroy(){}});
 const old=chart.getScene();
 for(const axisLabelLayout of [null,{}, {measure:null},{measure,minGap:-1},{measure,minGap:Infinity},{measure,minGap:null},
  {measure:()=>null},{measure:()=>({width:-1,height:12})},{measure:()=>({width:10,height:NaN})},{measure:()=>({width:'10',height:12})}]){
  assert.throws(()=>chart.update({...base,axisLabelLayout}),/axis label|Axis label/);
  assert.equal(renders,1);assert.deepEqual(chart.getScene(),old);
 }
 const nested={measure(){chart.update(base);return {width:1,height:1};}};
 assert.throws(()=>chart.update({...base,axisLabelLayout:nested}),/busy/);
 assert.equal(renders,1);
 let reads=0,calls=0;
 const options={get measure(){assert.equal(++reads,1);return function(){assert.equal(this,options);calls++;return measure();};}};
 chart.update({...base,axisLabelLayout:options});assert.equal(calls,18);assert.equal(renders,2);
 chart.update(base);assert.deepEqual(chart.getScene(),old);chart.destroy();
});
test('empty tick arrays and zero-sized text are safe; measurement is not retained in scenes',()=>{
 const empty=buildScene({...base,series:[],xAxis:{scale:'category',categories:['A','B'],viewport:[.1,.2]},axisLabelLayout:{measure,minGap:0}});
 assert.equal(empty.xTicks.length,0);
 const zero=buildScene({...base,axisLabelLayout:{measure:()=>({width:0,height:0}),minGap:0}});
 assert.equal(visible(zero.xTicks).length,9);assert.equal(visible(zero.yTicks).length,9);
 assert.equal('axisLabelLayout' in zero,false);
});
