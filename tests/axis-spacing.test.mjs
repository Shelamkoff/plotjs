import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,buildScene,createChartEngine} from '../dist/index.js';

const sizes={X:{width:160,height:36},Y:{width:100,height:40},A:{width:120,height:50},B:{width:80,height:28},C:{width:90,height:34}};
const measure=label=>sizes[label[0]];
const axis=(id,offset)=>({id,domain:[0,8],ticks:3,format:v=>id+v,...(offset===undefined?{}:{offset})});
const base={width:1000,height:620,hitTesting:true,
 xAxis:{domain:[0,8],ticks:3,format:v=>'X'+v},yAxis:{domain:[0,8],ticks:3,format:v=>'Y'+v},
 yAxes:[axis('A'),axis('B'),axis('C')],
 series:[{id:'p',kind:'line',data:[{x:0,y:0},{x:8,y:8}]},{id:'a',kind:'scatter',yAxis:'A',data:[{x:4,y:4}]}]};
const auto={measure,minGap:8,autoInsets:true,autoAxisSpacing:true};
function offsets(scene){
 const edge=scene.orientation==='horizontal'?scene.plot.y:scene.plot.x+scene.plot.width;
 return scene.valueAxes.slice(1).map(a=>scene.orientation==='horizontal'?edge-a.position:a.position-edge);
}
function insets(s){const p=s.plot;return {left:p.x,right:s.width-p.x-p.width,top:p.y,bottom:s.height-p.y-p.height};}
function boxes(scene,measure){
 const p=scene.plot,g=scene.theme.tickGap;
 function axis(ticks,side,pos){
  return ticks.filter(t=>t.labelVisible!==false).map(t=>{
   const {width:w,height:h}=measure(t.label);
   if(side==='bottom')return {side,label:t.label,left:t.position-w/2,right:t.position+w/2,top:pos+g,bottom:pos+g+h};
   if(side==='top')return {side,label:t.label,left:t.position-w/2,right:t.position+w/2,top:pos-g-h,bottom:pos-g};
   if(side==='left')return {side,label:t.label,left:pos-g-w,right:pos-g,top:t.position-h/2,bottom:t.position+h/2};
   return {side,label:t.label,left:pos+g,right:pos+g+w,top:t.position-h/2,bottom:t.position+h/2};
  });
 }
 return [...axis(scene.xTicks,'bottom',p.y+p.height),...axis(scene.yTicks,'left',p.x),...scene.valueAxes.slice(1).flatMap(a=>axis(a.ticks,a.side,a.position))];
}
function assertNoConflicts(scene,measure,gap){
 const all=boxes(scene,measure);
 for(const box of all)assert.ok(box.left>=-1e-8&&box.top>=-1e-8&&box.right<=scene.width+1e-8&&box.bottom<=scene.height+1e-8,JSON.stringify(box));
 for(let i=0;i<all.length;i++)for(let j=i+1;j<all.length;j++){
  const a=all[i],b=all[j];
  assert.ok(Math.max(b.left-a.right,a.left-b.right,b.top-a.bottom,a.top-b.bottom)>=gap-1e-8,JSON.stringify({a,b,gap}));
 }
}
test('automatic spacing packs measured secondary bands in input order and respects explicit minimum offsets',()=>{
 for(const orientation of ['vertical','horizontal']){
  const config={...base,orientation,theme:{axisWidth:2},axisLabelLayout:auto};
  const scene=buildScene(config);
  const expected=orientation==='vertical'?[0,135,230]:[0,65,108];
  assert.deepEqual(offsets(scene),expected);
  const manual=buildScene({...config,insets:insets(scene),yAxes:config.yAxes.map((a,i)=>({...a,offset:expected[i]})),axisLabelLayout:{...auto,autoAxisSpacing:false}});
  assert.deepEqual(scene,manual);
  const constrained=buildScene({...config,yAxes:[axis('A',20),axis('B',250),axis('C',20)]});
  assert.deepEqual(offsets(constrained),orientation==='vertical'?[20,250,345]:[20,250,293]);
  assert.deepEqual(constrained.valueAxes.map(a=>a.id),['primary','A','B','C']);
  assert.throws(()=>buildScene({...config,yAxes:[axis('A',20),axis('B',20)],axisLabelLayout:{...auto,autoAxisSpacing:false}}),/duplicate value axis offset/);
 }
});
test('automatic spacing permits close explicit floors and zero metrics but keeps distinct axis centers',()=>{
 const scene=buildScene({...base,theme:{axisWidth:0,tickGap:0},yAxes:[axis('A',0),axis('B',0),axis('C',0)],axisLabelLayout:{...auto,minGap:0,measure:()=>({width:0,height:0})}});
 assert.deepEqual(offsets(scene),[0,1,2]);
 assert.throws(()=>buildScene({...base,yAxes:[axis('A',-1)],axisLabelLayout:auto}),RangeError);
 assert.throws(()=>buildScene({...base,yAxes:[axis('A',Infinity)],axisLabelLayout:auto}),RangeError);
});
test('corner avoidance preserves logical X and filters perpendicular candidates before independent thinning',()=>{
 for(const orientation of ['vertical','horizontal']){
  const config={...base,orientation,axisLabelLayout:auto};
  const plain=buildScene(config),scene=buildScene({...config,axisLabelLayout:{...auto,avoidCornerCollisions:true}});
  const x=orientation==='horizontal'?'yTicks':'xTicks';
  assert.deepEqual(scene[x],plain[x]);
  assert.deepEqual(scene.marks,plain.marks);assert.deepEqual(scene.hitTargets,plain.hitTargets);assert.deepEqual(scene.navigation,plain.navigation);
  assert.deepEqual(scene.plot,plain.plot);
  assert.ok(boxes(scene,measure).length<boxes(plain,measure).length);
  assert.equal(scene.valueAxes[0].ticks,orientation==='horizontal'?scene.xTicks:scene.yTicks);
  for(const a of scene.valueAxes)assert.equal(a.ticks.length,3);
  assertNoConflicts(scene,measure,8);
 }
});
test('auto spacing and corner policies are independently optional and strictly validated',()=>{
 const options={measure,autoInsets:true,avoidCornerCollisions:true,minGap:8};
 const config={...base,yAxes:[axis('A',0)]};
 const scene=buildScene({...config,axisLabelLayout:options});
 assertNoConflicts(scene,measure,8);
 const original=buildScene({...config,axisLabelLayout:{measure,autoInsets:true,minGap:8}});
 assert.deepEqual(original,buildScene({...config,axisLabelLayout:{...options,avoidCornerCollisions:false,autoAxisSpacing:false}}));
 for(const invalid of [{autoInsets:false,autoAxisSpacing:true},{avoidCornerCollisions:true},{autoInsets:true,autoAxisSpacing:null},{autoInsets:true,avoidCornerCollisions:'true'}])assert.throws(()=>buildScene({...base,axisLabelLayout:{measure,...invalid}}),TypeError);
});
test('seeded mixed-axis layouts contain retained labels with no measured cross-axis conflicts',()=>{
 let state=0x5ca1ab1e;
 const next=()=>state=(Math.imul(state,1664525)+1013904223)>>>0;
 for(let i=0;i<180;i++){
  const measures={};
  for(const prefix of ['X','Y','A','B','C'])for(let j=0;j<=8;j++)measures[prefix+j]={width:next()%140,height:next()%60};
  const measure=label=>measures[label];
  const orientation=(next()>>>31)?'horizontal':'vertical',gap=next()%10;
  const config={...base,width:1100,height:760,orientation,theme:{axisWidth:next()%5,tickGap:next()%15},
   xAxis:{...base.xAxis,ticks:9},yAxis:{...base.yAxis,ticks:9},yAxes:['A','B','C'].map(id=>({...axis(id,next()%30),ticks:9})),
   axisLabelLayout:{measure,minGap:gap,autoInsets:true,autoAxisSpacing:true,avoidCornerCollisions:true}};
  const scene=buildScene(config);
  assertNoConflicts(scene,measure,gap);
  assert.deepEqual(buildScene(config),scene);
 }
});
test('measuring new bands is one pass, rejects exhausted plots atomically, and invalidates only changed projection ranges',()=>{
 let calls=0,factor=1,renders=[];
 const data=new ColumnarData({x:Float64Array.of(0,4,8),y:Float64Array.of(0,4,8)});
 const config={...base,series:[{id:'p',kind:'line',data}],axisLabelLayout:{...auto,avoidCornerCollisions:true,measure(label){
  calls++;const m=measure(label);return {width:m.width*factor,height:m.height};
 }}};
 const chart=createChartEngine(config,{render(scene){renders.push(scene);},destroy(){}});
 assert.equal(calls,15);const first=renders[0];
 factor=1.5;chart.update(config);assert.equal(calls,30);const second=renders[1];
 assert.notDeepEqual(first.plot,second.plot);assert.notEqual(first.marks[0],second.marks[0]);
 assert.equal(chart.hitTest(second.xScale.map(4),second.yScale.map(4),0).source.pointIndex,1);
 chart.update(config);assert.equal(calls,45);assert.equal(second.marks[0],renders[2].marks[0]);
 const before=chart.getScene();factor=100;
 assert.throws(()=>chart.update(config),RangeError);assert.equal(renders.length,3);assert.deepEqual(chart.getScene(),before);
 chart.destroy();
});

