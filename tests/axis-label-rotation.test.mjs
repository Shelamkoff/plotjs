import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,buildScene,createChartEngine,prepareViewportLayout,previewChartLayout} from '../dist/index.js';
import {measureAxisLabels,placeRotatedLabels,resolveAxisLabelLayout} from '../dist/axis-label-layout.js';

const size={X:{width:160,height:20},Y:{width:100,height:30},A:{width:90,height:28},B:{width:80,height:22}};
const measure=label=>size[label[0]];
const base={width:1000,height:700,hitTesting:true,
 xAxis:{domain:[0,8],ticks:9,format:v=>'X'+v},yAxis:{domain:[0,8],ticks:9,format:v=>'Y'+v},
 yAxes:[{id:'A',domain:[0,8],ticks:9,format:v=>'A'+v},{id:'B',domain:[0,8],ticks:9,format:v=>'B'+v}],
 series:[{id:'a',kind:'line',data:[{x:0,y:0},{x:8,y:8}]},{id:'b',kind:'scatter',yAxis:'A',data:[{x:4,y:4}]}]};
const labels={measure,minGap:8,autoInsets:true,autoAxisSpacing:true,avoidCornerCollisions:true};
const rotated=(spec,angles)=>({...spec,xAxis:{...spec.xAxis,labelRotation:angles[0]},yAxis:{...spec.yAxis,labelRotation:angles[1]},
 yAxes:spec.yAxes.map((a,i)=>({...a,labelRotation:angles[i+2]}))});
