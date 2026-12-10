import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,buildScene,createChartEngine,prepareViewportLayout,previewChartLayout} from '../dist/index.js';

const segmenter=new Intl.Segmenter('en',{granularity:'grapheme'});
const count=text=>Array.from(segmenter.segment(text)).length;
const measure=label=>({width:count(label)*10,height:20});
const base={width:900,height:500,series:[],axisLabelLayout:{measure,minGap:6,autoInsets:true,autoAxisSpacing:true,avoidCornerCollisions:true}};
const category=(categories,labelMaxWidth,extra={})=>({...base,xAxis:{scale:'category',categories,ticks:Math.max(2,categories.length),labelMaxWidth},...extra});
const all=s=>[...s.xTicks,...s.yTicks,...s.valueAxes.slice(1).flatMap(a=>a.ticks)];
const text=t=>t.displayLabel??t.label;
const close=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,JSON.stringify({a,b}));
test('measured caps retain full labels, use ellipsis only when needed and suppress only text if marker cannot fit',()=>{
 const categories=['abc','abcd','x','long label'];
 const s=buildScene(category(categories,30));
 assert.deepEqual(s.xTicks.map(t=>t.label),categories);
 assert.deepEqual(s.xTicks.map(t=>t.displayLabel),[undefined,'ab…',undefined,'lo…']);
 assert.ok(s.xTicks.every(t=>Object.isFrozen(t)&&t.labelVisible!==false&&measure(text(t)).width<=30));
 const none=buildScene(category(categories,9)),plain=buildScene(category(categories,undefined));
 assert.deepEqual(none.xTicks.map(t=>[t.value,t.label]),plain.xTicks.map(t=>[t.value,t.label]));
 assert.ok(none.xTicks.every(t=>t.displayLabel===''&&t.labelVisible===false));
 assert.equal(none.plot.y+none.plot.height,none.height-32);
 const marker=buildScene(category(['ABCDE','Y'],10));
 assert.deepEqual(marker.xTicks.map(text),['…','Y']);
 const empty=buildScene({...base,xAxis:{domain:[0,1],ticks:2,format:()=>'',labelMaxWidth:0}});
 assert.ok(empty.xTicks.every(t=>t.label===''&&t.displayLabel===undefined&&t.labelVisible!==false));
});
test('Unicode grapheme boundaries retain accents, flags, emoji ZWJ, skin tones and complex scripts',()=>{
 const clusters=['e\u0301','🇸🇪','👨‍👩‍👧‍👦','👍🏽','क्‍ष','한','\r\n'];
 for(const prefix of clusters){
  const source=prefix+'ABCD';
  const s=buildScene(category([source],20)),tick=s.xTicks[0];
  assert.equal(count(prefix),1,prefix);
  assert.equal(tick.label,source);assert.equal(text(tick),prefix+'…');
  assert.equal(count(text(tick)),2);
 }
 const emoji=buildScene(category(['👩🏽‍💻','🇸🇪'],10));
 assert.ok(emoji.xTicks.every(t=>t.displayLabel===undefined));
});
test('monotone measured widths find the longest fitting proper grapheme prefix; nonmonotone metrics still fit',()=>{
 let state=0x9e3779b9;const next=()=>state=(Math.imul(state,1664525)+1013904223)>>>0;
 const alphabet=['a','W','e\u0301','🇸🇪','👩🏽‍💻','क्‍ष','한','\r\n'];
 const width=s=>Array.from(segmenter.segment(s),({segment})=>segment==='…'?3:1+segment.length*2).reduce((a,b)=>a+b,0);
 const m=label=>({width:width(label),height:16});
 for(let trial=0;trial<250;trial++){
  const source=Array.from({length:1+next()%30},()=>alphabet[next()%alphabet.length]).join('');
  const cap=next()%180;
  const parts=Array.from(segmenter.segment(source),s=>s.segment);
  const expected=width(source)<=cap?source:width('…')>cap?'':Array.from({length:parts.length},(_,i)=>parts.slice(0,i).join('')+'…').filter(s=>width(s)<=cap).at(-1);
  const tick=buildScene(category([source],cap,{axisLabelLayout:{measure:m}})).xTicks[0];
  assert.equal(text(tick),expected);assert.equal(tick.label,source);
  if(tick.labelVisible!==false)assert.ok(width(text(tick))<=cap);
 }
 const nonmonotone=label=>({width:label==='ABCDEFG'?100:label==='…'?5:label==='AB…'?80:label==='ABC…'?4:12,height:14});
 const tick=buildScene(category(['ABCDEFG'],10,{axisLabelLayout:{measure:nonmonotone}})).xTicks[0];
 assert.ok(nonmonotone(text(tick)).width<=10);
});
test('prefix measurement work is logarithmically bounded and callbacks remain synchronous and validated',()=>{
 const source='a'.repeat(65536);let calls=0;
 const s=buildScene(category([source],1234,{axisLabelLayout:{measure(label){if(label.startsWith('a')||label==='…')calls++;return {width:label.length,height:12};}}}));
 assert.equal(text(s.xTicks[0]),'a'.repeat(1233)+'…');assert.ok(calls<=19,JSON.stringify({calls}));
 const options={measure(label){return {width:label==='…'?NaN:label.length*10,height:16};}};
 assert.throws(()=>buildScene(category(['ABCDEFG'],10,{axisLabelLayout:options})),/axis label metrics/);
});
test('truncation composes with rotation, inset and secondary spacing, and prepared viewports reuse measured value labels',()=>{
 for(const orientation of ['vertical','horizontal']){
  let valueCalls=0;
  const m=label=>{if(label.startsWith('Y'))valueCalls++;return measure(label);};
  const spec={...base,orientation,width:950,height:700,
   series:[{id:'p',kind:'line',data:[{x:0,y:0},{x:8,y:8}]}],
   xAxis:{domain:[0,8],ticks:9,format:v=>'Long category label '+v,labelMaxWidth:70,labelRotation:-45},
   yAxis:{domain:[0,8],ticks:5,format:v=>'Y primary value '+v,labelMaxWidth:50,labelRotation:90},
   yAxes:[{id:'extra',domain:[0,8],ticks:5,format:v=>'Y additional axis '+v,labelMaxWidth:40,labelRotation:30}],
   axisLabelLayout:{...base.axisLabelLayout,measure:m}};
  const s=buildScene(spec),p=s.plot,visible=all(s).filter(t=>t.labelVisible!==false);
  assert.ok(visible.length>=3);
  assert.ok(all(s).every(t=>t.labelPlacement&&t.displayLabel!==undefined));
  const boxes=visible.map(t=>{
   const {x,y,rotation}=t.labelPlacement,{width:w,height:h}=measure(text(t));
   const c=Math.abs(Math.cos(rotation*Math.PI/180)),z=Math.abs(Math.sin(rotation*Math.PI/180)),rw=w*c+h*z,rh=w*z+h*c;
   return [x-rw/2,y-rh/2,x+rw/2,y+rh/2];
  });
  for(const a of boxes)assert.ok(a[0]>=-1e-8&&a[1]>=-1e-8&&a[2]<=s.width+1e-8&&a[3]<=s.height+1e-8);
  for(let i=0;i<boxes.length;i++)for(let j=i+1;j<boxes.length;j++){
   const a=boxes[i],b=boxes[j];assert.ok(Math.max(b[0]-a[2],a[0]-b[2],b[1]-a[3],a[1]-b[3])>=6-1e-8);
  }
  const prep=prepareViewportLayout(spec),before=valueCalls;
  const viewport=[1,7],actual=prep.preview(viewport);
  assert.equal(valueCalls,before);
  assert.deepEqual(actual,previewChartLayout({...spec,xAxis:{...spec.xAxis,viewport}}));
  const original=buildScene({...spec,axisLabelLayout:{measure},xAxis:{...spec.xAxis,labelMaxWidth:undefined},yAxis:{...spec.yAxis,labelMaxWidth:undefined},yAxes:spec.yAxes.map(a=>({...a,labelMaxWidth:undefined})),insets:{left:p.x,top:p.y,right:s.width-p.x-p.width,bottom:s.height-p.y-p.height}});
  assert.deepEqual(original.navigation,s.navigation);
  assert.deepEqual(original.marks,s.marks);
 }
});
test('invalid caps, missing layout and failing truncation measurements leave committed chart intact',()=>{
 let renders=0;
 const spec=category(['Long name','Another name'],40),chart=createChartEngine(spec,{render(){renders++;},destroy(){}});
 const old=chart.getScene();
 for(const labelMaxWidth of [-1,NaN,Infinity,null,'30',true])assert.throws(()=>chart.update({...spec,xAxis:{...spec.xAxis,labelMaxWidth}}),/maximum width/);
 assert.throws(()=>chart.update({...spec,axisLabelLayout:undefined}),/truncation requires/);
 assert.throws(()=>buildScene({...spec,axisLabelLayout:undefined,xAxis:{...spec.xAxis,viewport:[.1,.2]}}),/truncation requires/);
 assert.throws(()=>chart.update({...spec,axisLabelLayout:{measure(label){if(label==='…')throw Error('measurement failure');return measure(label);}}}),/measurement failure/);
 assert.deepEqual(chart.getScene(),old);assert.equal(renders,1);chart.destroy();
});
test('fixed inset truncation preserves geometric and hit-test state',()=>{
 const data=new ColumnarData({x:Float64Array.of(0,1),y:Float64Array.of(0,1)});
 const config={...base,series:[{id:'p',kind:'line',data}],xAxis:{domain:[0,1],ticks:2,format:v=>'Full label '+v},axisLabelLayout:{measure},hitTesting:true};
 const plain=buildScene(config),s=buildScene({...config,xAxis:{...config.xAxis,labelMaxWidth:30}});
 assert.deepEqual(s.plot,plain.plot);assert.deepEqual(s.navigation,plain.navigation);assert.deepEqual(s.marks,plain.marks);assert.deepEqual(s.hitTargets,plain.hitTargets);
 assert.deepEqual(s.xTicks.map(t=>t.label),plain.xTicks.map(t=>t.label));
});

