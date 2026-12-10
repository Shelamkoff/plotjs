import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildScene,buildRadialScene,createChartEngine,setItemVisibility} from '../dist/index.js';
const base={width:400,height:300,hitTesting:true,series:[{id:'a',kind:'bar',data:[{x:0,y:2},{x:1,y:-3}]},{id:'b',kind:'bar',data:[{x:0,y:10},{x:1,y:-20}]}]};
const radial={width:400,height:300,kind:'donut',hitTesting:true,data:[{id:'a',value:1},{id:'b',value:3},{id:'c',value:2}]};
const noop={render(){},destroy(){}};
test('visibility excludes marks, hits and auto extents while preserving legend identity and colors',()=>{
 const full=buildScene(base),hidden=buildScene({...base,hiddenIds:['b']});
 assert.deepEqual(hidden.yScale.domain,[-3,2]);assert.equal(hidden.marks.length,1);
 assert.deepEqual(hidden.hitTargets.map(t=>t.source.seriesId),['a','a']);
 assert.deepEqual(hidden.legend.map(({id,color,visible})=>({id,color,visible})),full.legend.map(({id,color})=>({id,color,visible:id==='a'})));
 assert.ok(hidden.legend.every(Object.isFrozen));
 assert.equal(buildScene({...base,hiddenIds:['a','b']}).marks.length,0);
});
test('stacked positive and negative sums recompute from visible series',()=>{
 const config={...base,barLayout:'stacked'};assert.deepEqual(buildScene(config).yScale.domain,[-23,12]);
 for(const orientation of ['vertical','horizontal']){
  const s=buildScene({...config,orientation,hiddenIds:['a']});
  assert.deepEqual(s.valueAxes[0].scale.domain,[-20,10]);assert.equal(s.marks.length,1);assert.deepEqual(s.hitTargets.map(h=>h.source.point.y),[10,-20]);
 }
});
test('hidden named axis data and groups excluded; fixed domain stays fixed',()=>{
 const s=buildScene({...base,barLayout:'grouped',hiddenIds:['a'],yAxis:{domain:[-10,10]},yAxes:[{id:'secondary'}],series:[base.series[0],{...base.series[1],yAxis:'secondary'}]});
 assert.deepEqual(s.valueAxes[0].scale.domain,[-10,10]);assert.deepEqual(s.valueAxes[1].scale.domain,[-20,10]);assert.equal(s.marks.length,1);
});
test('hidden IDs are explicit and unknown or repeated IDs rejected',()=>{
 const cases=[
  [['missing'],{name:'RangeError',message:'Unknown hidden item: missing'}],
  [['a','a'],{name:'TypeError',message:'Duplicate hidden item: a'}],
  [null,{name:'TypeError',message:'Expected hiddenIds array'}],
  ['a',{name:'TypeError',message:'Expected hiddenIds array'}],
  [[1],{name:'TypeError',message:'Expected a nonempty string'}],
  [new Array(1),{name:'TypeError',message:'Expected a nonempty string'}]
 ];
 for(const [hiddenIds,error] of cases){
  assert.throws(()=>buildScene({...base,hiddenIds}),error);
  assert.throws(()=>buildRadialScene({...radial,hiddenIds}),error);
 }
 assert.throws(()=>buildScene({...base,hiddenIds:['b'],series:[base.series[0],{...base.series[1],yAxis:'missing'}]}),
  {name:'TypeError',message:'Unknown value axis: missing'});
});
test('visibility helper is controlled, structurally shared and idempotent',()=>{
 const next=setItemVisibility(base,'b',false);assert.equal(next.series,base.series);assert.deepEqual(next.hiddenIds,['b']);assert.equal(base.hiddenIds,undefined);assert.equal(setItemVisibility(next,'b',false),next);
 assert.deepEqual(setItemVisibility(next,'b',true).hiddenIds,[]);assert.throws(()=>setItemVisibility(base,'missing',false),{name:'RangeError',message:'Unknown item: missing'});assert.throws(()=>setItemVisibility(base,'a',1),{name:'TypeError',message:'Visibility must be boolean'});
 assert.deepEqual(setItemVisibility(radial,'c',false).hiddenIds,['c']);
});
test('radial hidden slices retain original values, color and index but not area or picking',()=>{
 const full=buildRadialScene(radial),s=buildRadialScene({...radial,hiddenIds:['b']});
 assert.deepEqual(s.slices.map(d=>d.value),[1,3,2]);assert.equal(s.slices[1].sweep,0);
 // Assert the rounded absolute one-third boundary and the complete turn.
 // The stored relative sweep is now the difference of these shared edges.
 const origin=3*Math.PI/2,cut=origin+2*Math.PI/3,end=origin+2*Math.PI;
 assert.equal(s.slices[0].startAngle,origin);
 assert.equal(s.slices[0].sweep,cut-origin);assert.equal(s.slices[0].startAngle+s.slices[0].sweep,cut);
 assert.equal(s.slices[1].startAngle,cut);assert.equal(s.slices[2].startAngle,cut);
 assert.equal(s.slices[2].sweep,end-cut);assert.equal(s.slices[2].startAngle+s.slices[2].sweep,end);
 assert.deepEqual(s.hitTargets.map(h=>h.source.datumIndex),[0,2]);assert.deepEqual(s.legend.map(d=>d.color),full.legend.map(d=>d.color));assert.deepEqual(s.legend.map(d=>d.visible),[true,false,true]);
 const empty=buildRadialScene({...radial,hiddenIds:['a','b','c']});assert.equal(empty.marks.length,0);assert.ok(empty.slices.every(s=>s.sweep===0));
});
test('incompatible viewport rejects visibility update without committing or replacing cached hits',()=>{
 const config={...base,yAxis:{viewport:[-20,-10]}};
 let renders=0;
 const c=createChartEngine(config,{render(){renders++;},destroy(){}});
 try{
  const frame=c.getFrame(),scene=c.getScene(),x=scene.xScale.map(1),y=scene.yScale.map(-15);
  // Warm the actual chart-owned index, not a separately built index.
  const before=c.hitTest(x,y,0);
  assert.equal(before.source.seriesId,'b');
  assert.equal(before.source.pointIndex,1);
  assert.deepEqual(before.source.point,{x:1,y:-20});
  assert.equal(before.distance,0);
  assert.throws(()=>c.update({...config,hiddenIds:['b']}),/Viewport/);
  assert.equal(renders,1);assert.equal(c.getFrame(),frame);
  assert.deepEqual(c.getScene(),scene);assert.deepEqual(c.hitTest(x,y,0),before);
  // An admissible visibility update still commits after the rejection.
  c.update({...config,hiddenIds:['a']});
  assert.equal(renders,2);assert.notEqual(c.getFrame(),frame);
  assert.deepEqual(c.getFrame().legend.map(d=>d.visible),[false,true]);
  assert.deepEqual(c.hitTest(x,y,0).source,before.source);
 }finally{c.destroy();}
});
