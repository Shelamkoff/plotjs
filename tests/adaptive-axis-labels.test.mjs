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


// Each array explicitly lists complete graphemes. The reference does
// not invoke Intl.Segmenter, a PlotJS scale, or a trial buildScene.
const unicodeParts=[['A','e\u0301','🇸🇪','x','👩🏽‍💻','Z'],['B','👍🏽','x','한','Y'],
 ['C','क्‍ष','x','e\u0301','🇫🇮','Y'],['D','x','👨‍👩‍👧‍👦','Y'],['E','한','x','🇳🇴','👍🏽','Z']];
function labelFixture(trial){
 const marker={text:'…',width:7,height:11+3*(trial%4)},metrics=new Map([['…',marker],['',{text:'',width:0,height:0}]]),forms=[];
 for(let i=0;i<unicodeParts.length;i++){
  const pieces=unicodeParts[i],list=[],height=marker.height;let text='',width=0;
  for(let j=0;j<pieces.length;j++){
   text+=pieces[j];width+=7+((trial*13+i*11+j*17)%23);
   if(j===pieces.length-1){const full={text,width,height};list.unshift(full);metrics.set(text,full);}
   else{const form={text:text+'…',width:width+marker.width,height};list.push(form);metrics.set(form.text,form);}
  }
  forms.push([list[0],...list.slice(1).reverse(),marker]);
 }
 return {forms,metrics};
}
// Transform all four rectangle corners rather than using the production
// envelope helper. Cardinal angles have exact coefficients.
function boxFor(m,angle,horizontal){
 const radians=angle*Math.PI/180,c=angle===-90?0:Math.cos(radians),s=angle===-90?-1:Math.sin(radians);
 const corners=[[-1,-1],[-1,1],[1,-1],[1,1]].map(([i,j])=>[i*m.width/2*c-j*m.height/2*s,i*m.width/2*s+j*m.height/2*c]);
 const w=Math.max(...corners.map(p=>p[0]))-Math.min(...corners.map(p=>p[0]));
 const h=Math.max(...corners.map(p=>p[1]))-Math.min(...corners.map(p=>p[1]));
 return {along:horizontal?w:h,outward:horizontal?h:w};
}
function chooseIntervals(items,gap){
 const ordered=items.filter(item=>!item.hidden).sort((a,b)=>a.end-b.end||a.start-b.start||a.index-b.index);
 let best=[];
 for(let mask=0;mask<2**ordered.length;mask++){
  const seq=ordered.flatMap((item,i)=>mask&(1<<i)?[i]:[]);
  if(seq.some((rank,i)=>i>0&&ordered[rank].start-ordered[seq[i-1]].end<gap))continue;
  let before=false;
  for(let i=0;i<Math.min(seq.length,best.length);i++)if(seq[i]!==best[i]){before=seq[i]<best[i];break;}
  if(seq.length>best.length||seq.length===best.length&&before)best=seq;
 }
 return new Set(best.map(rank=>ordered[rank].index));
}
function rotationReference(forms,orientation,step,margin,gap,autoWidth){
 const horizontal=orientation==='vertical',positions=forms.map((_,i)=>64+i*step),trials=[];
 for(const rotation of [0,-30,-45,-60,-90]){
  const items=forms.map((list,index)=>{
   const fits=form=>{const b=boxFor(form,rotation,horizontal);return b.along<=step-gap&&b.outward<=margin-6;};
   // The supplied metrics are monotone. Enumerate every complete
   // proper prefix instead of reproducing the UTF-16 binary search.
   const form=autoWidth?list.find(fits):list[0];
   const box=form?boxFor(form,rotation,horizontal):{along:0,outward:0};
   return {index,form:form?.text??'',full:form===list[0],hidden:form===undefined,...box,
    start:positions[index]-box.along/2,end:positions[index]+box.along/2};
  });
  const selected=chooseIntervals(items,gap);
  trials.push({rotation,items,selected,visible:selected.size,full:items.filter(i=>selected.has(i.index)&&i.full).length});
 }
 trials.sort((a,b)=>b.visible-a.visible||b.full-a.full||Math.abs(a.rotation)-Math.abs(b.rotation));
 return {best:trials[0],trials};
}
test('adaptive angle and Unicode display forms match independent exhaustive geometry and prefix enumeration',()=>{
 let cases=0,hidden=0,short=0,tie=0,fullPreference=0;
 const winners=new Set();
 for(const orientation of ['vertical','horizontal'])for(const autoWidth of [false,true])for(const step of [24,48,80])for(const margin of [20,48,100])for(let trial=0;trial<4;trial++){
  const gap=[3,7,11,5][trial],{forms,metrics}=labelFixture(trial);
  const {best,trials}=rotationReference(forms,orientation,step,margin,gap,autoWidth);
  const horizontal=orientation==='vertical',width=horizontal?128+4*step:400,height=horizontal?400:128+4*step;
  const labels=forms.map(list=>list[0].text),formatted=[],calls=new Map();
  const options={minGap:gap,measure(label,font){
   assert.equal(this,options);assert.equal(font,'14px monospace');
   const metric=metrics.get(label);assert.ok(metric,'measured an invalid grapheme prefix: '+label);
   calls.set(label,(calls.get(label)??0)+1);
   return {width:metric.width,height:metric.height};
  }};
  const spec={width,height,orientation,series:[],theme:{font:'14px monospace',tickGap:6},
   insets:horizontal?{left:64,right:64,top:64,bottom:margin}:{left:margin,right:64,top:64,bottom:64},
   xAxis:{domain:[0,4],ticks:5,labelRotation:'auto',...(autoWidth?{labelMaxWidth:'auto'}:{}),
    format(v){formatted.push(v);return labels[v];}},
   yAxis:{domain:[0,1],ticks:2,format:()=>''},axisLabelLayout:options};
  const scene=buildScene(spec),ticks=logicalX(scene);
  assert.deepEqual(scene.plot,horizontal?{x:64,y:64,width:4*step,height:height-64-margin}:
   {x:margin,y:64,width:width-margin-64,height:4*step});
  assert.deepEqual(formatted,[0,1,2,3,4]);
  assert.deepEqual(ticks.map(t=>[t.value,t.position,t.label]),labels.map((label,i)=>[i,64+i*step,label]));
  assert.equal(visible(ticks).length,best.visible);
  for(const [i,tick] of ticks.entries()){
   const item=best.items[i],p=64+i*step;
   assert.equal(tick.displayLabel,item.full?undefined:item.form,JSON.stringify({orientation,autoWidth,step,margin,trial,i}));
   assert.equal(tick.labelVisible!==false,best.selected.has(i));
   assert.equal(angle(tick),best.rotation);
   assert.equal(calls.get(labels[i]),1,'full label must be measured once');
   if(best.rotation===0)assert.equal(tick.labelPlacement,undefined);
   else{
    close(tick.labelPlacement.x,horizontal?p:margin-6-item.outward/2);
    close(tick.labelPlacement.y,horizontal?height-margin+6+item.outward/2:p);
    assert.ok(Object.isFrozen(tick.labelPlacement));
   }
  }
  cases++;winners.add(best.rotation);
  hidden+=best.items.filter(i=>!best.selected.has(i.index)).length;
  short+=best.items.filter(i=>!i.full&&best.selected.has(i.index)).length;
  if(best.full!==forms.length&&trials.slice(1).some(t=>t.visible===best.visible&&t.full===best.full))tie++;
  if(trials.slice(1).some(t=>t.visible===best.visible&&t.full<best.full&&Math.abs(t.rotation)<Math.abs(best.rotation)))fullPreference++;
 }
 assert.equal(cases,144);
 assert.deepEqual([...winners].sort((a,b)=>a-b),[-90,-60,-45,-30,0]);
 assert.ok(hidden>0&&short>0&&tie>0&&fullPreference>0,'must exercise all scoring and fitting policies');
});