test('numeric label budgets admit exact measured boundaries without splitting grapheme clusters',()=>{
 const first='e\u0301',second='👩🏽‍💻',original=first+second+'X';
 // Explicit nonuniform metrics, independent of the production
 // segmentation and prefix search. Only complete graphemes can fit.
 const widths=new Map([[original,22],['…',5],[first+'…',8],[first+second+'…',17]]);
 const cases=[[0,'',false],[4,'',false],[5,'…',true],[7,'…',true],
  [8,first+'…',true],[16,first+'…',true],[17,first+second+'…',true],
  [21,first+second+'…',true],[22,original,true],[23,original,true]];
 let checked=0;
 for(const orientation of ['vertical','horizontal'])for(const [cap,expected,visible] of cases){
  const observed=[],formats=[];
  const measure=label=>{
   if(label===original||label.includes('…')){
    assert.ok(widths.has(label),'measured a split grapheme: '+label);
    observed.push(label);
    return {width:widths.get(label),height:12};
   }
   return {width:2,height:12};
  };
  const scene=buildScene({...base,orientation,
   xAxis:{scale:'category',categories:['category'],format:i=>{formats.push(i);return original;},labelMaxWidth:cap},
   axisLabelLayout:{measure}});
  // Scene tick arrays are physical: logical X is vertical in a
  // horizontal chart. Inspect that axis rather than the primary Y.
  const ticks=orientation==='horizontal'?scene.yTicks:scene.xTicks;
  const [tick]=ticks;
  assert.equal(ticks.length,1);assert.deepEqual(formats,[0]);
  assert.equal(tick.value,0);assert.equal(tick.label,original);
  assert.equal(tick.displayLabel,expected===original?undefined:expected);
  assert.equal(tick.labelVisible!==false,visible);
  assert.equal(observed[0],original);assert.equal(observed.filter(x=>x===original).length,1);
  if(visible){assert.ok(observed.includes(expected));assert.ok(widths.get(expected)<=cap);}
  if(cap>=22)assert.deepEqual(observed,[original]);
  checked++;
 }
 assert.equal(checked,20);
});

