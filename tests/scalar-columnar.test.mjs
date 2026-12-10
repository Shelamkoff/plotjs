import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,buildScene,createChartEngine,createHitIndex} from '../dist/index.js';

const columns=rows=>new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN),size:Float64Array.from(rows,p=>p.size??NaN)});
const variants=[['line',{}],['area',{}],['step-line',{step:'before'}],['step-line',{step:'after'}],['step-line',{step:'middle'}],['scatter',{}],['bar',{}],['bubble',{}],['bar',{barLayout:'grouped'}],['bar',{barLayout:'stacked'}]];
const rows=Array.from({length:43},(_,i)=>({x:i,y:i%7===4?null:i%9===0?-0:(i%11)-5,size:i%7===4?undefined:i%5===0?0:i%3===0?1:9}));
function config(data,kind,options={},extra={}){
 const {barLayout,...series}=options;
 return {width:700,height:400,xAxis:{domain:[0,50]},yAxis:{domain:[-20,20]},hitTesting:true,...(barLayout?{barLayout}:{}),series:[{id:'a',kind,data,...series},...(barLayout?[{id:'b',kind,data,...series}]:[])],...extra};
}
function withoutRows(action){
 const original=ColumnarData.prototype.at;
 ColumnarData.prototype.at=function(){throw new Error('Unexpected columnar row materialization');};
 try{return action();}finally{ColumnarData.prototype.at=original;}
}
function countRows(action){
 const original=ColumnarData.prototype.at;let count=0;
 ColumnarData.prototype.at=function(i){count++;return original.call(this,i);};
 try{action();return count;}finally{ColumnarData.prototype.at=original;}
}
test('all native columnar geometry builds and eligible cached hits avoid intermediate row materialization',()=>{
 const data=columns(rows);
 for(const [kind,options] of variants)for(const orientation of ['vertical','horizontal']){
  const cfg=config(data,kind,options,{orientation}),rowCfg=config(rows,kind,options,{orientation});
  const noHits={...cfg,hitTesting:false};
  const geometry=withoutRows(()=>buildScene(noHits));
  assert.deepEqual(geometry,buildScene({...rowCfg,hitTesting:false}));
  let recorded;
  const chart=withoutRows(()=>createChartEngine(cfg,{render(scene){recorded=scene;},destroy(){}}));
  withoutRows(()=>{chart.getFrame();chart.update({...cfg,width:900});chart.getFrame();});
  const expected=buildScene({...rowCfg,width:900}),index=createHitIndex(expected);
  for(const [x,y,t] of [[100,100,6],[350,200,30],[450,200,Number.MAX_VALUE]]){
   const result=index.hitTest(x,y,t);assert.equal(countRows(()=>assert.deepEqual(chart.hitTest(x,y,t),result)),result?1:0);
  }
  assert.equal(countRows(()=>assert.deepEqual(recorded.hitTargets,expected.hitTargets)),expected.hitTargets.length);
  assert.deepEqual(chart.getScene(),expected);chart.destroy();
 }
});
test('scalar construction handles empty, entirely missing and highly fragmented immutable columns',()=>{
 const fragmented=Array.from({length:33000},(_,i)=>({x:i%50,y:i%2?null:i%11-5,size:2}));
 for(const input of [[],[{x:1,y:null},{x:2,y:null,size:-1}],fragmented]){
  const data=columns(input);
  const kinds=input===fragmented?['scatter','bar','bubble']:['line','area','step-line','scatter','bar','bubble'];
  for(const kind of kinds){
   const cfg=config(data,kind,{}, {hitTesting:false});
   assert.deepEqual(withoutRows(()=>buildScene(cfg)),buildScene({...cfg,series:[{id:'a',kind,data:input}]}));
   if(input===fragmented){
    const c=withoutRows(()=>createChartEngine({...cfg,hitTesting:true},{render(){},destroy(){}}));
    const expected=buildScene({...cfg,hitTesting:true,series:[{id:'a',kind,data:input}]});
    assert.deepEqual(c.getScene(),expected);
    assert.deepEqual(c.hitTest(300,150,20),createHitIndex(expected).hitTest(300,150,20));c.destroy();
   }
  }
 }
});
test('columnar bubble validates actual visible observations and omits zero or underflow radii',()=>{
 const input=[{x:1,y:null,size:-1},{x:2,y:-0,size:-0},{x:3,y:1,size:Number.MIN_VALUE},{x:4,y:2,size:Number.MAX_VALUE}];
 const cfg=config(columns(input),'bubble',{sizeDomainMax:Number.MAX_VALUE,style:{radius:1e-100}});
 const c=withoutRows(()=>createChartEngine(cfg,{render(){},destroy(){}}));
 const expected=buildScene(config(input,'bubble',{sizeDomainMax:Number.MAX_VALUE,style:{radius:1e-100}}));
 assert.deepEqual(c.getScene(),expected);assert.deepEqual(expected.hitTargets.map(t=>t.source.pointIndex),[3]);c.destroy();
 for(const size of [undefined,-1,2]){
  const input=[{x:1,y:1,...(size===undefined?{}:{size})}];
  const a=config(columns(input),'bubble',{sizeDomainMax:1},{hitTesting:false}),b=config(input,'bubble',{sizeDomainMax:1},{hitTesting:false});
  assert.throws(()=>withoutRows(()=>buildScene(a)),/Bubble size/);assert.throws(()=>buildScene(b),/Bubble size/);
 }
});
test('composed columnar bars validate duplicates even when missing, and preserve signed stacks and source mappings',()=>{
 for(const barLayout of ['grouped','stacked']){
  const bad=[{x:0,y:null},{x:-0,y:1}];
  assert.throws(()=>withoutRows(()=>buildScene(config(columns(bad),'bar',{barLayout}))),/Duplicate X/);
  const input=[{x:1,y:3},{x:2,y:null},{x:3,y:-5},{x:4,y:-0}];
  const cfg=config(columns(input),'bar',{barLayout},{orientation:'horizontal'});
  const expected=buildScene(config(input,'bar',{barLayout},{orientation:'horizontal'}));
  const c=withoutRows(()=>createChartEngine(cfg,{render(){},destroy(){}}));
  assert.deepEqual(c.getScene(),expected);c.destroy();
 }
});
test('scalar columnar rebuilds remain transactional on validation or renderer failure',()=>{
 const originalRows=[{x:2,y:4,size:4},{x:4,y:null,size:-1},{x:8,y:10,size:16},{x:12,y:-0,size:-0},{x:14,y:14,size:1}];
 const changedRows=[{x:6,y:2,size:16},{x:7,y:null,size:-1},{x:10,y:12,size:4}];
 const style={fill:'red',radius:4},sizeDomainMax=16;
 for(const orientation of ['vertical','horizontal']){
  const make=(input,dimension)=>config(columns(input),'bubble',{style,sizeDomainMax},{
   width:dimension,height:dimension,insets:{top:32,right:32,bottom:32,left:32},
   xAxis:{domain:[0,16],viewport:[0,16]},yAxis:{domain:[0,16],viewport:[0,16]},orientation});
  const initial=make(originalRows,192),changed=make(changedRows,320);
  // Fixed plot size and square-number radii; no production projection,
  // hit index or scene builder is used to calculate the expected output.
  const reference=(input,step,selected)=>selected.map(([pointIndex,radius])=>{
   const point=input[pointIndex],x=32+step*(orientation==='horizontal'?point.y:point.x),
    y=32+step*(orientation==='horizontal'?point.x:16-point.y);
   return {source:{kind:'cartesian',seriesId:'a',pointIndex,point},geometry:{kind:'circle',x,y,radius}};
  });
  const first=reference(originalRows,8,[[0,2],[2,4],[4,1]]),
   next=reference(changedRows,16,[[0,4],[2,2]]);
  let fail=false,attempts=0,updates=0,destroys=0;
  const renderError=Error('device rejected candidate');
  const chart=withoutRows(()=>createChartEngine(initial,{render(){attempts++;if(fail)throw renderError;},destroy(){destroys++;}}));
  chart.on('update',()=>updates++);
  const assertScene=(scene,targets,dimension)=>{
   assert.deepEqual(scene.plot,{x:32,y:32,width:dimension-64,height:dimension-64});
   assert.deepEqual(scene.marks,[{type:'circles',color:'red',coordinates:Float64Array.from(targets.flatMap(({geometry:g})=>[g.x,g.y,g.radius]))}]);
   assert.deepEqual(scene.hitTargets,targets);
  };
  const assertQueries=(index,targets,absent)=>{
   for(const target of targets){
    const {x,y,radius}=target.geometry,wanted={...target,distance:0};
    assert.deepEqual(index.hitTest(x,y,0),wanted);
    assert.deepEqual(index.hitTest(x+radius,y,0),wanted);
    assert.equal(index.hitTest(x+radius+1,y,0),undefined);
   }
   for(const {geometry:{x,y}} of absent)assert.equal(index.hitTest(x,y,0),undefined);
  };
  function verify(targets,dimension,absent){
   assertScene(chart.getScene(),targets,dimension);
   assert.equal(chart.getHitTargetCount(),targets.length);
   for(const [i,target] of targets.entries())assert.deepEqual(chart.getHitTargetAt(i),target);
   assert.equal(chart.getHitTargetAt(targets.length),undefined);
   assertQueries(chart,targets,absent);
  }
  try{
   // Warm the actual chart-owned index before getScene materializes hits.
   const g=first[1].geometry;
   assert.equal(countRows(()=>assert.deepEqual(chart.hitTest(g.x,g.y,0),{...first[1],distance:0})),1);
   const frame=chart.getFrame(),before=chart.getScene(),oldIndex=createHitIndex(before);
   verify(first,192,next);assert.deepEqual([attempts,updates],[1,0]);
   fail=true;
   // The row-materialization probe must not stand in for the host error.
   assert.throws(()=>withoutRows(()=>chart.update(changed)),error=>error===renderError);
   assert.equal(chart.getFrame(),frame);verify(first,192,next);
   assert.deepEqual([attempts,updates],[2,0]);
   fail=false;
   const invalid=make([{x:1,y:1,size:-1}],320);
   assert.throws(()=>withoutRows(()=>chart.update(invalid)),{name:'RangeError',message:'Bubble size must be finite and nonnegative'});
   assert.equal(chart.getFrame(),frame);verify(first,192,next);
   assert.deepEqual([attempts,updates],[2,0]);
   withoutRows(()=>chart.update(changed));
   assert.notEqual(chart.getFrame(),frame);verify(next,320,first);
   assert.deepEqual([attempts,updates],[3,1]);
   assertScene(before,first,192);assertQueries(oldIndex,first,next);
   // Cold/row parity is useful, but only after the literal witness.
   assert.deepEqual(chart.getScene(),buildScene({...changed,series:[{...changed.series[0],data:changedRows}]}));
  }finally{chart.destroy();}
  assert.equal(destroys,1);
 }
});
