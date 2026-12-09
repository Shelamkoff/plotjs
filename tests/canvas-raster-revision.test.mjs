import test from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData} from '../dist/index.js';
import {createChart} from '../dist/canvas.js';
import {rasterFrameKey} from '../dist/canvas-raster.js';
import {buildScene,createRegistry} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {recordRasterSceneReuse,hasRasterSceneReuse} from '../dist/geometry-cache.js';
import {pathReuse} from '../dist/path-transition.js';
const data=new ColumnarData({x:Float64Array.from({length:200},(_,i)=>i),y:Float64Array.from({length:200},(_,i)=>i%17)});
const series={id:'a',kind:'scatter',data,style:{radius:2,fill:'red'}};
const spec={width:400,height:240,xAxis:{domain:[0,200]},yAxis:{domain:[0,20]},hitTesting:true,series:[series]};
function fixture(){
 const css={color:'red',fontSize:'12px'},faces=new Set(),fonts=new EventTarget();
 fonts.status='loaded';fonts.forEach=callback=>faces.forEach(callback);
 Object.defineProperty(fonts,'size',{get:()=>faces.size});
 let frames=0,fail=false,lost=false,subscriptions=0,removals=0,paths=0;
 class NativePath{
  constructor(){paths++;}
  moveTo(){}lineTo(){}arc(){}closePath(){}
 }
 const ctx=new Proxy({fillStyle:'black',font:'12px sans-serif',save(){},restore(){},isContextLost(){return lost;},setTransform(){frames++;},fill(){if(fail)throw Error('host draw failure');}},{
  get(t,k){if(k in t)return t[k];return ()=>{};}
 });
 const canvas=new EventTarget();
 Object.assign(canvas,{width:300,height:150,ownerDocument:{fonts,defaultView:{Path2D:NativePath,getComputedStyle:()=>css},documentElement:{lang:'en'}},closest(){return null;},getContext(){return ctx;}});
 for(const target of [canvas,fonts]){
  const add=target.addEventListener,remove=target.removeEventListener;
  target.addEventListener=function(...args){subscriptions++;return add.apply(this,args);};
  target.removeEventListener=function(...args){removals++;return remove.apply(this,args);};
 }
 return {canvas,css,faces,fonts,ctx,get frames(){return frames;},get paths(){return paths;},get subscriptions(){return subscriptions;},get removals(){return removals;},fail(v){fail=v;},lost(v){lost=v;}};
}
test('public Canvas raster reuse is opt-in and commits the model and hits without drawing',()=>{
 const ordinary=fixture(),normal=createChart(ordinary.canvas,spec);
 normal.update(spec);assert.equal(ordinary.frames,2);assert.equal(ordinary.subscriptions,0);normal.destroy();
 for(const cachePaths of [false,true]){
  const f=fixture();let token=0,calls=0,updates=0;
  const chart=createChart(f.canvas,spec,{cachePaths,rasterRevision:()=>{calls++;return token;}});
  chart.on('update',()=>updates++);
  const old=chart.getFrame(),priorPaths=f.paths,hit=chart.getHitTargetAt(0),g=hit.geometry;
  chart.update({...spec,series:[{...series,label:'Legend only'}]});
  assert.equal(f.frames,1);assert.equal(f.paths,priorPaths);assert.equal(calls,2);assert.equal(updates,1);
  assert.notEqual(chart.getFrame(),old);assert.equal(chart.getFrame().legend[0].label,'Legend only');
  assert.equal(chart.getHitTargetCount(),200);assert.deepEqual(chart.hitTest(g.x,g.y,0).source,hit.source);
  token++;chart.update(spec);assert.equal(f.frames,2);
  token=undefined;chart.update(spec);chart.update(spec);assert.equal(f.frames,4);
  token=0;chart.update(spec);chart.update(spec);assert.equal(f.frames,5);
  chart.destroy();assert.equal(f.subscriptions,5);assert.equal(f.removals,5);
 }
});
test('public raster revision rejects invalid callback results and failed draws invalidate the certificate',()=>{
 const f=fixture();
 assert.throws(()=>createChart(f.canvas,spec,{rasterRevision:true}),/rasterRevision/);
 assert.equal(f.subscriptions,0);
 assert.throws(()=>createChart(f.canvas,spec,{rasterRevision:()=>({})}),/revision/);
 assert.equal(f.removals,f.subscriptions);
 let token=1,throwRevision=false;
 const chart=createChart(f.canvas,spec,{rasterRevision:()=>{if(throwRevision)throw Error('revision failure');return token;}});
 try{
  const frame=chart.getFrame();
  for(const bad of [NaN,Infinity,{},null,Promise.resolve(1)]){
   token=bad;assert.throws(()=>chart.update(spec),/revision/);assert.equal(chart.getFrame(),frame);
  }
  assert.equal(f.frames,1);token=1;chart.update(spec);assert.equal(f.frames,2);
  throwRevision=true;assert.throws(()=>chart.update(spec),/revision failure/);throwRevision=false;
  chart.update(spec);assert.equal(f.frames,3);
  const previous=chart.getFrame();
  token=2;f.fail(true);assert.throws(()=>chart.update(spec),/host draw failure/);f.fail(false);
  assert.equal(chart.getFrame(),previous);
  chart.update(spec);assert.equal(f.frames,5);chart.update(spec);assert.equal(f.frames,5);
 }finally{chart.destroy();}
});
test('raster key tracks geometry, order, axis labels, viewport, CSS, font membership and backing',()=>{
 const f=fixture(),both={...spec,series:[series,{...series,id:'b',style:{fill:'blue'}}]};
 const chart=createChart(f.canvas,both,{rasterRevision:()=>1});
 let current=both,expected=1;
 function redraw(change){if(change)change();chart.update(current);assert.equal(f.frames,++expected);chart.update(current);assert.equal(f.frames,expected);}
 try{
  redraw(()=>{current={...current,series:[...current.series].reverse()};});
  redraw(()=>{current={...current,xAxis:{...current.xAxis,format:()=> 'changed'}};});
  redraw(()=>{current={...current,xAxis:{...current.xAxis,viewport:[40,100]}};});
  redraw(()=>{f.css.color='blue';});
  const face={status:'loaded',family:'Fixture',style:'normal',weight:'400'};
  redraw(()=>{f.faces.add(face);});
  redraw(()=>{face.weight='700';});
  redraw(()=>{f.faces.delete(face);});
  redraw(()=>{f.fonts.dispatchEvent(new Event('loadingdone'));});
  redraw(()=>{f.canvas.dispatchEvent(new Event('contextrestored'));});
  redraw(()=>{f.canvas.width+=1;});
  f.fonts.status='loading';chart.update(current);chart.update(current);expected+=2;assert.equal(f.frames,expected);
  f.fonts.status='loaded';redraw();
  f.lost(true);chart.update(current);chart.update(current);expected+=2;assert.equal(f.frames,expected);
  f.lost(false);redraw();
  for(let i=0;i<129;i++)f.faces.add({status:'loaded',family:'Fixture'+i});
  chart.update(current);chart.update(current);expected+=2;assert.equal(f.frames,expected);
  f.faces.clear();redraw();
 }finally{chart.destroy();}
});
test('unproven geometry always draws and unsupported environments fall back',()=>{
 assert.equal(rasterFrameKey(buildScene(spec),1),undefined);
 for(const next of [
  {...spec,series:[{...series,data:[{x:1,y:2},{x:2,y:3}]}]},
  {...spec,series:[{...series,kind:'bar',data:[{x:1,y:2},{x:2,y:3}]}]},
  {...spec,series:[series,{id:'cursor',kind:'scatter',data:[{x:10,y:2}]}]}
 ]){
  const f=fixture(),chart=createChart(f.canvas,next,{rasterRevision:()=>1});
  chart.update(next);assert.equal(f.frames,2);chart.destroy();
 }
 const f=fixture();
 delete f.canvas.ownerDocument.defaultView;
 const chart=createChart(f.canvas,spec,{rasterRevision:()=>1});
 chart.update(spec);assert.equal(f.frames,2);chart.destroy();
});