test('measurement rejection during shortening preserves the committed frame and exact error identity',()=>{
 const config=category(['Long name','Another name'],40);
 let renders=0,updates=0;
 const chart=createChartEngine(config,{render(){renders++;},destroy(){}});
 chart.on('update',()=>updates++);
 const committed=chart.getFrame(),scene=chart.getScene(),failure=Error('ellipsis measurement rejected');
 let attempts=0;
 try{
  assert.throws(()=>chart.update({...config,axisLabelLayout:{measure(label){
   if(label==='…'){attempts++;throw failure;}
   return measure(label);
  }}}),error=>error===failure);
  assert.equal(attempts,1);
  assert.equal(chart.getFrame(),committed);assert.deepEqual(chart.getScene(),scene);
  assert.deepEqual([renders,updates],[1,0]);
  chart.update({...config,xAxis:{...config.xAxis,labelMaxWidth:10}});
  assert.notEqual(chart.getFrame(),committed);
  const current=chart.getScene();
  assert.deepEqual(current.xTicks.map(t=>t.label),['Long name','Another name']);
  assert.deepEqual(current.xTicks.map(t=>t.displayLabel),['…','…']);
  assert.deepEqual([renders,updates],[2,1]);
  assert.deepEqual(scene.xTicks.map(t=>t.displayLabel),['Lon…','Ano…']);
 }finally{chart.destroy();}
});