const allTicks=s=>[...s.xTicks,...s.yTicks,...s.valueAxes.slice(1).flatMap(a=>a.ticks)];
const close=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,JSON.stringify({a,b}));
function boxes(s,measure){
 const p=s.plot,g=s.theme.tickGap;
 function axis(ticks,side,pos){
  return ticks.filter(t=>t.labelVisible!==false).map(t=>{
   const {width:w,height:h}=measure(t.label),placement=t.labelPlacement;
   if(placement){
    const theta=placement.rotation*Math.PI/180,c=Math.cos(theta),z=Math.sin(theta);
    const points=[[-w/2,-h/2],[w/2,-h/2],[-w/2,h/2],[w/2,h/2]].map(([x,y])=>[placement.x+x*c-y*z,placement.y+x*z+y*c]);
    const box={left:Math.min(...points.map(p=>p[0])),right:Math.max(...points.map(p=>p[0])),top:Math.min(...points.map(p=>p[1])),bottom:Math.max(...points.map(p=>p[1]))};
    if(side==='bottom'){close(placement.x,t.position);close(box.top,pos+g);}
    if(side==='top'){close(placement.x,t.position);close(box.bottom,pos-g);}
    if(side==='left'){close(placement.y,t.position);close(box.right,pos-g);}
    if(side==='right'){close(placement.y,t.position);close(box.left,pos+g);}
    return box;
   }
   if(side==='bottom')return {left:t.position-w/2,right:t.position+w/2,top:pos+g,bottom:pos+g+h};
   if(side==='top')return {left:t.position-w/2,right:t.position+w/2,top:pos-g-h,bottom:pos-g};
   if(side==='left')return {left:pos-g-w,right:pos-g,top:t.position-h/2,bottom:t.position+h/2};
   return {left:pos+g,right:pos+g+w,top:t.position-h/2,bottom:t.position+h/2};
  });
 }
 return [...axis(s.xTicks,'bottom',p.y+p.height),...axis(s.yTicks,'left',p.x),...s.valueAxes.slice(1).flatMap(a=>axis(a.ticks,a.side,a.position))];
}
function assertSeparated(s,measure,gap){
 const b=boxes(s,measure);
 for(const a of b)assert.ok(a.left>=-1e-7&&a.top>=-1e-7&&a.right<=s.width+1e-7&&a.bottom<=s.height+1e-7,JSON.stringify(a));
 for(let i=0;i<b.length;i++)for(let j=i+1;j<b.length;j++){
  const a=b[i],c=b[j];assert.ok(Math.max(c.left-a.right,a.left-c.right,c.top-a.bottom,a.top-c.bottom)>=gap-1e-7,JSON.stringify({a,c,gap}));
 }
}
test('rotation is opt-in and explicit zero preserves the legacy scene',()=>{
 const plain=buildScene(base);
 assert.deepEqual(buildScene(rotated(base,[0,-0,0,0])),plain);
 const measured=buildScene({...base,axisLabelLayout:labels});
 assert.deepEqual(buildScene(rotated({...base,axisLabelLayout:labels},[0,0,0,0])),measured);
 for(const angle of [1,-45,90]){
  assert.throws(()=>buildScene(rotated(base,[angle,0,0,0])),/rotation requires/);
  assert.throws(()=>buildScene(rotated(base,[0,0,angle,0])),/rotation requires/);
 }
 for(const angle of [NaN,Infinity,-Infinity,-91,91,null,'45',true]){
  assert.throws(()=>buildScene(rotated({...base,axisLabelLayout:labels},[angle,0,0,0])),/rotation/);
 }
 assert.throws(()=>buildScene({...base,series:[],xAxis:{scale:'category',categories:['a','b'],viewport:[.1,.2],labelRotation:45}}),/rotation requires/);
});
test('cardinal rotation has exact swapped dimensions and shares measured inset geometry',()=>{
 const spec={...base,series:[],yAxes:[],xAxis:{...base.xAxis,labelRotation:90},axisLabelLayout:{measure,minGap:8,autoInsets:true}};
 const scene=buildScene(spec),plain=buildScene({...spec,xAxis:{...spec.xAxis,labelRotation:0},axisLabelLayout:{...spec.axisLabelLayout,measure:label=>label.startsWith('X')?{width:20,height:160}:measure(label)}});
 assert.deepEqual(scene.plot,plain.plot);assert.deepEqual(scene.navigation,plain.navigation);
 assert.equal(scene.plot.height,700-16-166);
 for(const t of scene.xTicks){
  assert.deepEqual(t.labelPlacement,{x:t.position,y:scene.plot.y+scene.plot.height+6+80,rotation:90});
  assert.ok(Object.isFrozen(t.labelPlacement));
 }
 assert.deepEqual(scene.xTicks.map(t=>t.labelVisible),plain.xTicks.map(t=>t.labelVisible));
});
test('signed rotations preserve tick values and fit all sides with corner and secondary spacing enabled',()=>{
 for(const orientation of ['vertical','horizontal'])for(const angles of [[45,-30,90,-60],[-90,90,-45,20],[0,-25,0,90]]){
  const spec=rotated({...base,orientation,axisLabelLayout:labels},angles);
  const scene=buildScene(spec);assertSeparated(scene,measure,8);
  const manual=buildScene({...spec,axisLabelLayout:{measure,minGap:8},insets:{left:scene.plot.x,right:scene.width-scene.plot.x-scene.plot.width,top:scene.plot.y,bottom:scene.height-scene.plot.y-scene.plot.height},
   yAxes:spec.yAxes.map((a,i)=>({...a,offset:orientation==='horizontal'?scene.plot.y-scene.valueAxes[i+1].position:scene.valueAxes[i+1].position-scene.plot.x-scene.plot.width}))});
  assert.deepEqual(scene.navigation,manual.navigation);assert.deepEqual(scene.marks,manual.marks);
  for(const [ticks,angle] of [[orientation==='horizontal'?scene.yTicks:scene.xTicks,angles[0]],...scene.valueAxes.map((a,i)=>[a.ticks,angles[i+1]])]){
   assert.equal(ticks.length,9);assert.deepEqual(ticks.map(t=>t.value),[0,1,2,3,4,5,6,7,8]);
   assert.ok(ticks.every(t=>angle===0?t.labelPlacement===undefined:t.labelPlacement.rotation===angle));
  }
 }
});
test('seeded rotated rectangle oracle checks containment and all visible label gaps',()=>{
 let state=0x9e3779b9;const next=()=>state=(Math.imul(state,1664525)+1013904223)>>>0;
 for(let i=0;i<180;i++){
  const metrics=Object.fromEntries(['X','Y','A','B'].map(k=>[k,{width:next()%140,height:next()%40}]));
  const measure=label=>metrics[label[0]],minGap=next()%10,orientation=next()>>>31?'horizontal':'vertical';
  const angles=Array.from({length:4},()=>next()%181-90);
  const spec=rotated({...base,width:1200,height:900,orientation,axisLabelLayout:{...labels,measure,minGap}},angles);
  assertSeparated(buildScene(spec),measure,minGap);
 }
});
test('rotation measurements occur once, prepared layout agrees with fresh layout and invalid updates are atomic',()=>{
 let calls=0,renders=0;
 const spec=rotated({...base,axisLabelLayout:{...labels,measure(label){calls++;return measure(label);}}},[45,-30,90,20]);
 const chart=createChartEngine(spec,{render(){renders++;},destroy(){}});
 assert.equal(calls,36);
 const old=chart.getScene();calls=0;
 const prepared=prepareViewportLayout(spec);assert.equal(calls,36);
 for(const viewport of [[1,7],[2,4],[0,8]]){
  calls=0;const actual=prepared.preview(viewport);assert.equal(calls,9);
  assert.deepEqual(actual,previewChartLayout({...spec,xAxis:{...spec.xAxis,viewport}}));
 }
 assert.throws(()=>chart.update({...spec,axisLabelLayout:undefined}),/rotation requires/);
 assert.throws(()=>chart.update({...spec,axisLabelLayout:{...labels,measure:()=>({width:Number.MAX_VALUE,height:Number.MAX_VALUE})}}),/rotated axis label metrics/);
 assert.throws(()=>chart.update({...spec,width:100}),RangeError);
 assert.equal(renders,1);assert.deepEqual(chart.getScene(),old);chart.destroy();
});
test('fixed inset rotation changes only label metadata and not geometry',()=>{
 const spec={...base,yAxes:[],series:[{id:'a',kind:'line',data:new ColumnarData({x:Float64Array.of(0,8),y:Float64Array.of(0,8)})}],axisLabelLayout:{measure,minGap:8}};
 const plain=buildScene(spec),scene=buildScene({...spec,xAxis:{...spec.xAxis,labelRotation:30},yAxis:{...spec.yAxis,labelRotation:-45}});
 assert.deepEqual(scene.plot,plain.plot);assert.deepEqual(scene.navigation,plain.navigation);assert.deepEqual(scene.marks,plain.marks);assert.deepEqual(scene.hitTargets,plain.hitTargets);
 assert.ok(allTicks(scene).every(t=>t.labelPlacement));
});

