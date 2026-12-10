import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,buildScene,previewChartLayout,createRegistry,solveViewportZoom} from '../dist/index.js';

const base={width:600,height:400,hitTesting:true,
 xAxis:{domain:[0,1000],ticks:5,format:v=>v>=900?'wide':'short'},
 axisLabelLayout:{autoInsets:true,autoAxisSpacing:true,avoidCornerCollisions:true,measure:label=>label==='wide'?{width:200,height:120}:{width:20,height:12}},
 series:[{id:'p',kind:'line',data:[{x:0,y:0},{x:1000,y:10}]}]};
const nextSpec=(spec,viewport)=>({...spec,xAxis:{...spec.xAxis,viewport}});
const close=(a,b,tolerance=1e-8)=>assert.ok(Math.abs(a-b)<=tolerance,JSON.stringify({a,b,tolerance}));
const logicalScale=scene=>scene.orientation==='horizontal'?scene.yScale:scene.xScale;
const plotRange=s=>s.orientation==='horizontal'?[s.plot.y,s.plot.y+s.plot.height]:[s.plot.x,s.plot.x+s.plot.width];

test('layout preview shares exact scene projection without building marks or hit records',()=>{
 let measured=0,built=0;
 const registry=createRegistry().register('probe',{measure(){measured++;return {xPadding:8,yPadding:4};},build(){built++;return [];}});
 for(const orientation of ['vertical','horizontal']){
  const spec={...base,orientation,series:[{id:'p',kind:'probe',data:[{x:0,y:0},{x:1000,y:10}]}],
   yAxes:[{id:'alt',domain:[1,1000],scale:'log'},{id:'time',domain:[0,86400000],scale:'time',tickMode:'calendar'}]};
  const preview=previewChartLayout(spec,registry);
  assert.equal(built,orientation==='vertical'?0:1);
  assert.ok(Object.isFrozen(preview)&&Object.isFrozen(preview.plot)&&Object.isFrozen(preview.navigation));
  assert.deepEqual(Object.keys(preview).sort(),['navigation','plot']);
  const scene=buildScene(spec,registry);
  assert.deepEqual(preview,{plot:scene.plot,navigation:scene.navigation});
 }
 assert.equal(measured,4);assert.equal(built,2);
 const native={...base,barLayout:'stacked',series:[
  {id:'a',kind:'bar',data:new ColumnarData({x:Float64Array.of(0,1000),y:Float64Array.of(1,2)})},
  {id:'b',kind:'bar',data:[{x:0,y:2},{x:1000,y:3}]}]};
 const scene=buildScene(native);assert.deepEqual(previewChartLayout(native),{plot:scene.plot,navigation:scene.navigation});
});
test('layout-aware zoom preserves cursor data anchor through real auto-inset changes in both orientations',()=>{
 for(const orientation of ['vertical','horizontal']){
  const spec={...base,orientation},old=buildScene(spec),position=logicalScale(old).map(400),seen=[];
  const result=solveViewportZoom(old.navigation.x,2,{position,nextRange:plotRange(old),previewRange:viewport=>{
   seen.push(viewport);return previewChartLayout(nextSpec(spec,viewport)).navigation.x.range;
  }});
  assert.equal(result.converged,true);assert.equal(result.passes,2);assert.equal(seen.length,2);
  assert.ok(Object.isFrozen(result)&&Object.isFrozen(result.viewport));
  const next=buildScene(nextSpec(spec,result.viewport));
  assert.notDeepEqual(next.plot,old.plot);assert.notDeepEqual(seen[0],seen[1]);
  close(logicalScale(next).map(400),position);close(result.pixelError,0);
  close(next.navigation.x.domain[1]-next.navigation.x.domain[0],500);
 }
});
test('layout-aware zoom uses transformed log coordinates, continuous time scoring and fractional categories',()=>{
 for(const [kind,fullDomain,domain] of [
  ['linear',[0,1000],[100,900]],['log',[1,1e8],[100,1e6]],['time',[0,10000000],[1000000,9000000]],['category',[-.5,99.5],[9.5,89.5]]
 ]){
  const axis={kind,fullDomain,domain,range:[10,410]};
  // Original cursor fraction 7/20, new fraction 1/3. Independently
  // calculate both proposals in data or decimal exponent space.
  const wanted={
   linear:[[240,640],[100+280-400/3,500+280-400/3]],
   log:[[10**2.7,10**4.7],[10**(3.4-2/3),10**(5.4-2/3)]],
   time:[[2400000,6400000],[2466667,6466667]],
   category:[[23.5,63.5],[9.5+28-40/3,49.5+28-40/3]]
  }[kind];
  const seen=[],result=solveViewportZoom(axis,2,{position:150,nextRange:axis.range,previewRange:v=>{seen.push(v);return [50,350];}});
  assert.equal(result.converged,true);assert.equal(result.passes,2);assert.equal(seen.length,2);
  for(let pass=0;pass<2;pass++)for(let j=0;j<2;j++)close(seen[pass][j],wanted[pass][j],kind==='log'?wanted[pass][j]*2e-13:1e-7);
  assert.deepEqual(result.viewport,seen[1]);
  close(result.pixelError,kind==='time'?.000025:0,kind==='time'?1e-7:1e-7);
  if(kind==='time')assert.deepEqual(result.viewport,wanted[1]);
  if(kind==='category')assert.ok(result.viewport.every(v=>!Number.isInteger(v)));
 }
});
test('bounded cyclic or unreachable layouts return the best evaluated proposal with explicit residual error',()=>{
 const axis={kind:'linear',fullDomain:[0,100],domain:[0,100],range:[0,100]};
 const calls=[];
 const result=solveViewportZoom(axis,2,{position:50,nextRange:[0,100],previewRange:viewport=>{
  calls.push(viewport);return viewport[0]<30?[0,200]:[0,100];
 }});
 assert.deepEqual(calls,[[25,75],[37.5,87.5]]);
 assert.deepEqual(result,{viewport:[37.5,87.5],pixelError:25,converged:false,passes:2});
 const capped=solveViewportZoom(axis,2,{position:50,nextRange:[0,100],maxPasses:1,previewRange:()=>[0,200]});
 assert.deepEqual(capped,{viewport:[25,75],pixelError:50,converged:false,passes:1});
 const inaccessible=solveViewportZoom(axis,2,{position:50,nextRange:[0,100],previewRange:()=>[70,150]});
 assert.ok(!inaccessible.converged&&inaccessible.pixelError>=20&&inaccessible.passes<=6);
 let previews=0;
 const unchanged=solveViewportZoom(axis,.5,{position:50,nextRange:axis.range,previewRange(){previews++;return axis.range;}});
 assert.deepEqual(unchanged,{viewport:[0,100],pixelError:0,converged:true,passes:0});assert.equal(previews,0);
});
test('layout zoom validates range and pass budget and aborts on explicit preview cancellation',()=>{
 const axis={kind:'linear',fullDomain:[0,100],domain:[0,100],range:[0,100]},options={position:50,nextRange:[0,100],previewRange:()=>[0,100]};
 assert.equal(solveViewportZoom(axis,2,{...options,previewRange:()=>undefined}),undefined);
 let calls=0;assert.equal(solveViewportZoom(axis,2,{...options,previewRange:()=>++calls===1?[0,200]:undefined}),undefined);assert.equal(calls,2);
 for(const maxPasses of [0,9,1.5,Infinity,null])assert.throws(()=>solveViewportZoom(axis,2,{...options,maxPasses}),RangeError);
 for(const tolerance of [-1,NaN,Infinity,null])assert.throws(()=>solveViewportZoom(axis,2,{...options,tolerance}),RangeError);
 for(const bad of [[0,0],[100,0],[0,Infinity],[-Number.MAX_VALUE,Number.MAX_VALUE]])assert.throws(()=>solveViewportZoom(axis,2,{...options,previewRange:()=>bad}),RangeError);
 for(const bad of [null,[],[1,2,3],{}])assert.throws(()=>solveViewportZoom(axis,2,{...options,previewRange:()=>bad}),TypeError);
 assert.throws(()=>solveViewportZoom(axis,2,{...options,previewRange:null}),TypeError);
});
