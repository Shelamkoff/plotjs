import test from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData} from '../dist/index.js';
import {createChart} from '../dist/canvas.js';
import {captureRasterPrefix,restoreRasterPrefix,rasterPrefixPlan,MAX_PREFIX_BYTES} from '../dist/canvas-raster-prefix.js';

const columns=(x,y)=>new ColumnarData({x:Float64Array.from(x),y:Float64Array.from(y)});
const dense={id:'dense',kind:'scatter',data:columns(Array.from({length:4096},(_,i)=>i),Array.from({length:4096},(_,i)=>i%20)),style:{radius:2,fill:'red'}};
const cursor=i=>({id:'cursor',kind:'scatter',data:columns([200+i],[10]),style:{radius:5,fill:'blue'}});
const cfg=(i=0,extra={})=>({width:401,height:241,hitTesting:true,xAxis:{domain:[0,5000]},yAxis:{domain:[0,20]},series:[dense,cursor(i)],...extra});
function fixture(){
 const fonts=new EventTarget();fonts.status='loaded';fonts.forEach=()=>{};fonts.size=0;
 const css={color:'black'},counts={arcs:0,reads:0,puts:0,resets:0,background:0,draws:0};
 let transparent=false,format='srgb',colorType='unorm8',readFailure=false,putFailure=false,drawFailure=false;
 const canvas=new EventTarget();
 const ctx=new Proxy({fillStyle:'black',font:'12px sans-serif',
  getContextAttributes(){return {colorSpace:format,colorType};},isContextLost(){return false;},
  reset(){counts.resets++;},setTransform(){counts.draws++;},fillRect(){counts.background++;},
  arc(){counts.arcs++;},fill(){if(drawFailure)throw Error('draw failed');},
  getImageData(x,y,w,h){counts.reads++;if(readFailure)throw Error('readback unavailable');const data=new Uint8ClampedArray(w*h*4);if(!transparent)for(let i=3;i<data.length;i+=4)data[i]=255;return {width:w,height:h,data,colorSpace:'srgb'};},
  putImageData(image,x,y){counts.puts++;assert.equal(x,0);assert.equal(y,0);assert.equal(image.width,canvas.width);assert.equal(image.height,canvas.height);if(putFailure)throw Error('transfer failed');}
 },{get(t,k){if(k in t)return t[k];return ()=>{};}});
 Object.assign(canvas,{width:300,height:150,ownerDocument:{fonts,defaultView:{getComputedStyle:()=>css},documentElement:{lang:'en'}},closest(){return null;},getContext(){return ctx;}});
 return {canvas,ctx,counts,fonts,css,transparent(v){transparent=v;},format(v){format=v;},colorType(v){colorType=v;},readFailure(v){readFailure=v;},putFailure(v){putFailure=v;},drawFailure(v){drawFailure=v;}};
}
test('opaque prefix cache primes only after compatible draws, restores full prefix, and preserves committed hits',()=>{
 const f=fixture();let revision=0,events=0;
 const chart=createChart(f.canvas,cfg(),{rasterRevision:()=>revision,cacheRasterPrefix:true});
 chart.on('update',()=>events++);
 try{
  assert.equal(f.counts.reads,0);assert.equal(f.counts.arcs,4097);
  chart.update(cfg(1));assert.equal(f.counts.reads,1);assert.equal(f.counts.arcs,8194);
  const next=cfg(2);chart.update(next);
  assert.equal(f.counts.puts,1);assert.equal(f.counts.arcs,8195);assert.equal(f.counts.background,2);
  assert.equal(chart.getHitTargetCount(),4097);assert.equal(chart.getHitTargetAt(4096).source.point.x,202);
  chart.update(next);assert.equal(f.counts.puts,1);assert.equal(f.counts.draws,3);assert.equal(events,3);
  revision++;chart.update(cfg(3));assert.equal(f.counts.puts,1);assert.equal(f.counts.background,3);
  chart.update(cfg(4));assert.equal(f.counts.reads,2);
  chart.update(cfg(5));assert.equal(f.counts.puts,2);
  f.fonts.dispatchEvent(new Event('loadingdone'));chart.update(cfg(6));assert.equal(f.counts.puts,2);
  chart.update(cfg(7));assert.equal(f.counts.reads,3);
  chart.update(cfg(8));assert.equal(f.counts.puts,3);
  revision=undefined;chart.update(cfg(9));assert.equal(f.counts.puts,3);assert.equal(f.counts.background,7);
 }finally{chart.destroy();}
});
test('prefix admission rejects absent revision, nonboolean options, unsupported formats and oversized backing',()=>{
 const f=fixture();
 assert.throws(()=>createChart(f.canvas,cfg(),{cacheRasterPrefix:true}),/requires rasterRevision/);
 assert.throws(()=>createChart(f.canvas,cfg(),{cacheRasterPrefix:1,rasterRevision:()=>0}),/cacheRasterPrefix/);
 const plain=createChart(f.canvas,cfg(),{rasterRevision:()=>0});plain.update(cfg(1));assert.equal(f.counts.reads,0);plain.destroy();
 for(const kind of ['p3','float','large']){
  const a=fixture();
  if(kind==='p3')a.format('display-p3');
  if(kind==='float')a.colorType('float16');
  const extra=kind==='large'?{width:1200,height:1000}:{};
  const chart=createChart(a.canvas,cfg(0,extra),{rasterRevision:()=>0,cacheRasterPrefix:true});
  chart.update(cfg(1,extra));chart.update(cfg(2,extra));
  assert.equal(a.counts.reads,0);assert.equal(a.counts.puts,0);assert.equal(a.counts.background,3);chart.destroy();
 }
});
test('nonopaque or unavailable checkpoints are not repeatedly read; revision permits a retry',()=>{
 for(const failure of ['alpha','read']){
  const f=fixture();let token=0;
  if(failure==='alpha')f.transparent(true);else f.readFailure(true);
  const chart=createChart(f.canvas,cfg(),{rasterRevision:()=>token,cacheRasterPrefix:true});
  try{
   chart.update(cfg(1));chart.update(cfg(2));chart.update(cfg(3));
   assert.equal(f.counts.reads,1);assert.equal(f.counts.puts,0);
   f.transparent(false);f.readFailure(false);token++;
   chart.update(cfg(4));chart.update(cfg(5));chart.update(cfg(6));
   assert.equal(f.counts.reads,2);assert.equal(f.counts.puts,1);
  }finally{chart.destroy();}
 }
});
test('failed transfer redraws completely; failed suffix discards checkpoint and preserves prior model',()=>{
 const f=fixture();let token=0;
 const chart=createChart(f.canvas,cfg(),{rasterRevision:()=>token,cacheRasterPrefix:true});
 try{
  chart.update(cfg(1));f.putFailure(true);
  const resets=f.counts.resets,arcs=f.counts.arcs;chart.update(cfg(2));
  assert.equal(f.counts.resets,resets+2);assert.equal(f.counts.arcs,arcs+4097);assert.equal(f.counts.puts,1);
  f.putFailure(false);chart.update(cfg(3));assert.equal(f.counts.puts,1);
  token++;chart.update(cfg(4));chart.update(cfg(5));
  const frame=chart.getFrame();f.drawFailure(true);
  assert.throws(()=>chart.update(cfg(6)),/draw failed/);assert.equal(chart.getFrame(),frame);
  f.drawFailure(false);const previous=f.counts.puts;
  chart.update(cfg(6));assert.equal(f.counts.puts,previous);assert.equal(chart.getHitTargetAt(4096).source.point.x,206);
  chart.update(cfg(7));chart.update(cfg(8));assert.equal(f.counts.puts,previous+1);
 }finally{chart.destroy();}
});
test('prefix capture and restore enforce RGBA8 byte budget and exact dimensions',()=>{
 const f=fixture(),image=captureRasterPrefix(f.ctx,32,32);assert.ok(image);
 assert.equal(restoreRasterPrefix(f.ctx,image,31,32),false);
 assert.equal(captureRasterPrefix(f.ctx,MAX_PREFIX_BYTES/4+1,1),undefined);
 f.transparent(true);assert.equal(captureRasterPrefix(f.ctx,32,32),undefined);
});