test('rotated label envelopes and centers match independently worked rectangle geometry on all four sides',()=>{
 const ticks=Object.freeze([Object.freeze({value:0,position:10,label:'A'}),Object.freeze({value:1,position:30,label:'B',labelVisible:false})]);
 const measured=[],options=resolveAxisLabelLayout({measure(label,font){measured.push([label,font]);return {width:20,height:8};}});
 for(const angle of [90,-90,30,-30]){
  const metrics=measureAxisLabels(ticks,'test font',options,angle);
  const cardinal=Math.abs(angle)===90;
  const width=cardinal?8:10*Math.sqrt(3)+4,height=cardinal?20:10+4*Math.sqrt(3);
  assert.equal(metrics.length,2);
  for(const metric of metrics){close(metric.width,width);close(metric.height,height);}
  for(const [side,x,y] of [
   ['bottom',10,106+height/2],['top',10,94-height/2],
   ['left',94-width/2,10],['right',106+width/2,10]
  ]){
   const placed=placeRotatedLabels(ticks,metrics,angle,side,100,6);
   for(const [index,tick] of placed.entries()){
    const horizontal=side==='bottom'||side==='top';
    const expectedX=x+(horizontal?20*index:0),expectedY=y+(horizontal?0:20*index);
    const {labelPlacement,...original}=tick;
    assert.deepEqual(original,ticks[index]);close(labelPlacement.x,expectedX);close(labelPlacement.y,expectedY);
    assert.equal(labelPlacement.rotation,angle);
    if(cardinal)assert.deepEqual(labelPlacement,{x:expectedX,y:expectedY,rotation:angle});
    assert.ok(Object.isFrozen(tick)&&Object.isFrozen(labelPlacement));
   }
   assert.ok(Object.isFrozen(placed));
  }
 }
 assert.deepEqual(measured,Array.from({length:4},()=>[['A','test font'],['B','test font']]).flat());
 assert.equal(placeRotatedLabels(ticks,[],0,'bottom',100,6),ticks);
 assert.equal('labelPlacement' in ticks[0],false);
});