test('automatic width propagates exact measurer failures at full, marker and prefix probes and recovers',()=>{
 const full=['A very long label','B very long label'],errors=[new RangeError('full metric failure'),new Error('ellipsis failure'),{reason:'prefix failure'}];
 const spec={width:192,height:300,series:[],insets:{left:64,right:64,top:32,bottom:64},
  xAxis:{domain:[0,1],ticks:2,labelRotation:'auto',labelMaxWidth:'auto',format:v=>full[v]},
  yAxis:{domain:[0,1],ticks:2,format:()=>''},axisLabelLayout:{measure,minGap:6}};
 let renders=0,updates=0;const chart=createChartEngine(spec,{render(){renders++;},destroy(){}});
 const original=chart.getFrame(),scene=chart.getScene();chart.on('update',()=>updates++);
 try{
  for(const [i,failure] of errors.entries()){
   let reached=0;
   const opts={minGap:6,measure(label){
    const fail=i===0?label===full[0]:i===1?label==='…':label!=='…'&&label.endsWith('…');
    if(fail){reached++;throw failure;}
    return measure(label);
   }};
   assert.throws(()=>chart.update({...spec,axisLabelLayout:opts}),error=>error===failure);
   assert.equal(reached,1);
   assert.equal(chart.getFrame(),original);assert.deepEqual(chart.getScene(),scene);
   assert.equal(renders,1);assert.equal(updates,0);
  }
  chart.update({...spec,width:320});assert.equal(renders,2);assert.equal(updates,1);
  assert.equal(chart.getFrame().width,320);assert.notEqual(chart.getFrame(),original);
  assert.deepEqual(logicalX(chart.getScene()).map(t=>t.label),full);
 }finally{chart.destroy();}
});