test('raster frame key distinguishes permutations of identical trusted mark objects',()=>{
 const scene=buildCachedScene({...spec,series:[series,{...series,id:'b',style:{fill:'blue'}}]},createRegistry()).scene;
 assert.equal(scene.marks.length,2);
 const permutation={...scene,marks:[...scene.marks].reverse()};
 // This synthetic scene has no production certificate until explicitly
 // marked by the trusted internal helper. It exercises only key order.
 assert.equal(rasterFrameKey(permutation,1),undefined);
 recordRasterSceneReuse(permutation);
 const key=rasterFrameKey(scene,1),reversed=rasterFrameKey(permutation,1);
 assert.ok(key&&reversed);
 assert.equal(key.at(-2),scene.marks[0]);assert.equal(reversed.at(-2),scene.marks[1]);
 assert.notDeepEqual(key,reversed);
});

test('native small marks and bars qualify for raster reuse without acquiring Path2D admission',()=>{
 const small=new ColumnarData({x:Float64Array.of(10),y:Float64Array.of(2)});
 const cursor={id:'cursor',kind:'scatter',data:small,style:{radius:5,fill:'rgba(30,40,50,.5)'}};
 const bars={id:'bars',kind:'bar',data,style:{fill:'rgba(80,90,100,.5)'}};
 for(const cachePaths of [false,true])for(const members of [[cursor],[bars],[series,cursor],[series,bars,cursor]]){
  const cfg={...spec,series:members};
  const registry=createRegistry(),a=buildCachedScene(cfg,registry),b=buildCachedScene(cfg,registry,a);
  assert.ok(hasRasterSceneReuse(a.scene));assert.ok(hasRasterSceneReuse(b.scene));
  assert.equal(hasRasterSceneReuse(buildScene(cfg)),false);
  assert.equal(hasRasterSceneReuse({...a.scene}),false);
  for(const [i,mark] of a.scene.marks.entries()){
   assert.equal(mark,b.scene.marks[i]);
   if(mark.type==='rects'||mark.coordinates.length<64)assert.equal(pathReuse(mark),undefined);
  }
  const f=fixture(),chart=createChart(f.canvas,cfg,{cachePaths,rasterRevision:()=>1});
  try{
   const paths=f.paths,initial=chart.getHitTargetCount();
   chart.update(cfg);assert.equal(f.frames,1);assert.equal(f.paths,paths);
   assert.equal(chart.getHitTargetCount(),initial);
   const replaced={...cfg,series:members.map((m,i)=>i===members.length-1?{...m,data:new ColumnarData({x:Float64Array.of(20),y:Float64Array.of(3)})}:m)};
   chart.update(replaced);assert.equal(f.frames,2);
   chart.update(replaced);assert.equal(f.frames,2);
  }finally{chart.destroy();}
 }
});
test('scene admission fails for a single visible mutable or custom mark and recovers when hidden',()=>{
 const registry=createRegistry();
 registry.register('custom',{build(){return [{type:'dots',radius:2,color:'red',coordinates:Float64Array.of(100,100)}];}});
 const immutable={id:'custom',kind:'custom',data:new ColumnarData({x:Float64Array.of(10),y:Float64Array.of(2)})};
 const mutable={id:'mutable',kind:'scatter',data:[{x:10,y:2}]};
 for(const extra of [mutable,immutable]){
  const cfg={...spec,hitTesting:false,series:[series,extra]};
  const a=buildCachedScene(cfg,registry);
  assert.equal(hasRasterSceneReuse(a.scene),false);
  assert.equal(rasterFrameKey(a.scene,1),undefined);
  const hidden={...cfg,hiddenIds:[extra.id]},b=buildCachedScene(hidden,registry,a);
  assert.equal(hasRasterSceneReuse(b.scene),true);
  const f=fixture(),chart=createChart(f.canvas,cfg,{registry,rasterRevision:()=>1});
  try{
   chart.update(cfg);assert.equal(f.frames,2);
   chart.update(hidden);assert.equal(f.frames,3);
   chart.update(hidden);assert.equal(f.frames,3);
   chart.update(cfg);chart.update(cfg);assert.equal(f.frames,5);
  }finally{chart.destroy();}
 }
});
test('composed immutable bar admission follows the actual geometry cache certificate',()=>{
 const registry=createRegistry(),members=[
  {id:'a',kind:'bar',data:new ColumnarData({x:Float64Array.of(1,2),y:Float64Array.of(2,3)})},
  {id:'b',kind:'bar',data:new ColumnarData({x:Float64Array.of(1,2),y:Float64Array.of(3,4)})}
 ];
 for(const barLayout of ['overlay','grouped','stacked'])for(const orientation of ['vertical','horizontal']){
  const cfg={...spec,barLayout,orientation,series:members};
  const first=buildCachedScene(cfg,registry),next=buildCachedScene(cfg,registry,first);
  assert.ok(hasRasterSceneReuse(first.scene),barLayout);
  assert.ok(hasRasterSceneReuse(next.scene),barLayout);
  assert.ok(first.scene.marks.every((m,i)=>m===next.scene.marks[i]),barLayout);
  assert.ok(next.scene.marks.every(m=>pathReuse(m)===undefined));
  const f=fixture(),chart=createChart(f.canvas,cfg,{rasterRevision:()=>1});
  chart.update(cfg);assert.equal(f.frames,1,barLayout+' '+orientation);
  chart.destroy();
 }
});

