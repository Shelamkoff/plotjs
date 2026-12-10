import test from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,createRegistry,buildScene} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {frameKey,equalKey,createRasterReuseProbe} from '../benchmarks/canvas-frame-reuse.mjs';

const data=new ColumnarData({x:Float64Array.from({length:200},(_,i)=>i),y:Float64Array.from({length:200},(_,i)=>i%17)});
const series={id:'a',kind:'scatter',data,style:{radius:2,fill:'red'}};
const spec={width:400,height:240,xAxis:{domain:[0,200]},yAxis:{domain:[0,20]},series:[series]};
const build=(s,old,registry=createRegistry())=>buildCachedScene(s,registry,old);
test('experimental frame keys include all raster axes, geometry order, projection and theme dependencies',()=>{
 const registry=createRegistry(),first=build(spec,undefined,registry);
 const key=frameKey(first.scene,1);
 assert.ok(key);
 const equal=build({...spec,series:[{...series,label:'Legend changed'}]},first,registry);
 assert.ok(equalKey(key,frameKey(equal.scene,1)));
 assert.equal(equalKey(key,frameKey(first.scene,1.25)),false);
 for(const next of [
  {...spec,width:410},{...spec,height:250},{...spec,orientation:'horizontal'},
  {...spec,theme:{background:'blue'}},{...spec,theme:{foreground:'blue'}},
  {...spec,theme:{font:'14px monospace'}},{...spec,theme:{gridWidth:0}},
  {...spec,xAxis:{...spec.xAxis,format:()=> 'different'}},
  {...spec,xAxis:{...spec.xAxis,viewport:[40,100]}},
  {...spec,hiddenIds:['a']},
  {...spec,series:[{...series,style:{...series.style,radius:3}}]},
 ]){
  assert.equal(equalKey(key,frameKey(build(next,first,registry).scene,1)),false);
 }
 const pair={...spec,series:[series,{...series,id:'b',style:{fill:'blue'}}]};
 const a=build(pair,undefined,registry),b=build({...pair,series:[...pair.series].reverse()},a,registry);
 assert.equal(equalKey(frameKey(a.scene,1),frameKey(b.scene,1)),false);
 const s=first.scene,tick=s.xTicks[0];
 for(const replacement of [{...tick,labelVisible:false},{...tick,displayLabel:'short'},{...tick,labelPlacement:{x:1,y:2,rotation:45}}]){
  const altered={...s,xTicks:[replacement,...s.xTicks.slice(1)]};
  assert.equal(equalKey(key,frameKey(altered,1)),false);
 }
 const view=s.navigation.x,changedZoom={...s,navigation:{...s.navigation,x:{...view,fullDomain:[-1,201]}}};
 assert.equal(equalKey(key,frameKey(changedZoom,1)),false);
});
test('experimental frame reuse refuses unproven geometry',()=>{
 assert.equal(frameKey(buildScene(spec),1),undefined);
 for(const candidate of [
  {...spec,series:[{...series,data:[{x:1,y:2},{x:2,y:3}]}]},
  {...spec,series:[{...series,kind:'bar'}]},
  {...spec,series:[{...series,data:new ColumnarData({x:Float64Array.of(1),y:Float64Array.of(2)})}]},
 ]){
  assert.equal(frameKey(build(candidate).scene,1),undefined);
 }
 assert.throws(()=>createRasterReuseProbe({},{}),/revision/);
});

