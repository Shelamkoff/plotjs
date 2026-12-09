import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildScene,createChartEngine} from '../dist/index.js';

const config={width:400,height:400,insets:{top:40,bottom:40,left:40,right:80},hitTesting:true,
 xAxis:{domain:[0,8],ticks:5},yAxis:{domain:[0,8],ticks:5},
 yAxes:[{id:'alt',scale:'log',domain:[1,256],ticks:5,format:v=>'L '+Math.round(v)}],
 series:[{id:'p',kind:'scatter',data:[{x:2,y:4}],style:{radius:2}},
  {id:'s',kind:'scatter',yAxis:'alt',data:[{x:6,y:16}],style:{radius:2}}]};
const fixtures={
 vertical:{positions:[360,280,200,120,40],axes:[['primary','left',40],['alt','right',320]],centers:[[110,200],[250,200]]},
 horizontal:{positions:[40,110,180,250,320],axes:[['primary','bottom',360],['alt','top',40]],centers:[[180,120],[180,280]]}
};
function target(i,center){return {source:{kind:'cartesian',seriesId:config.series[i].id,pointIndex:0,point:config.series[i].data[0]},geometry:{kind:'circle',x:center[0],y:center[1],radius:2}};}
function verify(scene,orientation){
 const expected=fixtures[orientation];
 assert.deepEqual(scene.plot,{x:40,y:40,width:280,height:320});
 assert.deepEqual(scene.valueAxes.map(a=>[a.id,a.side,a.position]),expected.axes);
 const [primary,alt]=scene.valueAxes;
 assert.deepEqual(primary.ticks.map(t=>[t.value,t.label,t.position]),[0,2,4,6,8].map((v,i)=>[v,String(v),expected.positions[i]]));
 assert.deepEqual(alt.ticks.map(t=>t.label),['L 1','L 4','L 16','L 64','L 256']);
 const values=[1,4,16,64,256];
 assert.equal(alt.ticks.length,values.length);
 // The powers-of-two lattice supplies the mathematical expectation.
 // Logarithmic reconstruction is approximate in binary64, not decimal-exact.
 // Use the existing wide-log relative accuracy budget, not equality to LogScale.ticks().
 for(const [i,t] of alt.ticks.entries()){
  assert.ok(Math.abs((t.value-values[i])/values[i])<=3e-13,'incorrect named logarithmic tick '+i);
  assert.ok(Math.abs(t.position-expected.positions[i])<=320*3e-13,'incorrect named logarithmic position '+i);
 }
 assert.deepEqual(scene.navigation.yAxes.map(a=>[a.id,a.kind,a.fullDomain,a.domain,a.range]),[
  ['primary','linear',[0,8],[0,8],[expected.positions[0],expected.positions[4]]],
  ['alt','log',[1,256],[1,256],[expected.positions[0],expected.positions[4]]]]);
 assert.deepEqual(scene.marks.map(m=>[m.type,m.radius,[...m.coordinates]]),expected.centers.map(c=>['dots',2,c]));
 assert.deepEqual(scene.hitTargets,expected.centers.map((c,i)=>target(i,c)));
}
test('named logarithmic axes preserve every formatted tick and independent projected data in both orientations',()=>{
 for(const orientation of ['vertical','horizontal']){
  const spec={...config,orientation};verify(buildScene(spec),orientation);
  const chart=createChartEngine(spec,{render(){},destroy(){}});
  try{verify(chart.getScene(),orientation);for(const [i,c] of fixtures[orientation].centers.entries())assert.deepEqual(chart.hitTest(...c,0),{...target(i,c),distance:0});}
  finally{chart.destroy();}
 }
});
test('invalid named axis updates preserve the entire committed frame and recover after correcting the candidate',()=>{
 let renders=0,updates=0,disposed=0;
 const chart=createChartEngine(config,{render(){renders++;},destroy(){disposed++;}});
 chart.on('update',()=>updates++);
 const axis=config.yAxes[0],scene=chart.getScene(),frame=chart.getFrame(),hits=fixtures.vertical.centers.map(c=>chart.hitTest(...c,0));
 try{
  for(const [patch,name,message] of [
   [{yAxes:[axis,{id:'alt'}]},'TypeError',/Duplicate value axis ID: alt/],
   [{yAxes:[{...axis,offset:0},{id:'other',offset:0}]},'RangeError',/Invalid or duplicate value axis offset/],
   [{yAxes:[{...axis,scale:'category'}]},'TypeError',/Unknown numeric scale/],
   [{yAxes:[{...axis,domain:[1,4]}]},'RangeError',/Value outside fixed domain/],
   [{yAxes:[{id:'other'}]},'TypeError',/Unknown value axis: alt/],
   [{yAxes:[{...axis,format:()=>1}]},'TypeError',/Axis formatter must return a string/],
   [{yAxes:[{...axis,offset:81}]},'RangeError',/Value axis outside chart bounds/]
  ]){
   assert.throws(()=>chart.update({...config,orientation:'horizontal',width:480,...patch}),{name,message});
   assert.equal(chart.getFrame(),frame);assert.deepEqual(chart.getScene(),scene);
   assert.equal(chart.getHitTargetCount(),2);
   assert.deepEqual(fixtures.vertical.centers.map(c=>chart.hitTest(...c,0)),hits);
   assert.deepEqual([chart.getHitTargetAt(0),chart.getHitTargetAt(1)],scene.hitTargets);
   assert.deepEqual([renders,updates,disposed],[1,0,0]);
  }
  chart.update({...config,orientation:'horizontal'});verify(chart.getScene(),'horizontal');
  assert.notEqual(chart.getFrame(),frame);assert.deepEqual([renders,updates,disposed],[2,1,0]);
  for(const [i,c] of fixtures.horizontal.centers.entries())assert.deepEqual(chart.hitTest(...c,0),{...target(i,c),distance:0});
  assert.equal(chart.hitTest(250,200,0),undefined);verify(scene,'vertical');
 }finally{chart.destroy();}
 assert.equal(disposed,1);
});
