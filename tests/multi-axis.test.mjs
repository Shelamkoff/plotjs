import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildScene, createChartEngine, createHitIndex, ColumnarData } from '../dist/index.js';
const points=(...ys)=>ys.map((y,x)=>({x,y}));
const line=(id,data,yAxis)=>({id,kind:'line',data,...(yAxis===undefined?{}:{yAxis})});
const spec=(extra={})=>({width:800,height:400,series:[],...extra});
const axis=(scene,id)=>scene.valueAxes.find(a=>a.id===id);
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,`${a} != ${b}`);

test('multiple axes project independent data while sharing X and primary physical axes',()=>{
  const s=buildScene(spec({yAxes:[{id:'large'}],series:[line('a',points(0,10)),line('b',points(1000,2000),'large')]}));
  assert.deepEqual(s.valueAxes.map(a=>[a.id,a.side]),[['primary','left'],['large','right']]);
  assert.equal(axis(s,'primary').scale,s.yScale);assert.equal(axis(s,'primary').ticks,s.yTicks);
  assert.deepEqual(s.yScale.domain,[0,10]);assert.deepEqual(axis(s,'large').scale.domain,[1000,2000]);
  assert.deepEqual(s.marks[0].coordinates,s.marks[1].coordinates);
  assert.equal(axis(s,'large').position,s.plot.x+s.plot.width);assert.equal(s.width-axis(s,'large').position,64);
});
test('named domains, log axes and formatter are independent, primary alias accepted',()=>{
  const s=buildScene(spec({yAxis:{domain:[0,100]},yAxes:[{id:'log',scale:'log',domain:[1,1000],format:n=>`L${n}`}],series:[line('a',points(10,20),'primary'),line('b',points(1,100),'log')]}));
  assert.deepEqual(s.yScale.domain,[0,100]);assert.deepEqual(axis(s,'log').scale.domain,[1,1000]);
  assert.ok(axis(s,'log').ticks.every(t=>t.label.startsWith('L')));
  near(s.marks[1].coordinates[3],axis(s,'log').scale.map(100));
  assert.throws(()=>buildScene(spec({yAxes:[{id:'log',scale:'log'}],series:[line('b',points(0,100),'log')]})),RangeError);
  assert.throws(()=>buildScene(spec({yAxes:[{id:'a',domain:[0,1]}],series:[line('b',points(2),'a')]})),RangeError);
});
test('additional axis placement, defaults, orientation and explicit inset',()=>{
  for(const orientation of ['vertical','horizontal']){
    const s=buildScene(spec({orientation,yAxes:[{id:'a'},{id:'b',offset:80}],series:[line('a',points(0,10)),line('b',points(100,200),'b')]}));
    const horizontal=orientation==='horizontal';
    assert.equal(axis(s,'primary').side,horizontal?'bottom':'left');
    assert.equal(axis(s,'primary').scale,horizontal?s.xScale:s.yScale);
    assert.equal(axis(s,'b').side,horizontal?'top':'right');
    assert.equal(axis(s,'a').position,horizontal?s.plot.y:s.plot.x+s.plot.width);
    assert.equal(axis(s,'b').position,axis(s,'a').position+(horizontal?-80:80));
    assert.deepEqual(s.marks[0].coordinates,s.marks[1].coordinates);
    assert.equal(horizontal?s.plot.y:s.width-s.plot.x-s.plot.width,80+(horizontal?40:64));
  }
  const s=buildScene(spec({insets:{right:150},yAxes:[{id:'a',offset:10},{id:'b'}]}));
  assert.equal(s.width-s.plot.x-s.plot.width,150);assert.equal(axis(s,'b').position-axis(s,'a').position,54);
  assert.deepEqual(axis(s,'a').scale.domain,[0,1]);
});
test('invalid additional axis IDs, offsets, types and bounds are rejected',()=>{
  const shape={name:'TypeError',message:'Expected additional value axes array'},
   offset={name:'RangeError',message:'Invalid or duplicate value axis offset'};
  for(const [yAxes,error] of [
   [null,shape],[{},shape],[[null],TypeError],
   [[{id:''}],{name:'TypeError',message:'Expected a nonempty string'}],
   [[{id:'primary'}],{name:'TypeError',message:'Duplicate value axis ID: primary'}],
   [[{id:'a'},{id:'a'}],{name:'TypeError',message:'Duplicate value axis ID: a'}],
   [[{id:'a',offset:-1}],offset],[[{id:'a',offset:NaN}],offset],[[{id:'a'},{id:'b',offset:0}],offset],
   [[{id:'a',scale:'category'}],{name:'TypeError',message:'Unknown numeric scale'}]
  ])assert.throws(()=>buildScene(spec({yAxes})),error);
  assert.throws(()=>buildScene(spec({series:[line('a',[],'absent')]})),{name:'TypeError',message:'Unknown value axis: absent'});
  assert.throws(()=>buildScene(spec({insets:{right:20},yAxes:[{id:'a',offset:21}]})),RangeError);
  assert.throws(()=>buildScene(spec({orientation:'horizontal',insets:{top:10},yAxes:[{id:'a',offset:11}]})),RangeError);
});
test('stack totals, baseline and width constraints are scoped to value axis',()=>{
  const bar=(id,y,axis,barWidth)=>({id,kind:'bar',stack:'same',data:points(y),style:{barWidth},...(axis?{yAxis:axis}:{})});
  const s=buildScene(spec({barLayout:'stacked',yAxes:[{id:'a'}],series:[bar('p',3,undefined,12),bar('q',4,undefined,12),bar('r',100,'a',20),bar('s',-50,'a',20)]}));
  assert.deepEqual(s.yScale.domain,[0,7]);assert.deepEqual(axis(s,'a').scale.domain,[-50,100]);
  const rects=s.marks.map(m=>m.coordinates);
  assert.equal(rects[0][0],rects[1][0]);assert.equal(rects[2][0],rects[3][0]);assert.ok(rects[2][0]>rects[0][0]+rects[0][2]);
  near(rects[1][1],s.yScale.map(7));near(rects[2][1],axis(s,'a').scale.map(100));near(rects[3][1],axis(s,'a').scale.map(0));
  assert.throws(()=>buildScene(spec({barLayout:'stacked',yAxes:[{id:'a',scale:'log'}],series:[bar('p',3,'a',12)]})),/linear/);
});
test('grouped bars have shared slots and independent baseline domains',()=>{
  const s=buildScene(spec({barLayout:'grouped',yAxes:[{id:'a',scale:'log'}],series:[{id:'p',kind:'bar',data:points(3)},{id:'q',kind:'bar',yAxis:'a',baseline:1,data:points(100)}]}));
  assert.deepEqual(s.yScale.domain,[0,3]);assert.deepEqual(axis(s,'a').scale.domain,[1,100]);assert.ok(s.marks[1].coordinates[0]>s.marks[0].coordinates[0]+s.marks[0].coordinates[2]);
});
test('per-axis measurements and snapshots do not retain mutable configuration',()=>{
  const axes=[{id:'a',domain:[1,100]}],series=[{id:'b',kind:'bubble',yAxis:'a',style:{radius:20},data:[{x:0,y:1,size:1},{x:1,y:100,size:1}]}];
  const chart=createChartEngine(spec({yAxes:axes,series}),{render(){},destroy(){}});const s=chart.getScene();
  assert.equal(s.yScale.range[0],s.plot.y+s.plot.height);assert.equal(axis(s,'a').scale.range[0],s.plot.y+s.plot.height-20);
  assert.ok(Object.isFrozen(s.valueAxes)&&Object.isFrozen(axis(s,'a'))&&Object.isFrozen(axis(s,'a').ticks));
  axes[0].id='changed';axes[0].domain[0]=10;assert.deepEqual(axis(chart.getScene(),'a').scale.domain,[1,100]);
  assert.throws(()=>chart.update(spec({yAxes:[{id:'primary'}]})),{name:'TypeError',message:'Duplicate value axis ID: primary'});assert.equal(axis(chart.getScene(),'a').id,'a');
});