test('experimental raster certificate invalidates on external state, failed draws and disposal',()=>{
 const scene=build(spec).scene,fonts=new EventTarget();
 fonts.status='loaded';
 let token=0,paintCalls=0,fail=false;
 const css={color:'red',fontSize:'12px'};
 const ctx={fillStyle:'black',font:'12px sans-serif',save(){},restore(){},isContextLost(){return false;}};
 const target=new EventTarget();
 Object.assign(target,{width:scene.width,height:scene.height,ownerDocument:{fonts,defaultView:{getComputedStyle:()=>css},documentElement:{lang:'en'}},closest(){return null;},getContext(){return ctx;}});
 const probe=createRasterReuseProbe(target,{revision:()=>token,draw(){paintCalls++;if(fail)throw Error('host draw failure');}});
 probe.render(scene);probe.render(scene);
 assert.deepEqual(probe.stats,{draws:1,reuses:1,invalidations:0});
 css.color='blue';probe.render(scene);assert.equal(paintCalls,2);
 token++;probe.render(scene);assert.equal(paintCalls,3);
 fonts.status='loading';probe.render(scene);probe.render(scene);assert.equal(paintCalls,5);
 fonts.status='loaded';fonts.dispatchEvent(new Event('loadingdone'));
 probe.render(scene);probe.render(scene);assert.equal(paintCalls,6);
 target.dispatchEvent(new Event('contextrestored'));probe.render(scene);assert.equal(paintCalls,7);
 probe.invalidate();fail=true;assert.throws(()=>probe.render(scene),/host draw failure/);fail=false;
 probe.render(scene);assert.equal(paintCalls,9);probe.render(scene);assert.equal(paintCalls,9);
 assert.equal(probe.stats.draws,8);assert.equal(probe.stats.reuses,3);
 const final=probe.stats;
 probe.destroy();probe.destroy();
 fonts.dispatchEvent(new Event('loading'));target.dispatchEvent(new Event('contextlost'));
 assert.deepEqual(probe.stats,final);
 assert.throws(()=>probe.render(scene),/destroyed/);
});

test('experimental raster probe balances event registrations and context state across document changes and failed draws',()=>{
 const scene=build(spec).scene;
 const registrations=new Map(),eventLog=[];
 function eventTarget(label){
  const target=new EventTarget();
  const add=target.addEventListener.bind(target),remove=target.removeEventListener.bind(target);
  target.addEventListener=(name,fn)=>{eventLog.push(['add',label,name]);let set=registrations.get(label+':'+name);if(!set)registrations.set(label+':'+name,set=new Set());set.add(fn);add(name,fn);};
  target.removeEventListener=(name,fn)=>{eventLog.push(['remove',label,name]);registrations.get(label+':'+name)?.delete(fn);remove(name,fn);};
  return target;
 }
 const fontsA=eventTarget('fontsA'),fontsB=eventTarget('fontsB');fontsA.status=fontsB.status='loaded';
 const doc=fonts=>({fonts,defaultView:{getComputedStyle:()=>({color:'black',direction:'ltr'})},documentElement:{lang:'en'}});
 const stack=[],ctx={fillStyle:'original paint',font:'original font',save(){stack.push([this.fillStyle,this.font]);},restore(){assert.ok(stack.length);[this.fillStyle,this.font]=stack.pop();}};
 const target=eventTarget('canvas');Object.assign(target,{width:scene.width,height:scene.height,ownerDocument:doc(fontsA),closest(){return null;},getContext(){return ctx;}});
 const rejection=Error('draw refused');let fail=false,calls=0;
 const probe=createRasterReuseProbe(target,{revision:()=>1,draw(t,s,ratio){assert.equal(t,target);assert.equal(s,scene);assert.equal(ratio,1);calls++;if(fail)throw rejection;}});
 function render(){
  probe.render(scene);assert.equal(stack.length,0);assert.equal(ctx.fillStyle,'original paint');assert.equal(ctx.font,'original font');
 }
 try{
  render();render();assert.equal(calls,1);
  target.ownerDocument=doc(fontsB);render();render();assert.equal(calls,2);
  assert.equal([...registrations.entries()].filter(([name])=>name.startsWith('fontsA:')).reduce((n,[,set])=>n+set.size,0),0);
  assert.equal([...registrations.entries()].filter(([name])=>name.startsWith('fontsB:')).reduce((n,[,set])=>n+set.size,0),3);
  assert.equal(registrations.get('canvas:contextlost').size,1);assert.equal(registrations.get('canvas:contextrestored').size,1);
  fontsA.dispatchEvent(new Event('loadingdone'));render();assert.equal(calls,2);
  fontsB.dispatchEvent(new Event('loadingdone'));render();assert.equal(calls,3);
  probe.invalidate();fail=true;assert.throws(()=>probe.render(scene),e=>e===rejection);
  fail=false;render();render();assert.equal(calls,5);
  assert.equal(probe.stats.draws,4);assert.equal(probe.stats.reuses,4);
 }finally{probe.destroy();}
 assert.ok([...registrations.values()].every(set=>set.size===0));
 const prior=eventLog.length;probe.destroy();assert.equal(eventLog.length,prior);
 assert.throws(()=>probe.render(scene),{name:'Error',message:'Raster probe destroyed'});
});
