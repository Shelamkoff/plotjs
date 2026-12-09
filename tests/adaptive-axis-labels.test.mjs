import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildScene,createChartEngine,prepareViewportLayout,previewChartLayout,ColumnarData} from '../dist/index.js';

const angles=[0,-30,-45,-60,-90];
const segmenter=new Intl.Segmenter('en',{granularity:'grapheme'});
const count=s=>Array.from(segmenter.segment(s)).length;
const measure=label=>({width:count(label)*10,height:label===''?0:20});
const layout={measure,minGap:6,autoInsets:true};
const categories=Array.from({length:8},(_,i)=>'Category '+String(i).padStart(3,'0'));
const base={width:1600,height:500,series:[],xAxis:{scale:'category',categories,ticks:8,labelRotation:'auto'},yAxis:{format:()=>''},axisLabelLayout:layout};
const logicalX=s=>s.orientation==='horizontal'?s.yTicks:s.xTicks;
const visible=ticks=>ticks.filter(t=>t.labelVisible!==false);
const text=t=>t.displayLabel??t.label;
const angle=t=>t.labelPlacement?.rotation??0;
const close=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,JSON.stringify({a,b}));
const envelope=t=>{
 const {width:w,height:h}=measure(text(t)),r=angle(t)*Math.PI/180,c=Math.abs(Math.cos(r)),s=Math.abs(Math.sin(r));
 return {width:w*c+h*s,height:w*s+h*c};
};
function score(ticks){const kept=visible(ticks);return [kept.length,kept.filter(t=>t.displayLabel===undefined).length];}
test('automatic rotation responds to available space and prefers the smallest angle with equal score',()=>{
 const wide=buildScene(base),narrow=buildScene({...base,width:500});
 assert.equal(visible(wide.xTicks).length,8);assert.ok(wide.xTicks.every(t=>angle(t)===0));
 assert.equal(visible(narrow.xTicks).length,8);assert.ok(narrow.xTicks.every(t=>angle(t)===-90));
 assert.deepEqual(wide.xTicks.map(t=>t.label),narrow.xTicks.map(t=>t.label));
 const small=buildScene({...base,width:500,xAxis:{...base.xAxis,labelRotation:'auto',labelMaxWidth:20}});
 assert.ok(small.xTicks.every(t=>angle(t)===0&&t.displayLabel!==undefined));
 assert.equal(visible(small.xTicks).length,8);
});
test('automatic angle matches independent explicit-angle scoring when only that axis reserves space',()=>{
 let state=0x9325bd12;
 const next=()=>state=(Math.imul(state,1664525)+1013904223)>>>0;
 for(let trial=0;trial<100;trial++){
  const n=2+next()%10,source=Array.from({length:n},(_,i)=>'X'+i+'a'.repeat(next()%24));
  const spec={...base,width:300+next()%900,height:350+next()%300,xAxis:{scale:'category',categories:source,ticks:n,labelRotation:'auto'}};
  const candidates=angles.flatMap(a=>{try{const scene=buildScene({...spec,xAxis:{...spec.xAxis,labelRotation:a}});return [{a,scene,score:score(scene.xTicks)}];}catch(error){if(error instanceof RangeError)return [];throw error;}});
  candidates.sort((a,b)=>b.score[0]-a.score[0]||b.score[1]-a.score[1]||Math.abs(a.a)-Math.abs(b.a));
  if(!candidates.length){assert.throws(()=>buildScene(spec),RangeError);continue;}
  const actual=buildScene(spec),expected=candidates[0].scene;
  assert.deepEqual(actual,expected);
 }
});
test('automatic width uses individual reference slots and fixed side margins, not average density',()=>{
 const options={measure,minGap:6};
 const spec={...base,width:400,height:300,xAxis:{scale:'category',categories:['ABCDEFGHIJK','0123456789','Short','Another long name'],ticks:4,labelMaxWidth:'auto'},
  yAxis:{domain:[0,1],ticks:2,format:()=> 'Long value label',labelMaxWidth:'auto'},axisLabelLayout:options};
 const s=buildScene(spec);
 assert.deepEqual(s.xTicks.map(text),['ABCDEF…','012345…','Short','Anothe…']);
 assert.deepEqual(s.yTicks.map(text),['Long…','Long…']);
 assert.ok(s.xTicks.every(t=>t.labelVisible!==false)&&s.yTicks.every(t=>t.labelVisible!==false));
 assert.deepEqual(s.plot,buildScene({...spec,xAxis:{...spec.xAxis,labelMaxWidth:undefined},yAxis:{...spec.yAxis,labelMaxWidth:undefined}}).plot);
 const log=buildScene({...spec,width:800,xAxis:{scale:'log',domain:[1,100000],ticks:9,format:v=>'Long log '+v,labelMaxWidth:'auto'}});
 const ticks=log.xTicks;
 for(let i=0;i<ticks.length;i++){
  const t=ticks[i],gap=Math.min(i===0?Infinity:t.position-ticks[i-1].position,i===ticks.length-1?Infinity:ticks[i+1].position-t.position);
  if(t.labelVisible!==false)assert.ok(measure(text(t)).width<=Math.max(0,gap-6)+1e-8);
 }
 const noRoom=buildScene({...spec,insets:{bottom:10},xAxis:{...spec.xAxis,labelMaxWidth:'auto'}});
 assert.ok(noRoom.xTicks.every(t=>t.labelVisible===false&&t.displayLabel===''));
 assert.deepEqual(noRoom.xTicks.map(t=>t.label),spec.xAxis.categories);
});
test('joint automatic policies prefer full text over equal density of shortened labels',()=>{
 const narrow={...base,width:500,xAxis:{...base.xAxis,labelMaxWidth:'auto'}};
 const s=buildScene(narrow);
 assert.ok(s.xTicks.every(t=>t.labelVisible!==false&&t.displayLabel===undefined&&angle(t)===-90));
 const veryLong={...narrow,height:340,xAxis:{...narrow.xAxis,categories:categories.map(v=>v+' long category name with 👩🏽‍💻')}};
 const fitted=buildScene(veryLong);
 assert.equal(visible(fitted.xTicks).length,8);
 assert.ok(fitted.xTicks.some(t=>t.displayLabel!==undefined));
 for(const tick of visible(fitted.xTicks)){
  const {width,height}=envelope(tick),p=tick.labelPlacement;
  const x=p?.x??tick.position,y=p?.y??(fitted.plot.y+fitted.plot.height+fitted.theme.tickGap+height/2);
  assert.ok(x-width/2>=-1e-8&&x+width/2<=fitted.width+1e-8&&y-height/2>=-1e-8&&y+height/2<=fitted.height+1e-8);
 }
});
test('automatic policies work on both orientations, all scale families and independent value axes with prepared parity',()=>{
 const domains=[
  [{domain:[0,100],tickMode:'nice',ticks:7,format:v=>'Linear '+v},[[0,100],[10,80],[21,22]]],
  [{scale:'log',domain:[1,10000],ticks:7,format:v=>'Log '+v},[[1,10000],[2,50],[100,1000]]],
  [{scale:'time',domain:[0,86400000*400],ticks:7,tickMode:'calendar'},[[0,86400000],[1000,90000],[0,86400000*365]]],
  [{scale:'category',categories,ticks:8},[[-.5,7.5],[.1,.2],[1,3]]]
 ];
 for(const [xAxis,windows] of domains)for(const orientation of ['vertical','horizontal'])for(const autoInsets of [false,true]){
  const spec={...base,width:1100,height:760,orientation,xAxis:{...xAxis,labelRotation:'auto',labelMaxWidth:'auto'},
   yAxis:{domain:[0,100],ticks:7,format:v=>'Primary value '+v,labelMaxWidth:'auto',labelRotation:'auto'},
   yAxes:[{id:'alt',domain:[1,100],scale:'log',ticks:5,format:v=>'Long alternate '+v,labelMaxWidth:'auto',labelRotation:'auto'}],
   axisLabelLayout:{measure,minGap:6,autoInsets,autoAxisSpacing:autoInsets,avoidCornerCollisions:autoInsets}};
  const prep=prepareViewportLayout(spec);
  for(const viewport of windows){
   const next={...spec,xAxis:{...spec.xAxis,viewport}},p=prep.preview(viewport),s=buildScene(next);
   assert.deepEqual(p,previewChartLayout(next));assert.deepEqual(p.navigation,s.navigation);
   assert.ok(logicalX(s).every(t=>angles.includes(angle(t))));
   assert.ok(s.valueAxes.every(a=>a.ticks.every(t=>angles.includes(angle(t)))));
   for(const ticks of [s.xTicks,s.yTicks,...s.valueAxes.slice(1).map(a=>a.ticks)])assert.ok(ticks.every(Object.isFrozen));
  }
 }
});
test('reference-slot widths preserve ticks and fit rotated labels in both orientations without mutating geometry',()=>{
 for(const orientation of ['vertical','horizontal'])for(const rotation of [0,-30,-90,'auto']){
  const data=new ColumnarData({x:Float64Array.of(1,10000),y:Float64Array.of(1,100)});
  const spec={...base,width:900,height:700,orientation,hitTesting:true,series:[{id:'p',kind:'line',data}],
   xAxis:{scale:'log',domain:[1,10000],ticks:9,format:v=>'Very long value '+v,labelRotation:rotation,labelMaxWidth:'auto'},
   yAxis:{domain:[0,100],format:v=>'Value '+v,labelRotation:'auto',labelMaxWidth:'auto'},
   axisLabelLayout:{measure,minGap:6},insets:{left:220,right:120,top:100,bottom:180}};
  const s=buildScene(spec),plain=buildScene({...spec,xAxis:{...spec.xAxis,labelRotation:0,labelMaxWidth:undefined},yAxis:{...spec.yAxis,labelRotation:0,labelMaxWidth:undefined}});
  assert.deepEqual(s.navigation,plain.navigation);assert.deepEqual(s.marks,plain.marks);assert.deepEqual(s.hitTargets,plain.hitTargets);
  const ticks=logicalX(s),physicalHorizontal=orientation==='vertical';
  // Nine geometric ticks are uniformly spaced in log projection. Even at
  // the smaller 420px span, each slot is 52.5 - 6px wide; the rotated
  // 10x20 ellipsis fits every slot and the fixed outward margins.
  assert.equal(ticks.length,9);
  const original=t=>[t.value,t.position,t.label];
  assert.deepEqual(ticks.map(original),logicalX(plain).map(original));
  assert.equal(visible(ticks).length,9);
  const sorted=[...ticks].sort((a,b)=>a.position-b.position);
  for(let i=0;i<sorted.length;i++){
   const t=sorted[i];assert.ok(text(t).length>0);
   const box=envelope(t),span=physicalHorizontal?s.plot.width:s.plot.height,edge=physicalHorizontal?s.width:s.height;
   const distance=Math.min(span,i? t.position-sorted[i-1].position:Infinity,i+1<sorted.length?sorted[i+1].position-t.position:Infinity);
   assert.ok((physicalHorizontal?box.width:box.height)<=Math.min(Math.max(0,distance-6),2*Math.min(t.position,edge-t.position))+1e-8);
   assert.ok((physicalHorizontal?box.height:box.width)<=(physicalHorizontal?180:220)-s.theme.tickGap+1e-8);
  }
 }
});
test('automatic selection measures full labels once and failed adaptive updates preserve the committed frame',()=>{
 const calls=new Map();let renders=0;
 const spec={...base,width:500,axisLabelLayout:{...layout,measure(label){calls.set(label,(calls.get(label)??0)+1);return measure(label);}}};
 const chart=createChartEngine(spec,{render(){renders++;},destroy(){}});
 for(const label of categories)assert.equal(calls.get(label),1);
 const old=chart.getScene();
 for(const xAxis of [{...spec.xAxis,labelRotation:'automatic'},{...spec.xAxis,labelMaxWidth:'automatic'}])assert.throws(()=>chart.update({...spec,xAxis}),RangeError);
 assert.throws(()=>chart.update({...spec,axisLabelLayout:undefined}),/Automatic axis labels require/);
 assert.throws(()=>chart.update({...spec,axisLabelLayout:{...layout,measure:()=>({width:NaN,height:1})}}),/axis label metrics/);
 assert.throws(()=>buildScene({...spec,series:[],axisLabelLayout:undefined,xAxis:{scale:'category',categories:['A','B'],viewport:[.1,.2],labelMaxWidth:'auto'}}),/Automatic axis labels require/);
 assert.deepEqual(chart.getScene(),old);assert.equal(renders,1);chart.destroy();
});
