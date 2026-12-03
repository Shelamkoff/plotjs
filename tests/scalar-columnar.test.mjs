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
 const data=columns(rows),cfg=config(data,'bubble',{});let fail=false;
 const chart=withoutRows(()=>createChartEngine(cfg,{render(){if(fail)throw Error('render failed');},destroy(){}}));
 const before=chart.getScene(),query=[350,200,100],hit=chart.hitTest(...query);
 fail=true;assert.throws(()=>withoutRows(()=>chart.update({...cfg,width:900})),/render failed/);
 assert.deepEqual(chart.getScene(),before);assert.deepEqual(chart.hitTest(...query),hit);
 fail=false;
 const invalid=columns([{x:1,y:1,size:-1}]);assert.throws(()=>withoutRows(()=>chart.update(config(invalid,'bubble'))),/Bubble size/);
 assert.deepEqual(chart.getScene(),before);assert.deepEqual(chart.hitTest(...query),hit);
 withoutRows(()=>chart.update({...cfg,width:900}));assert.deepEqual(chart.getScene(),buildScene(config(rows,'bubble',{}, {width:900})));chart.destroy();
});