test('independent named viewports preserve projection, paint order and historical hit records when visibility changes',()=>{
 // Logical plot is 192 square pixels, with fixed viewports and no
 // padding. Each selected datum is an endpoint or exact midpoint of
 // its own linear, logarithmic or integral-time visible domain.
 const fixtures=[
  {id:'p',yAxis:'primary',values:[-4,0,4],color:'red'},
  {id:'l',yAxis:'log',values:[4,16,64],color:'blue'},
  {id:'t',yAxis:'time',values:[24,16,8],color:'green'}
 ];
 for(const orientation of ['vertical','horizontal']){
  const horizontal=orientation==='horizontal';
  const series=fixtures.map(({id,yAxis,values,color})=>({
   id,yAxis,kind:'line',style:{stroke:color,fill:color},
   data:new ColumnarData({x:Float64Array.of(0,8,16),y:Float64Array.from(values)})
  }));
  const config={width:320,height:320,insets:{left:64,right:64,top:64,bottom:64},orientation,hitTesting:true,series,
   xAxis:{domain:[0,16],viewport:[0,16]},yAxis:{domain:[-8,8],viewport:[-4,4]},
   yAxes:[{id:'log',scale:'log',domain:[1,256],viewport:[4,64],offset:0},
    {id:'time',scale:'time',domain:[0,32],viewport:[8,24],offset:32}]};
  const category=[64,160,256],ascending=horizontal?[64,160,256]:[256,160,64];
  const wanted=fixtures.flatMap(({id,values},s)=>values.map((y,i)=>{
   const p=s===2?ascending[2-i]:ascending[i],x=category[i];
   return {source:{kind:'cartesian',seriesId:id,pointIndex:i,point:{x:8*i,y}},
    geometry:{kind:'point',x:horizontal?p:x,y:horizontal?x:p}};
  }));
  const chart=createChartEngine(config,{render(){},destroy(){}});
  try{
   const first=chart.getScene(),oldIndex=createHitIndex(first);
   assert.deepEqual(first.plot,{x:64,y:64,width:192,height:192});
   assert.deepEqual(first.valueAxes.map(axis=>[axis.id,axis.side,axis.position]),horizontal?
    [['primary','bottom',256],['log','top',64],['time','top',32]]:
    [['primary','left',64],['log','right',256],['time','right',288]]);
   assert.deepEqual(first.navigation.yAxes.map(axis=>[axis.id,axis.fullDomain,axis.domain,axis.range]),[
    ['primary',[-8,8],[-4,4],[ascending[0],ascending[2]]],
    ['log',[1,256],[4,64],[ascending[0],ascending[2]]],
    ['time',[0,32],[8,24],[ascending[0],ascending[2]]]
   ]);
   assert.deepEqual(first.hitTargets,wanted);
   const pick=(target,index=chart)=>index.hitTest(target.geometry.x,target.geometry.y,0);
   assert.deepEqual(pick(wanted[0]),{...wanted[3],distance:0});
   assert.deepEqual(pick(wanted[4]),{...wanted[7],distance:0});
   chart.update({...config,hiddenIds:['t']});
   assert.deepEqual(chart.getScene().hitTargets,wanted.slice(0,6));
   assert.deepEqual(pick(wanted[4]),{...wanted[4],distance:0});
   chart.update({...config,hiddenIds:['l','t']});
   assert.deepEqual(chart.getScene().hitTargets,wanted.slice(0,3));
   assert.deepEqual(pick(wanted[4]),{...wanted[1],distance:0});
   assert.deepEqual(pick(wanted[4],oldIndex),{...wanted[7],distance:0});
   assert.deepEqual(first.hitTargets,wanted);
  }finally{chart.destroy();}
 }
});