test('prefix plan retains only ordered marks and complete frame dependencies within the bounded suffix budget',()=>{
 const mark=n=>({type:'dots',radius:1,color:'red',coordinates:new Float64Array(n)});
 const a=mark(4096),b=mark(4096),tiny=mark(2);
 const scene=marks=>({width:401,height:241,marks});
 const plan=(marks,axis='axis A',extra={})=>rasterPrefixPlan({...scene(marks),...extra},[axis,marks.length,...marks],1);
 assert.deepEqual(plan([a,tiny]),{end:1,key:['axis A',1,a]});
 assert.deepEqual(plan([a,mark(4)]),plan([a,tiny]));
 assert.notDeepEqual(plan([a,tiny],'axis B'),plan([a,tiny]));
 assert.notEqual(plan([b,tiny]).key.at(-1),plan([a,tiny]).key.at(-1));
 assert.equal(plan([a,b,tiny]).key.at(-2),a);
 assert.equal(plan([b,a,tiny]).key.at(-2),b);
 assert.equal(plan([a,b,tiny]).key.at(-1),b);
 assert.equal(plan([b,a,tiny]).key.at(-1),a);
 assert.equal(plan([tiny]),undefined);
 assert.ok(plan([a,...Array.from({length:128},()=>tiny)]));
 assert.equal(plan([a,...Array.from({length:129},()=>tiny)]),undefined);
 assert.ok(plan([a,mark(2048),mark(2048)]));
 assert.equal(plan([a,mark(2048),mark(2050)]),undefined);
 assert.ok(plan([a,tiny],'axis A',{width:1024,height:1024}));
 assert.equal(plan([a,tiny],'axis A',{width:1025,height:1024}),undefined);
});
test('prefix reuse invalidates for physical axis, geometry and backing changes even with the same revision',()=>{
 const f=fixture(),options={rasterRevision:()=>0,cacheRasterPrefix:true},chart=createChart(f.canvas,cfg(),options);
 try{
  chart.update(cfg(1));chart.update(cfg(2));assert.equal(f.counts.puts,1);
  const xAxis={domain:[0,5000],format:v=>'changed '+v};
  chart.update(cfg(3,{xAxis}));assert.equal(f.counts.puts,1);
  chart.update(cfg(4,{xAxis}));chart.update(cfg(5,{xAxis}));assert.equal(f.counts.puts,2);
  const nextDense={...dense,data:columns(Array.from({length:4096},(_,i)=>i),Array.from({length:4096},(_,i)=>(i+1)%20))};
  const moved=i=>cfg(i,{xAxis,series:[nextDense,cursor(i)]});
  chart.update(moved(6));assert.equal(f.counts.puts,2);
  chart.update(moved(7));chart.update(moved(8));assert.equal(f.counts.puts,3);
  const resized=i=>({...moved(i),width:500});
  chart.update(resized(9));assert.equal(f.counts.puts,3);
  chart.update(resized(10));chart.update(resized(11));assert.equal(f.counts.puts,4);
  // A reordered small mark before the dense one is now part of the prefix.
  const reordered=i=>cfg(i,{xAxis,series:[cursor(i),nextDense]});
  chart.update(reordered(12));chart.update(reordered(13));chart.update(reordered(14));
  assert.equal(f.counts.puts,4);
 }finally{chart.destroy();}
});


