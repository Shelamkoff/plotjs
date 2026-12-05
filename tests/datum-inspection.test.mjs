import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,buildScene,buildRadialScene,createChartEngine,createRadialChartEngine,createRegistry,NO_POINT} from '../dist/index.js';
import {HitList} from '../dist/hit-storage.js';
const noop=()=>({render(){},destroy(){}});
const cfg=(series,extra={})=>({width:800,height:450,xAxis:{domain:[0,100]},yAxis:{domain:[-10,100]},hitTesting:true,series,...extra});
function verify(chart,fresh){
 const expected=fresh.hitTargets;
 assert.equal(chart.getHitTargetCount(),expected.length);
 for(let i=0;i<expected.length;i++){
  const result=chart.getHitTargetAt(i);assert.deepEqual(result,expected[i]);
  assert.ok(Object.isFrozen(result)&&Object.isFrozen(result.geometry)&&Object.isFrozen(result.source));
  assert.ok(Object.isFrozen(result.source.kind==='cartesian'?result.source.point:result.source.datum));
 }
 for(const i of [-1,.5,NaN,Infinity,-Infinity,expected.length,Number.MAX_SAFE_INTEGER+1,'0',null])assert.equal(chart.getHitTargetAt(i),undefined);
}
test('inspection returns exact original hit records for every native Cartesian kind and orientation',()=>{
 const rows=Array.from({length:90},(_,i)=>({x:i,y:i%13===0?null:i%10-3,size:i%11}));
 const data=new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN),size:Float64Array.from(rows,p=>p.size)});
 for(const source of [rows,data])for(const orientation of ['vertical','horizontal']){
  const series=['line','step-line','area','scatter','bubble','bar'].map((kind,i)=>({id:String(i),kind,data:source,...(kind==='bubble'?{sizeDomainMax:10}:{}),...(kind==='step-line'?{step:'middle'}:{})}));
  const spec=cfg(series,{orientation});
  const chart=createChartEngine(spec,noop());verify(chart,buildScene(spec));chart.destroy();
 }
});
test('inspection respects sampled/culling selections, stacked provenance and hidden series',()=>{
 const data=new ColumnarData({x:Float64Array.from({length:100},(_,i)=>i),y:Float64Array.from({length:100},(_,i)=>i%20-10)});
 for(const barLayout of ['overlay','grouped','stacked']){
  const spec=cfg([{id:'a',kind:'bar',data},{id:'b',kind:'bar',data}],{barLayout,hiddenIds:['b']});
  const chart=createChartEngine(spec,noop());verify(chart,buildScene(spec));chart.destroy();
 }
 const spec=cfg([{id:'sampled',kind:'line',data,sampling:{algorithm:'lttb',maxPointsPerSegment:8},viewportCulling:true}],{xAxis:{domain:[0,100],viewport:[30,70]}});
 const chart=createChartEngine(spec,noop());verify(chart,buildScene(spec));assert.ok(chart.getHitTargetCount()<100);chart.destroy();
});
test('inspection includes explicit custom mappings in paint order, not nearest-target ties',()=>{
 const registry=createRegistry().register('custom',{build(){return [{type:'dots',coordinates:Float64Array.of(100,100,100,100,100,100),radius:3,color:'red',pointIndices:Uint32Array.of(1,NO_POINT,0)}]}});
 const spec=cfg([{id:'a',kind:'custom',data:[{x:1,y:2},{x:2,y:3}]}]);
 const chart=createChartEngine(spec,noop(),registry);
 verify(chart,buildScene(spec,registry));assert.equal(chart.getHitTargetAt(0).source.pointIndex,1);assert.equal(chart.getHitTargetAt(1).source.pointIndex,0);
 assert.equal(chart.hitTest(100,100,0).source.pointIndex,0);chart.destroy();
});
test('radial inspection excludes non-drawable and hidden sectors and preserves source indices',()=>{
 const spec={width:400,height:300,kind:'donut',hitTesting:true,data:[{id:'a',value:1},{id:'zero',value:0},{id:'hidden',value:3},{id:'b',value:4}],hiddenIds:['hidden']};
 const chart=createRadialChartEngine(spec,noop());verify(chart,buildRadialScene(spec));
 assert.deepEqual([chart.getHitTargetAt(0).source.datumIndex,chart.getHitTargetAt(1).source.datumIndex],[0,3]);
 chart.update({...spec,hiddenIds:['hidden','a','b']});assert.equal(chart.getHitTargetCount(),0);chart.destroy();
});
test('indexed inspection never materializes a compact hit list or builds a grid',()=>{
 const n=100000,ring=new RingBuffer(n);
 ring.appendMany(new ColumnarData({x:Float64Array.from({length:n},(_,i)=>i%100),y:new Float64Array(n).fill(1)}));
 const spec=()=>cfg([{id:'a',kind:'scatter',data:ring.snapshot()}]);
 const chart=createChartEngine(spec(),noop()),materialize=HitList.prototype.materialize,at=HitList.prototype.at,original=globalThis.Uint32Array;
 let reads=0;
 HitList.prototype.materialize=()=>{throw Error('Eager hit materialization');};
 HitList.prototype.at=function(i){reads++;return at.call(this,i);};
 globalThis.Uint32Array=new Proxy(original,{construct(){throw Error('Unexpected index allocation');}});
 try{
  assert.equal(chart.getHitTargetCount(),n);assert.equal(reads,0);
  assert.equal(chart.getHitTargetAt(n-1).source.pointIndex,n-1);
  assert.equal(chart.getHitTargetAt(13).source.pointIndex,13);
  assert.equal(chart.getHitTargetAt(n),undefined);assert.equal(reads,2);
 }finally{HitList.prototype.materialize=materialize;HitList.prototype.at=at;globalThis.Uint32Array=original;}
 const old=chart.getHitTargetAt(0);ring.append({x:42,y:2});chart.update(spec());
 assert.equal(chart.getHitTargetAt(0).source.point.x,1);assert.equal(old.source.point.x,0);chart.destroy();
});
test('inspection follows committed frame lifecycle, including render failure and disabled state',()=>{
 let fail=false;const spec=cfg([{id:'a',kind:'scatter',data:[{x:1,y:2},{x:2,y:4}]}]);
 const chart=createChartEngine(spec,{render(){if(fail)throw Error('device');},destroy(){}});
 const saved=chart.getHitTargetAt(0);
 chart.on('update',()=>assert.equal(chart.getHitTargetCount(),0));
 fail=true;assert.throws(()=>chart.update({...spec,hiddenIds:['a']}),/device/);
 assert.equal(chart.getHitTargetCount(),2);assert.deepEqual(chart.getHitTargetAt(0),saved);
 fail=false;chart.update({...spec,hiddenIds:['a']});
 chart.destroy();assert.throws(()=>chart.getHitTargetCount(),/destroyed/);assert.throws(()=>chart.getHitTargetAt(-1),/destroyed/);
 const disabled=createChartEngine({...spec,hitTesting:false},noop());assert.throws(()=>disabled.getHitTargetCount(),/disabled/);assert.throws(()=>disabled.getHitTargetAt(-1),/disabled/);disabled.destroy();
});
