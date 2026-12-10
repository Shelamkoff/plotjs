import { test } from 'node:test';
import assert from 'node:assert/strict';
import {buildScene,buildRadialScene,createChartEngine,createRegistry,createHitIndex,NO_POINT} from '../dist/index.js';
const config = (series, extra={})=>({width:420,height:320,hitTesting:true,series,...extra});
const points=[{x:0,y:2},{x:1,y:null},{x:2,y:4}];
const hit=(scene,x,y,t=0)=>createHitIndex(scene).hitTest(x,y,t);
test('original line, area and step vertices, gaps and synthetic vertices',()=>{
 for(const kind of ['line','area','step-line']){
  const s=buildScene(config([{id:'s',kind,data:points}]));
  const result=hit(s,s.xScale.map(2),s.yScale.map(4));
  assert.equal(result.source.pointIndex,2);assert.deepEqual(result.source.point,points[2]);
 }
 const s=buildScene(config([{id:'s',kind:'step-line',step:'middle',data:[{x:0,y:1},{x:2,y:3}]}]));
 assert.equal(hit(s,s.xScale.map(1),s.yScale.map(1)),undefined);
});
test('stacked and horizontal rectangles retain source values and paint order',()=>{
 for(const orientation of ['vertical','horizontal']){
  const s=buildScene(config([{id:'a',kind:'bar',data:[{x:0,y:3}]},{id:'b',kind:'bar',data:[{x:0,y:5}]}],{barLayout:'stacked',orientation}));
  const [x,y,w,h]=s.marks[1].coordinates;
  const result=hit(s,x+w/2,y+h/2);assert.equal(result.source.seriesId,'b');assert.equal(result.source.point.y,5);
 }
});
test('scatter and bubble disks, zero radius ignored, last datum wins',()=>{
 const s=buildScene(config([{id:'a',kind:'scatter',data:[{x:1,y:2},{x:1,y:2}]},{id:'b',kind:'bubble',data:[{x:1,y:2,size:0}]}]));
 const result=hit(s,s.xScale.map(1),s.yScale.map(2));assert.equal(result.source.pointIndex,1);assert.equal(result.source.seriesId,'a');
});
test('radial ring hole, original value and empty slices',()=>{
 const s=buildRadialScene({width:320,height:320,hitTesting:true,kind:'donut',data:[{id:'empty',value:0},{id:'a',value:3},{id:'b',value:7}]});
 const [cx,cy,r,R,a,d]=s.marks[0].coordinates;
 assert.equal(hit(s,cx,cy),undefined);
 const angle=a+d/2, radius=(r+R)/2;
 assert.equal(hit(s,cx+radius*Math.cos(angle),cy+radius*Math.sin(angle)).source.datum.id,'a');
 assert.equal(s.hitTargets.length,2);
});
test('disabled, invalid queries, detached immutable snapshot and update atomicity',()=>{
 const s=buildScene({...config([]),hitTesting:false});assert.equal(s.hitTargets,undefined);assert.throws(()=>createHitIndex(s),{name:'Error',message:'Hit testing is disabled'});
 const data=[{x:1,y:2}];const spec=config([{id:'s',kind:'scatter',data}]);
 let fail=false,renders=0;const renderFailure=Error('fail');
 const c=createChartEngine(spec,{render(){renders++;if(fail)throw renderFailure;},destroy(){}});
 const scene=c.getScene(),x=scene.xScale.map(1),y=scene.yScale.map(2);
 data[0].y=5;const a=c.hitTest(x,y,0);assert.equal(a.source.point.y,2);assert.ok(Object.isFrozen(a.source.point));
 assert.throws(()=>c.hitTest(NaN,y),{name:'RangeError',message:'Invalid hit query'});assert.throws(()=>c.hitTest(x,y,-1),{name:'RangeError',message:'Invalid hit query'});assert.equal(c.hitTest(-1,-1,1000),undefined);
 const frame=c.getFrame();
 fail=true;assert.throws(()=>c.update(spec),error=>error===renderFailure);
 assert.equal(renders,2);assert.equal(c.getFrame(),frame);assert.deepEqual(c.hitTest(x,y,0),a);
 fail=false;c.update(spec);assert.equal(renders,3);
 const updated=c.getScene(),updatedHit=c.hitTest(updated.xScale.map(1),updated.yScale.map(5),0);
 assert.equal(updatedHit.source.point.y,5);
 c.update({...spec,hitTesting:false});assert.throws(()=>c.hitTest(x,y),{name:'Error',message:'Hit testing is disabled'});c.destroy();assert.throws(()=>c.hitTest(x,y),{name:'Error',message:'Chart has been destroyed'});
});
test('custom series explicit mapping only, synthetic vertices ignored',()=>{
 const registry=createRegistry().register('custom',{build(s,c){return [{type:'polyline',coordinates:new Float64Array([c.x.map(0),c.y.map(0),c.x.map(1),c.y.map(1)]),lineWidth:1,color:'red',pointIndices:new Uint32Array([NO_POINT,1])}]}});
 const s=buildScene(config([{id:'s',kind:'custom',data:[{x:0,y:0},{x:1,y:1}]}]),registry);
 assert.equal(hit(s,s.xScale.map(0),s.yScale.map(0)),undefined);assert.equal(hit(s,s.xScale.map(1),s.yScale.map(1)).source.pointIndex,1);
});

