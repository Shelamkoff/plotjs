import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,buildScene,createChartEngine,createRegistry,createHitIndex} from '../dist/index.js';
const columns=rows=>new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN),size:Float64Array.from(rows,p=>p.size??NaN)});
const config=(data,series={},extra={})=>({width:800,height:450,xAxis:{domain:[0,100]},yAxis:{domain:[-10,10]},hitTesting:true,series:[{id:'a',kind:'bubble',data,...series}],...extra});
const rows=Array.from({length:3000},(_,i)=>({x:i%100,y:i%19===18?null:i%15-7,size:i%19===18?-5:i%13}));
const style={radius:10};
function countSizes(fn){
 const original=ColumnarData.prototype.sizeAt;let count=0;
 ColumnarData.prototype.sizeAt=function(i){count++;return original.call(this,i);};
 try{fn();return count;}finally{ColumnarData.prototype.sizeAt=original;}
}
function recorder(){return {scene:undefined,fail:false,render(scene){if(this.fail)throw Error('device');this.scene=scene;},destroy(){}};}
function parity(chart,cfg){
 const expected=buildScene(cfg);assert.deepEqual(chart.getScene(),expected);
 if(cfg.hitTesting){
  const index=createHitIndex(expected);
  for(const q of [[350,200,6],[350,200,100],[64,16,Number.MAX_VALUE]])assert.deepEqual(chart.hitTest(...q),index.hitTest(...q));
 }
}
test('bubble size metadata scans an immutable source once, sharing measurement and geometry validation',()=>{
 const data=columns(rows),present=rows.filter(p=>p.y!==null).length;
 const cfg=config(data),r=recorder();let chart;
 // One measurement scan plus one geometry pass. No eager public hit access.
 assert.equal(countSizes(()=>{chart=createChartEngine(cfg,r);chart.getFrame();}),present*2);
 const old=r.scene;
 assert.equal(countSizes(()=>chart.update({...cfg,series:[{...cfg.series[0],label:'new'}]})),0);
 assert.equal(r.scene.marks[0],old.marks[0]);
 assert.equal(countSizes(()=>chart.update({...cfg,width:900})),present);
 parity(chart,{...cfg,width:900});
 const oldPoint=old.hitTargets[0].source.point;
 chart.destroy();assert.deepEqual(oldPoint,rows.find(p=>p.y!==null&&p.size>0));
});
test('immutable size cache is independent of series identity, style, domain and visibility',()=>{
 const data=columns(rows),def=createRegistry().get('bubble'),s={id:'a',kind:'bubble',data};
 const present=rows.filter(p=>p.y!==null).length;
 assert.equal(countSizes(()=>assert.deepEqual(def.measure(s,style),{xPadding:10,yPadding:10})),present);
 assert.equal(countSizes(()=>assert.deepEqual(def.measure({...s,id:'b',sizeDomainMax:48},{radius:20}),{xPadding:10,yPadding:10})),0);
 assert.equal(countSizes(()=>assert.throws(()=>def.measure({...s,sizeDomainMax:11},style),/exceeds sizeDomainMax/)),0);
 for(const limit of [0,-1,Infinity,NaN])assert.throws(()=>def.measure({...s,sizeDomainMax:limit},style),/finite positive/);
 const cfg=config(data,{sizeDomainMax:12},{series:[{...s,style:{radius:10}},{...s,id:'b',style:{radius:12},sizeDomainMax:48}]});
 let chart;assert.equal(countSizes(()=>{chart=createChartEngine(cfg,recorder());}),present*2);
 const changed={...cfg,hiddenIds:['b']};
 chart.update(changed);parity(chart,changed);chart.destroy();
});
test('cached invalid prefix preserves first-error order for any explicit domain',()=>{
 const def=createRegistry().get('bubble');
 // Literal valid-prefix maxima and nonmissing reads up to and
 // including the first invalid observation. Later sizes must not
 // influence error precedence. Both row and cached paths are tested
 // against this independent specification, never against each other.
 const cases=[
  {rows:[{x:1,y:1,size:9},{x:2,y:2,size:-1},{x:3,y:3,size:100}],prefix:9,reads:2},
  {rows:[{x:1,y:null,size:-1},{x:2,y:2},{x:3,y:3,size:100}],prefix:0,reads:1},
  {rows:[{x:1,y:1,size:0},{x:2,y:2,size:9},{x:3,y:3}],prefix:9,reads:3},
  {rows:[{x:1,y:1,size:-1},{x:2,y:2,size:9}],prefix:0,reads:1}
 ];
 for(const {rows,prefix,reads} of cases){
  const data=columns(rows);
  const base={id:'a',kind:'bubble'};
  const invalid={name:'RangeError',message:'Bubble size must be finite and nonnegative'};
  // A cold immutable summary stops exactly at the invalid observation.
  assert.equal(countSizes(()=>assert.throws(()=>def.measure({...base,data},style),invalid)),reads);
  for(const limit of [undefined,1,8,9,10,100]){
   const s={...base,...(limit===undefined?{}:{sizeDomainMax:limit})};
   const expected=limit!==undefined&&prefix>limit?
    {name:'RangeError',message:'Bubble size exceeds sizeDomainMax'}:invalid;
   assert.throws(()=>def.measure({...s,data:rows},style),expected);
   assert.equal(countSizes(()=>assert.throws(()=>def.measure({...s,data},style),expected)),0);
   // Cold explicit-domain validation must preserve the same precedence.
   assert.throws(()=>def.measure({...s,data:columns(rows)},style),expected);
  }
  // A cached Bubble failure must not make an otherwise valid Scatter source invalid.
  const scatter=buildScene(config(data,{kind:'scatter'}));
  assert.deepEqual(scatter.hitTargets.map(t=>t.source.pointIndex),rows.flatMap((p,i)=>p.y===null?[]:[i]));
 }
 const bad=columns(cases[0].rows),hidden=buildScene(config(bad,{}, {hiddenIds:['a']}));
 assert.deepEqual(hidden.marks,[]);assert.deepEqual(hidden.hitTargets,[]);
});
test('all-missing, signed zeros and tiny/huge sizes preserve binary64 radii and exact source indices',()=>{
 const rows=[{x:1,y:null,size:-100},{x:2,y:null},{x:3,y:-0,size:-0},{x:4,y:0,size:0},{x:5,y:1,size:Number.MIN_VALUE},{x:6,y:2,size:2**-1022},{x:7,y:3,size:1},{x:8,y:4,size:Number.MAX_VALUE}];
 for(const input of [[],rows.slice(0,2),rows.slice(0,4),rows]){
  const data=columns(input);
  for(const orientation of ['vertical','horizontal'])for(const radius of [10,1e-100,Number.MIN_VALUE]){
   const max=Number.MAX_VALUE,cfg=config(data,{sizeDomainMax:max,style:{radius}},{orientation});
   const scene=buildScene(cfg),expected=buildScene(config(input,{sizeDomainMax:max,style:{radius}},{orientation}));
   assert.deepEqual(scene,expected);
   const wanted=input.flatMap((p,i)=>{
    if(p.y===null||p.size===0)return [];
    const r=radius*(Math.sqrt(p.size)/Math.sqrt(max));
    return r===0?[]:[[i,r]];
   });
   assert.deepEqual(scene.hitTargets.map(t=>[t.source.pointIndex,t.geometry.radius]),wanted);
   const chart=createChartEngine(cfg,recorder());parity(chart,cfg);chart.destroy();
  }
 }
});
test('mutable rows are never cached and new immutable sources, including ring snapshots, are revalidated',()=>{
 const row={x:1,y:1,size:1},data=Object.freeze([row]),def=createRegistry().get('bubble'),spec={id:'a',kind:'bubble',data,sizeDomainMax:4};
 assert.deepEqual(def.measure(spec,style),{xPadding:5,yPadding:5});
 row.size=4;assert.deepEqual(def.measure(spec,style),{xPadding:10,yPadding:10});
 row.size=-1;assert.throws(()=>def.measure(spec,style),/finite and nonnegative/);
 row.size=9;assert.throws(()=>def.measure(spec,style),/exceeds/);
 const ring=new RingBuffer(2);ring.appendMany([{x:1,y:1,size:1},{x:2,y:2,size:4}]);
 const first=ring.snapshot(),r=recorder(),chart=createChartEngine(config(first),r),old=r.scene;
 ring.append({x:3,y:3,size:9});const second=ring.snapshot(),next=config(second);
 assert.equal(countSizes(()=>chart.update(next)),4);parity(chart,next);
 ring.append({x:4,y:4,size:-1});const before=chart.getScene();assert.throws(()=>chart.update(config(ring.snapshot())),/finite and nonnegative/);
 assert.deepEqual(chart.getScene(),before);assert.deepEqual(old,buildScene(config(first)));chart.destroy();
});
test('cached Bubble metadata survives candidate failures without replacing committed geometry or hit results',()=>{
 const data=columns(rows),cfg=config(data,{sizeDomainMax:12}),r=recorder(),chart=createChartEngine(cfg,r);
 const before=chart.getScene(),q=[350,200,100],hit=chart.hitTest(...q);
 assert.equal(countSizes(()=>assert.throws(()=>chart.update(config(data,{sizeDomainMax:11})),/exceeds/)),0);
 assert.deepEqual(chart.getScene(),before);assert.deepEqual(chart.hitTest(...q),hit);
 r.fail=true;assert.throws(()=>chart.update(config(data,{sizeDomainMax:24},{width:900})),/device/);
 assert.deepEqual(chart.getScene(),before);assert.deepEqual(chart.hitTest(...q),hit);
 r.fail=false;const next=config(data,{sizeDomainMax:24},{width:900});chart.update(next);parity(chart,next);chart.destroy();
});
test('seeded extreme sizes and explicit limits match row validation and scalar radius oracle',()=>{
 let seed=0x5b00b1e;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
 for(let trial=0;trial<100;trial++){
  const rows=Array.from({length:40},(_,i)=>({x:i,y:random()<.2?null:random()*10-5,size:random()<.2?0:2**(-1074+Math.floor(random()*2098))}));
  const data=columns(rows),radius=trial%3===0?1e-100:5,limit=trial%2===0?Number.MAX_VALUE:undefined;
  const series={style:{radius},...(limit===undefined?{}:{sizeDomainMax:limit})};
  const cfg=config(data,series,{orientation:trial%2?'horizontal':'vertical'}),scene=buildScene(cfg);
  assert.deepEqual(scene,buildScene(config(rows,series,{orientation:cfg.orientation})));
  const max=limit??Math.max(0,...rows.filter(p=>p.y!==null).map(p=>p.size));
  const expected=rows.flatMap((p,i)=>{if(p.y===null||p.size===0)return [];const r=radius*(Math.sqrt(p.size)/Math.sqrt(max));return r?[{i,r}]:[];});
  assert.deepEqual(scene.hitTargets.map(t=>({i:t.source.pointIndex,r:t.geometry.radius})),expected);
 }
});