test('standalone empty scenes never acquire cached-builder raster admission',()=>{
 const cfg={...spec,series:[]};
 const standalone=buildScene(cfg),cached=buildCachedScene(cfg,createRegistry()).scene;
 assert.equal(standalone.marks.length,0);assert.equal(cached.marks.length,0);
 assert.equal(hasRasterSceneReuse(standalone),false);
 assert.equal(rasterFrameKey(standalone,1),undefined);
 assert.equal(hasRasterSceneReuse(cached),true);
 assert.ok(rasterFrameKey(cached,1));
});


test('raster invalidation during environment inspection never reuses or certifies a stale frame',()=>{
 // Exercise a notification during the admission check and during the
 // post-draw certificate capture. Use the actual public chart factory.
 for(const phase of ['before-reuse','after-draw'])for(const event of ['loadingdone','contextrestored']){
  const f=fixture(),view=f.canvas.ownerDocument.defaultView,read=view.getComputedStyle;
  let fire=phase==='after-draw',notifications=0,updates=0,tokenCalls=0;
  view.getComputedStyle=function(target){
   assert.equal(target,f.canvas);
   if(fire){
    fire=false;notifications++;
    (event==='loadingdone'?f.fonts:f.canvas).dispatchEvent(new Event(event));
   }
   return read.call(this,target);
  };
  const chart=createChart(f.canvas,spec,{rasterRevision:()=>{tokenCalls++;return 1;}});
  chart.on('update',()=>updates++);
  const geometry=chart.getHitTargetAt(0).geometry;
  function update(expectedDraws){
   const before=chart.getFrame(),prior=updates,priorCalls=tokenCalls;
   chart.update(spec);
   assert.notEqual(chart.getFrame(),before);
   assert.equal(f.frames,expectedDraws);assert.equal(updates,prior+1);assert.equal(tokenCalls,priorCalls+1);
   assert.equal(chart.getHitTargetCount(),200);
   assert.deepEqual(chart.hitTest(geometry.x,geometry.y,0).source,chart.getHitTargetAt(0).source);
  }
  try{
   assert.equal(f.frames,1);assert.equal(notifications,phase==='after-draw'?1:0);
   if(phase==='before-reuse'){
    update(1);fire=true;update(2);
    // The interrupted admission cannot publish a certificate even
    // though the fallback full render succeeded.
    update(3);update(3);
   }else{update(2);update(2);}
   assert.equal(notifications,1);assert.equal(fire,false);
  }finally{chart.destroy();view.getComputedStyle=read;}
 }
});