test('index agrees with independent brute force across mixed visible geometries',()=>{
 let seed=918273;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
 for(const orientation of ['vertical','horizontal']){
  const data=Array.from({length:160},(_,i)=>({x:i/4,y:random()*100-50,size:random()*10}));
  const s=buildScene(config(['bar','scatter','bubble','line'].map(kind=>({id:kind,kind,data,style:{radius:kind==='bubble'?12:3,barWidth:6}})),{orientation}));
  const index=createHitIndex(s);
  for(let i=0;i<750;i++){
   const x=s.plot.x+s.plot.width*random(),y=s.plot.y+s.plot.height*random(),t=random()*18;
   let expected,dist=t;
   for(const target of s.hitTargets){
    const g=target.geometry;
    let d;
    if(g.kind==='rect'){
     const px=Math.min(g.x+g.width,Math.max(g.x,x)),py=Math.min(g.y+g.height,Math.max(g.y,y));
     d=Math.hypot(px-x,py-y);
    }else{
     d=Math.max(0,Math.hypot(x-g.x,y-g.y)-(g.radius??0));
    }
    if(d<=dist){dist=d;expected=target;}
   }
   const result=index.hitTest(x,y,t);assert.deepEqual(result?.source,expected?.source);if(result)assert.equal(result.distance,dist);
  }
 }
});
test('invalid custom mappings and data are rejected; disabled mapping is ignored',()=>{
 for(const [pointIndices,error] of [[new Uint32Array([10]),{name:'RangeError',message:'Pick mapping must reference a non-null point'}],
  [new Uint32Array(),{name:'TypeError',message:'Invalid pointIndices'}],[[0],{name:'TypeError',message:'Invalid pointIndices'}]]){
  const registry=createRegistry().register('custom',{build(){return [{type:'dots',coordinates:new Float64Array([100,100]),radius:2,color:'red',pointIndices}]}});
  const spec=config([{id:'s',kind:'custom',data:[{x:0,y:0}]}]);
  assert.throws(()=>buildScene(spec,registry),error);assert.doesNotThrow(()=>buildScene({...spec,hitTesting:false},registry));
 }
 assert.throws(()=>buildScene(config([{id:'s',kind:'scatter',data:[{x:0,y:0,size:{a:1}}]}])),{name:'TypeError',message:'Invalid point in series s'});
});
test('large targets spill correctly and overlap selects last target',()=>{
 const s=buildScene(config([{id:'s',kind:'scatter',data:Array.from({length:2000},()=>({x:1,y:2})),style:{radius:1000}}]));
 assert.equal(hit(s,s.plot.x,s.plot.y).source.pointIndex,1999);
});
test('sector angular edge distance and radial boundary',()=>{
 const s=buildRadialScene({width:320,height:320,hitTesting:true,kind:'donut',startAngle:0,data:[{id:'a',value:1},{id:'b',value:1}]});
 const [cx,cy,r,R]=s.marks[0].coordinates;
 assert.equal(hit(s,cx,cy,r-1),undefined);
 assert.equal(hit(s,cx,cy,r).distance,r);
 assert.equal(hit(s,cx+(r+R)/2,cy).source.datum.id,'b');
});