test('invalidation during prefix readback discards the captured image before it can be restored',()=>{
 for(const event of ['loadingdone','contextrestored']){
  const f=fixture(),read=f.ctx.getImageData,put=f.ctx.putImageData,images=[],restored=[];
  let invalidate=true,updates=0;
  f.ctx.getImageData=function(...args){
   const image=read.apply(this,args);images.push(image);
   if(invalidate){
    invalidate=false;
    (event==='loadingdone'?f.fonts:f.canvas).dispatchEvent(new Event(event));
   }
   return image;
  };
  f.ctx.putImageData=function(image,...args){
   restored.push(image);return put.call(this,image,...args);
  };
  const chart=createChart(f.canvas,cfg(),{rasterRevision:()=>1,cacheRasterPrefix:true});
  chart.on('update',()=>updates++);
  try{
   assert.equal(images.length,0);
   chart.update(cfg(1));
   assert.equal(images.length,1);assert.equal(restored.length,0);
   const rejected=images[0];
   // Invalidation after readback cannot leave a probation certificate.
   chart.update(cfg(2));assert.equal(images.length,1);assert.equal(restored.length,0);
   chart.update(cfg(3));assert.equal(images.length,2);assert.equal(restored.length,0);
   const accepted=images[1];
   assert.notEqual(accepted,rejected);assert.notEqual(accepted.data,rejected.data);
   chart.update(cfg(4));
   assert.equal(images.length,2);assert.deepEqual(restored.length,1);assert.equal(restored[0],accepted);
   assert.notEqual(restored[0],rejected);
   assert.equal(f.counts.background,4);assert.equal(f.counts.arcs,4*4097+1);
   assert.equal(chart.getHitTargetAt(4096).source.point.x,204);
   assert.equal(updates,4);assert.equal(invalidate,false);
  }finally{chart.destroy();}
 }
});
