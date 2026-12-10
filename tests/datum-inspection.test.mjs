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

test('indexed inspection observes the old committed frame during rendering and the new frame during notifications',()=>{
 const rows=[{x:2,y:4,size:9},{x:4,y:null},{x:6,y:8,size:0}];
 const changed=[{x:3,y:12,size:1},{x:10,y:2}];
 let checked=0;
 for(const orientation of ['vertical','horizontal'])for(const snapshotStorage of ['contiguous','segmented']){
  const ring=new RingBuffer(3,{snapshotStorage});ring.appendMany(rows);
  const make=(data,extra={})=>cfg([{id:'a',kind:'scatter',data,style:{radius:4,fill:'red'}}],{
   width:192,height:192,insets:{left:32,right:32,top:32,bottom:32},orientation,
   xAxis:{domain:[0,16],viewport:[0,16]},yAxis:{domain:[0,16],viewport:[0,16]},...extra});
  // Physical coordinates are literal affine transforms of the fixture.
  function expected(input){
   return input.flatMap((point,pointIndex)=>{
    if(point.y===null)return [];
    const x=orientation==='horizontal'?32+8*point.y:32+8*point.x;
    const y=orientation==='horizontal'?32+8*point.x:160-8*point.y;
    return [{source:{kind:'cartesian',seriesId:'a',pointIndex,point},geometry:{kind:'circle',x,y,radius:4}}];
   });
  }
  let chart,fail=false;
  const renderError=Error('candidate rejected'),renders=[],notifications=[];
  function observe(){
   const frame=chart.getFrame();
   if(!frame.hitTesting){
    const errors=[];
    for(const read of [()=>chart.getHitTargetCount(),()=>chart.getHitTargetAt(-1),()=>chart.getHitTargetAt(0)]){
     try{read();errors.push(undefined);}catch(e){errors.push([e.name,e.message]);}
    }
    return {frame,errors};
   }
   const count=chart.getHitTargetCount();
   return {frame,count,hits:Array.from({length:count},(_,i)=>chart.getHitTargetAt(i)),end:chart.getHitTargetAt(count)};
  }
  chart=createChartEngine(make(ring.snapshot()),{render(){if(chart)renders.push(observe());if(fail)throw renderError;},destroy(){}});
  chart.on('update',()=>notifications.push(observe()));
  const firstFrame=chart.getFrame(),first=expected(rows);
  const firstRecord=chart.getHitTargetAt(0);
  const want=(frame,hits)=>({frame,count:hits.length,hits,end:undefined});
  const disabled=frame=>({frame,errors:Array.from({length:3},()=>['Error','Hit testing is disabled'])});
  try{
   assert.deepEqual(observe(),want(firstFrame,first));
   ring.clear();ring.appendMany(changed);const data=ring.snapshot(),second=expected(changed);
   fail=true;
   assert.throws(()=>chart.update(make(data)),e=>e===renderError);
   assert.equal(chart.getFrame(),firstFrame);assert.deepEqual(observe(),want(firstFrame,first));
   assert.deepEqual(renders,[want(firstFrame,first)]);assert.deepEqual(notifications,[]);
   fail=false;chart.update(make(data));
   const secondFrame=chart.getFrame();assert.notEqual(secondFrame,firstFrame);
   assert.equal(renders.at(-1).frame,firstFrame);
   assert.deepEqual(renders.at(-1),want(firstFrame,first));
   assert.equal(notifications.at(-1).frame,secondFrame);
   assert.deepEqual(notifications.at(-1),want(secondFrame,second));
   chart.update(make(data,{hiddenIds:['a']}));
   const emptyFrame=chart.getFrame();
   assert.deepEqual(renders.at(-1),want(secondFrame,second));
   assert.deepEqual(notifications.at(-1),want(emptyFrame,[]));
   chart.update(make(data,{hitTesting:false}));
   const disabledFrame=chart.getFrame();
   assert.equal(disabledFrame.hitTesting,false);
   assert.deepEqual(renders.at(-1),want(emptyFrame,[]));
   assert.deepEqual(notifications.at(-1),disabled(disabledFrame));
   assert.deepEqual(observe(),disabled(disabledFrame));
   chart.update(make(data));
   const enabledFrame=chart.getFrame();
   assert.deepEqual(renders.at(-1),disabled(disabledFrame));
   assert.deepEqual(notifications.at(-1),want(enabledFrame,second));
   assert.deepEqual(observe(),want(enabledFrame,second));
   for(const target of second){
    const {x,y}=target.geometry;assert.deepEqual(chart.hitTest(x,y,0),{...target,distance:0});
   }
   assert.deepEqual(firstRecord,first[0]);
   assert.ok(Object.isFrozen(firstRecord)&&Object.isFrozen(firstRecord.geometry)&&Object.isFrozen(firstRecord.source.point));
   assert.equal(renders.length,5);assert.equal(notifications.length,4);checked++;
  }finally{chart.destroy();}
  for(const read of [()=>chart.getHitTargetCount(),()=>chart.getHitTargetAt(-1),()=>chart.getHitTargetAt(0)])
   assert.throws(read,{name:'Error',message:'Chart has been destroyed'});
 }
 assert.equal(checked,4);
});