test('font set replacement detaches the old event source and observes only the current one',()=>{
 const f=fixture(),doc=f.canvas.ownerDocument;
 const chart=createChart(f.canvas,spec,{rasterRevision:()=>1});
 const nextFonts=new EventTarget(),registered=new Map(),removed=[];
 nextFonts.status='loaded';nextFonts.size=0;nextFonts.forEach=()=>{};
 const add=nextFonts.addEventListener,remove=nextFonts.removeEventListener;
 nextFonts.addEventListener=function(type,listener,...args){
  assert.ok(!registered.has(type));registered.set(type,listener);
  return add.call(this,type,listener,...args);
 };
 nextFonts.removeEventListener=function(type,listener,...args){
  assert.equal(registered.get(type),listener);registered.delete(type);removed.push(type);
  return remove.call(this,type,listener,...args);
 };
 try{
  chart.update(spec);assert.equal(f.frames,1);assert.equal(f.subscriptions,5);
  doc.fonts=nextFonts;
  chart.update(spec);assert.equal(f.frames,2);
  assert.deepEqual([...registered.keys()],['loading','loadingdone','loadingerror']);
  assert.equal(f.removals,3);
  chart.update(spec);assert.equal(f.frames,2);
  for(const type of ['loading','loadingdone','loadingerror']){
   f.fonts.dispatchEvent(new Event(type));chart.update(spec);assert.equal(f.frames,2);
  }
  nextFonts.dispatchEvent(new Event('loadingerror'));
  chart.update(spec);assert.equal(f.frames,3);chart.update(spec);assert.equal(f.frames,3);
  chart.destroy();chart.destroy();
  assert.deepEqual(removed,['loading','loadingdone','loadingerror']);assert.equal(registered.size,0);
  assert.equal(f.removals,5);
 }finally{chart.destroy();}
});

test('failed optional raster environment inspection forces complete draws until a new certificate exists',()=>{
 const f=fixture(),view=f.canvas.ownerDocument.defaultView,read=view.getComputedStyle;
 const error=new Error('computed style unavailable');let failing=false,failures=0,updates=0;
 view.getComputedStyle=function(target){
  if(failing){failures++;throw error;}
  return read.call(this,target);
 };
 const chart=createChart(f.canvas,spec,{rasterRevision:()=>1});chart.on('update',()=>updates++);
 try{
  chart.update(spec);assert.equal(f.frames,1);
  failing=true;chart.update(spec);assert.equal(f.frames,2);assert.equal(failures,2);
  chart.update(spec);assert.equal(f.frames,3);assert.equal(failures,3);
  failing=false;chart.update(spec);assert.equal(f.frames,4);chart.update(spec);assert.equal(f.frames,4);
  assert.equal(updates,5);
 }finally{chart.destroy();view.getComputedStyle=read;}
});
