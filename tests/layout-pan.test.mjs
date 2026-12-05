import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LinearScale,LogScale,TimeScale,buildScene,prepareViewportLayout,solveViewportPan,panViewport} from '../dist/index.js';

const close=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,JSON.stringify({a,b,tol}));
const axis={kind:'linear',fullDomain:[0,100],domain:[20,80],range:[0,100]};
const opts={sourcePosition:50,targetPosition:70,nextRange:axis.range,previewRange:()=>axis.range};
const base={width:600,height:400,xAxis:{domain:[0,10],viewport:[3,9],ticks:5,format:v=>v>=9?'wide':'short'},
 axisLabelLayout:{autoInsets:true,autoAxisSpacing:true,avoidCornerCollisions:true,measure:label=>label==='wide'?{width:200,height:120}:{width:20,height:12}},
 series:[{id:'p',kind:'line',data:[{x:0,y:0},{x:10,y:10}]}]};
const logical=s=>s.orientation==='horizontal'?s.yScale:s.xScale;

test('layout-aware pan preserves the original transformed span and actual anchor through measured inset changes',()=>{
 for(const orientation of ['vertical','horizontal']){
  const spec={...base,orientation},old=buildScene(spec),sourcePosition=logical(old).map(6),targetPosition=sourcePosition+60;
  const prepared=prepareViewportLayout(spec),windows=[];
  const result=solveViewportPan(old.navigation.x,{sourcePosition,targetPosition,nextRange:old.navigation.x.range,previewRange:viewport=>{
   windows.push(viewport);return prepared.preview(viewport).navigation.x.range;
  }});
  assert.equal(result.converged,true);assert.equal(result.passes,2);assert.equal(windows.length,2);
  assert.ok(Object.isFrozen(result)&&Object.isFrozen(result.viewport));
  const next=buildScene({...spec,xAxis:{...spec.xAxis,viewport:result.viewport}});
  assert.notDeepEqual(next.plot,old.plot);assert.notDeepEqual(windows[0],windows[1]);
  close(logical(next).map(6),targetPosition);close(result.pixelError,0);
  close(next.navigation.x.domain[1]-next.navigation.x.domain[0],6);
 }
});
test('fixed-range pan retains established displacement semantics including exterior cursor positions',()=>{
 for(const [kind,fullDomain,domain] of [
  ['linear',[0,100],[30,70]],['log',[1,1e8],[100,10000]],
  ['time',[0,10000000],[3000000,7000000]],['category',[-.5,99.5],[29.5,69.5]]
 ]){
  const a={kind,fullDomain,domain,range:[10,110]};
  for(const [sourcePosition,targetPosition] of [[50,70],[-30,-50],[140,120],[-200,-180],[400,400]]){
   const result=solveViewportPan(a,{sourcePosition,targetPosition,nextRange:a.range,previewRange:()=>a.range});
   assert.deepEqual(result.viewport,panViewport(a,(sourcePosition-targetPosition)/100));
   assert.ok(result.converged);close(result.pixelError,0,kind==='time'?.001:1e-8);
  }
  const result=solveViewportPan(a,{sourcePosition:50,targetPosition:70,nextRange:a.range,previewRange:()=>[20,120]});
  assert.equal(result.converged,true);
  const Scale=kind==='log'?LogScale:LinearScale;
  const before=new Scale(domain,a.range),after=new Scale(result.viewport,[20,120]);
  close(after.map(before.invert(50)),70,kind==='time'?.001:1e-8);
  if(kind==='time')assert.ok(result.viewport.every(Number.isInteger));
  if(kind==='log')close(Math.log(result.viewport[1]/result.viewport[0]),Math.log(domain[1]/domain[0]));
  else close(result.viewport[1]-result.viewport[0],domain[1]-domain[0],kind==='time'?1:1e-8);
 }
});
test('pan reports explicit residuals at bounds, quantized time windows and discontinuous layouts',()=>{
 let calls=0;
 const unchanged=solveViewportPan({...axis,domain:[0,100]},{...opts,previewRange(){calls++;return axis.range;}});
 assert.deepEqual(unchanged,{viewport:[0,100],pixelError:20,converged:false,passes:0});assert.equal(calls,0);
 const clamped=solveViewportPan(axis,{...opts,targetPosition:200});assert.equal(clamped.viewport[0],0);assert.equal(clamped.converged,false);close(clamped.pixelError,200-50/60*100);
 const time={kind:'time',fullDomain:[0,10],domain:[3,4],range:[0,100]};
 assert.deepEqual(solveViewportPan(time,{...opts,sourcePosition:50,targetPosition:51}),{viewport:[3,4],pixelError:1,converged:false,passes:0});
 const windows=[];
 const cyclic=solveViewportPan(axis,{...opts,previewRange:v=>{windows.push(v);return v[0]<20?[0,200]:[0,100];}});
 assert.equal(windows.length,2);assert.equal(cyclic.passes,2);assert.equal(cyclic.converged,false);
 close(cyclic.viewport[0],29);close(cyclic.viewport[1],89);close(cyclic.pixelError,35);
 const limited=solveViewportPan(axis,{...opts,maxPasses:1,previewRange:()=>[0,200]});
 assert.equal(limited.passes,1);close(limited.pixelError,70);
});
test('pan validates options, permits no-op without preparation and aborts completely on cancellation',()=>{
 assert.equal(solveViewportPan(axis,{...opts,previewRange:()=>undefined}),undefined);
 let calls=0;
 assert.equal(solveViewportPan(axis,{...opts,previewRange:()=>++calls===1?[0,200]:undefined}),undefined);assert.equal(calls,2);
 const stationary=solveViewportPan(axis,{...opts,sourcePosition:40,targetPosition:40,nextRange:[50,150],previewRange(){throw Error('must not preview');}});
 assert.deepEqual(stationary,{viewport:[20,80],pixelError:0,converged:true,passes:0});
 for(const bad of [{sourcePosition:NaN},{targetPosition:Infinity},{maxPasses:0},{maxPasses:9},{tolerance:-1},{nextRange:[1,1]},{previewRange:()=>[0,0]}])assert.throws(()=>solveViewportPan(axis,{...opts,...bad}),RangeError);
 for(const bad of [{previewRange:null},{previewRange:()=>null},{nextRange:[0]}])assert.throws(()=>solveViewportPan(axis,{...opts,...bad}),TypeError);
 assert.throws(()=>solveViewportPan({...axis,fullDomain:[0,50]},{...opts,sourcePosition:40,targetPosition:40}),RangeError);
});
test('seeded affine pan predictions match independently calculated anchors and remain bounded',()=>{
 let state=0x3175c9ad;
 const rand=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32);
 for(let i=0;i<600;i++){
  const a=20+rand()*20,b=a+20+rand()*20,range=[10,510],newRange=[20+rand()*30,460+rand()*30];
  const view={kind:'linear',fullDomain:[0,100],domain:[a,b],range};
  const sourcePosition=rand()*700-100,targetPosition=sourcePosition+(rand()-.5)*100;
  const result=solveViewportPan(view,{sourcePosition,targetPosition,nextRange:range,previewRange:()=>newRange});
  const [c,d]=result.viewport;
  assert.ok(c>=0&&d<=100&&c<d&&result.passes<=6);
  close(d-c,b-a);
  const observed=result.passes===0?range:newRange;
  const value=a+(b-a)*(sourcePosition-range[0])/(range[1]-range[0]);
  const pixel=observed[0]+(value-c)/(d-c)*(observed[1]-observed[0]);
  close(result.pixelError,Math.abs(pixel-targetPosition),1e-7);
 }
});