test('automatic secondary bands produce exact independent plot and axis coordinates in either orientation',()=>{
 // No series means no mark padding. Measured sizes are constant
 // per axis; each reserved band and physical range can be computed
 // from the supplied dimensions without using any PlotJS scale.
 const cases=[
  {orientation:'vertical',plot:{x:106,y:25,width:568,height:553},positions:[106,674,809,904],
   sides:['left','right','right','right'],x:[106,390,674],y:[578,301.5,25],logicalX:[106,674],logicalY:[578,25]},
  {orientation:'horizontal',plot:{x:166,y:148,width:774,height:426},positions:[574,148,83,40],
   sides:['bottom','top','top','top'],x:[166,553,940],y:[148,361,574],logicalX:[148,574],logicalY:[166,940]}
 ];
 for(const wanted of cases){
  const scene=buildScene({...base,orientation:wanted.orientation,series:[],theme:{axisWidth:2},axisLabelLayout:auto});
  assert.deepEqual(scene.plot,wanted.plot);
  assert.deepEqual(scene.valueAxes.map(a=>a.id),['primary','A','B','C']);
  assert.deepEqual(scene.valueAxes.map(a=>a.position),wanted.positions);
  assert.deepEqual(scene.valueAxes.map(a=>a.side),wanted.sides);
  assert.deepEqual(scene.xTicks.map(t=>t.position),wanted.x);
  assert.deepEqual(scene.yTicks.map(t=>t.position),wanted.y);
  assert.deepEqual(scene.navigation.x.domain,[0,8]);assert.deepEqual(scene.navigation.x.range,wanted.logicalX);
  for(const axis of scene.navigation.yAxes){
   assert.deepEqual(axis.domain,[0,8]);assert.deepEqual(axis.range,wanted.logicalY);
  }
  assert.deepEqual(scene.marks,[]);assert.deepEqual(scene.hitTargets,[]);
 }
});
