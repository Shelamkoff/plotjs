import test from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData} from '../dist/index.js';
import {createChart} from '../dist/canvas.js';
import {rasterFrameKey} from '../dist/canvas-raster.js';
import {buildScene,createRegistry} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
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
  {...spec,series:[{...series,kind:'bar'}]},
  {...spec,series:[{...series,data:[{x:1,y:2},{x:2,y:3}]}]},
  {...spec,series:[{...series,data:new ColumnarData({x:Float64Array.of(1),y:Float64Array.of(2)})}]}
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
 const key=rasterFrameKey(scene,1),reversed=rasterFrameKey({...scene,marks:[...scene.marks].reverse()},1);
 assert.ok(key&&reversed);
 assert.equal(key.at(-2),scene.marks[0]);assert.equal(reversed.at(-2),scene.marks[1]);
 assert.notDeepEqual(key,reversed);
});
