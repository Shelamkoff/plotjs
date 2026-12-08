import assert from 'node:assert/strict';
import {ColumnarData} from '../dist/index.js';
import {createChart} from '../dist/canvas.js';

if(typeof globalThis.gc!=='function')throw Error('Run with --expose-gc');
const live=refs=>refs.filter(r=>r.deref()!==undefined).length;
const mib=n=>+(n/2**20).toFixed(3);
const memory=()=>{const m=process.memoryUsage();return {heapMiB:mib(m.heapUsed),arrayBuffersMiB:mib(m.arrayBuffers),rssMiB:mib(m.rss)};};
async function collect(){
 for(let i=0;i<8;i++){await new Promise(r=>setImmediate(r));globalThis.gc();}
 await new Promise(r=>setImmediate(r));
}
const count=16384;
const columns=(x,y)=>new ColumnarData({x:Float64Array.from(x),y:Float64Array.from(y)});
function fixture(){
 const refs=[],fonts=new EventTarget();
 fonts.status='loaded';fonts.size=0;fonts.forEach=()=>{};
 let reads=0,puts=0,full=0,arcs=0,fail=false,transferFail=false,alpha=false;
 const canvas=new EventTarget();
 const ctx=new Proxy({
  fillStyle:'black',font:'12px sans-serif',save(){},restore(){},reset(){},
  isContextLost(){return false;},getContextAttributes(){return {colorSpace:'srgb',colorType:'unorm8'};},
  fillRect(){full++;},arc(){arcs++;},
  fill(){if(fail)throw Error('host draw failure');},
  getImageData(x,y,w,h){
   reads++;
   const data=new Uint8ClampedArray(w*h*4);
   if(!alpha)for(let i=3;i<data.length;i+=4)data[i]=255;
   const image={width:w,height:h,data,colorSpace:'srgb'};
   refs.push({image:new WeakRef(image),data:new WeakRef(data),buffer:new WeakRef(data.buffer),bytes:data.byteLength});
   return image;
  },
  putImageData(image){
   puts++;
   assert.equal(image.width,canvas.width);assert.equal(image.height,canvas.height);
   if(transferFail)throw Error('host transfer failure');
   assert.equal(image.data[3],255);
  }
 },{get(t,k){return k in t?t[k]:()=>{};}});
 Object.assign(canvas,{width:300,height:150,ownerDocument:{fonts,defaultView:{getComputedStyle:()=>({color:'black'})},documentElement:{lang:'en'}},closest(){return null;},getContext(){return ctx;}});
 return {canvas,refs,fonts,get reads(){return reads;},get puts(){return puts;},get full(){return full;},get arcs(){return arcs;},
  fail(v){fail=v;},transferFail(v){transferFail=v;},alpha(v){alpha=v;}};
}
function open(){
 const f=fixture(),sources=[],stableSources=[],targets=[];
 let stable,token=0,opaque=true,width=1024,ordinal=0;
 function replaceDense(offset){
  stable=columns(Array.from({length:count},(_,i)=>i),Array.from({length:count},(_,i)=>(i+offset)%101));
  stableSources.push(new WeakRef(stable));
 }
 replaceDense(0);
 function cfg(){
  const data=columns([100+ordinal],[50]);
  sources.push(new WeakRef(data));
  return {width,height:1024,hitTesting:true,xAxis:{domain:[0,count]},yAxis:{domain:[0,100]},theme:{background:opaque?'#ffffff':'transparent'},
   series:[{id:'a',kind:'scatter',data:stable,style:{radius:2,fill:'red'}},{id:'cursor',kind:'scatter',data,style:{radius:4,fill:'blue'}}]};
 }
 const chart=createChart(f.canvas,cfg(),{rasterRevision:()=>token,cacheRasterPrefix:true});
 function update(){
  ordinal++;chart.update(cfg());
  assert.equal(chart.getHitTargetCount(),count+1);
  assert.equal(chart.getHitTargetAt(count).source.point.x,100+ordinal);
 }
 function failUpdate(){
  const frame=chart.getFrame();ordinal++;
  f.fail(true);try{assert.throws(()=>chart.update(cfg()),/host draw failure/);}finally{f.fail(false);}
  assert.equal(chart.getFrame(),frame);
 }
 return {chart,f,sources,stableSources,targets,update,failUpdate,
  revision(){token++;},
  disable(){token=undefined;},enable(){token=1;},
  replaceDense,resize(v){width=v;},
  transparent(v){opaque=!v;f.alpha(v);},
  release(){chart.destroy();stable=undefined;}
 };
}
function snapshot(s){
 const refs=s.f.refs;
 return {captures:refs.length,puts:s.f.puts,fullDraws:s.f.full,
  liveImages:live(refs.map(r=>r.image)),liveArrays:live(refs.map(r=>r.data)),liveBuffers:live(refs.map(r=>r.buffer)),
  liveSources:live(s.sources),liveStableSources:live(s.stableSources),
  retainedBytes:refs.reduce((sum,r)=>sum+(r.buffer.deref()?r.bytes:0),0),...memory()};
}
async function phase(s,label,expected){
 await collect();
 const row=snapshot(s);
 for(const [key,value] of Object.entries(expected))assert.equal(row[key],value,label+' '+key);
 assert.ok(row.retainedBytes<=4*2**20,label+' RGBA budget');
 console.log('PLOTJS_PREFIX_RELEASE '+JSON.stringify({node:process.version,label,...row}));
}
const s=open();
await phase(s,'initial',{captures:0,liveImages:0,liveSources:1,liveStableSources:1});
for(let i=0;i<2;i++)s.update();
await phase(s,'first-capture',{captures:1,puts:1,liveImages:1,liveArrays:1,liveBuffers:1,retainedBytes:4*2**20});
for(let i=0;i<240;i++){
 if(i%30===0)s.revision();
 s.update();
 if(i%30===29)await phase(s,'frame-'+(i+1),{liveImages:1,liveArrays:1,liveBuffers:1,liveSources:1,liveStableSources:1});
}
s.replaceDense(1);s.update();
await phase(s,'changed-dense',{liveImages:0,liveArrays:0,liveBuffers:0,liveSources:1,liveStableSources:1});
s.update();s.update();
await phase(s,'recaptured',{liveImages:1,liveBuffers:1});
s.failUpdate();
await phase(s,'failed-draw',{liveImages:0,liveArrays:0,liveBuffers:0,liveSources:1});
s.update();s.update();s.update();
await phase(s,'retried',{liveImages:1,liveBuffers:1});
s.f.transferFail(true);s.update();s.f.transferFail(false);
await phase(s,'failed-transfer',{liveImages:0,liveArrays:0,liveBuffers:0});
s.revision();s.update();s.update();s.update();
await phase(s,'after-transfer-revision',{liveImages:1,liveBuffers:1});
s.disable();s.update();
await phase(s,'disabled',{liveImages:0,liveArrays:0,liveBuffers:0});
s.enable();s.update();s.update();s.update();
await phase(s,'enabled',{liveImages:1,liveBuffers:1});
s.resize(1025);s.update();s.update();
await phase(s,'over-budget',{liveImages:0,liveArrays:0,liveBuffers:0});
s.resize(1024);s.update();s.update();s.update();
await phase(s,'within-budget',{liveImages:1,liveBuffers:1});
s.transparent(true);s.update();s.update();s.update();
await phase(s,'transparent',{liveImages:0,liveArrays:0,liveBuffers:0});
s.transparent(false);s.update();s.update();s.update();
await phase(s,'opaque-again',{liveImages:1,liveBuffers:1});
s.f.fonts.dispatchEvent(new Event('loadingdone'));
await phase(s,'font-event',{liveImages:0,liveArrays:0,liveBuffers:0});
s.update();s.update();s.update();
await phase(s,'after-font-event',{liveImages:1,liveBuffers:1});
s.release();
await phase(s,'destroyed-retained-chart',{liveImages:0,liveArrays:0,liveBuffers:0,liveSources:0,liveStableSources:0,retainedBytes:0});
assert.throws(()=>s.chart.getFrame(),/destroyed/);
console.log('PLOTJS_PREFIX_RELEASE_SUMMARY '+JSON.stringify({node:process.version,captures:s.f.reads,restores:s.f.puts,updates:240,exact:true}));
