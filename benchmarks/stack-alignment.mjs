import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
const [arg='1000000',mode='aligned',modulePath]=process.argv.slice(2),n=Number(arg);
if(!Number.isInteger(n)||n<256||n>1000000||!['aligned','shared','shifted','disjoint','sparse','late-mismatch'].includes(mode))throw Error('Usage: stack-alignment.mjs <256..1000000> <aligned|shared|shifted|disjoint|sparse|late-mismatch> [compiled index.js path]');
const path=modulePath?resolve(modulePath):fileURLToPath(new URL('../dist/index.js',import.meta.url));
const {ColumnarData,createRegistry,buildScene}=await import(pathToFileURL(path).href);
const {prepareBars}=await import(pathToFileURL(join(dirname(path),'bar-layout.js')).href);
const {StackTotals}=await import(pathToFileURL(join(dirname(path),'stack-totals.js')).href);
const {resolveTheme,resolveStyle}=await import(pathToFileURL(join(dirname(path),'theme.js')).href);
const make=j=>new ColumnarData({x:Float64Array.from({length:n},(_,i)=>(i+(mode==='shifted'?j:mode==='disjoint'?j*n:mode==='late-mismatch'&&j===2&&i===n-2?.25:0))/(4*n)),y:Float64Array.from({length:n},(_,i)=>mode==='sparse'&&i%100!==0||i%97===96?NaN:((i*17+j*11)%1009/1009-.5)*.4)});
const first=make(0),sources=[first,mode==='shared'?first:make(1),mode==='shared'?first:make(2)];
const input=sources.map((data,i)=>({id:String(i),kind:'bar',data,style:{barWidth:1}})),registry=createRegistry(),theme=resolveTheme();
const definitions=input.map((series,i)=>({series,definition:registry.get('bar'),style:resolveStyle(theme,i,series.style)}));
const prepare=()=>prepareBars(definitions,'stacked',theme.barGap,()=> 'linear');
const start=performance.now();let p=prepare();const coldMs=performance.now()-start;
const warmup=n>=1000000?1:3,samples=n>=1000000?3:7,times=[];
for(let i=0;i<warmup+samples;i++){const start=performance.now();p=prepare();if(i>=warmup)times.push(performance.now()-start);}
times.sort((a,b)=>a-b);
const append=StackTotals.prototype.append,get=Map.prototype.get,xAt=ColumnarData.prototype.xAt;
let ordinal=0,generic=0,numericGets=0,xReads=0;
StackTotals.prototype.append=function(...args){if(this.aligned)ordinal++;else generic++;return append.apply(this,args);};
Map.prototype.get=function(k){if(typeof k==='number')numericGets++;return get.call(this,k);};
ColumnarData.prototype.xAt=function(i){xReads++;return xAt.call(this,i);};
try{p=prepare();}finally{StackTotals.prototype.append=append;Map.prototype.get=get;ColumnarData.prototype.xAt=xAt;}
const totals=new Map();
for(const s of input){
 const endpoints=p.bars.get(s.id).endpoints;let j=0;
 for(let i=0;i<s.data.length;i++){
  const value=s.data.yAt(i);if(value===null)continue;const x=s.data.xAt(i);
  let t=totals.get(x);if(!t)totals.set(x,t=[0,0,0,0]);const lane=value<0?2:0,previous=t[lane];let next=previous;
  if(value!==0){const adjusted=Math.abs(value)-t[lane+1];next=previous+adjusted;t[lane+1]=(next-previous)-adjusted;t[lane]=next;}
  assert.equal(endpoints[j++],value<0?(previous===0?0:-previous):previous);assert.equal(endpoints[j++],value<0?(next===0?0:-next):next);
 }
 assert.equal(j,endpoints.length);
}
const cfg={width:1000,height:500,xAxis:{domain:[0,1]},yAxis:{domain:[-1,1]},barLayout:'stacked',hitTesting:false,series:input};
const scene=buildScene(cfg);
for(let i=0;i<input.length;i++){const endpoints=p.bars.get(input[i].id).endpoints,c=scene.marks[i].coordinates;for(let j=0;j<endpoints.length;j+=2){const a=scene.yScale.map(endpoints[j]),b=scene.yScale.map(endpoints[j+1]);assert.equal(c[j*2+1],Math.min(a,b));assert.equal(c[j*2+3],Math.abs(a-b));}}
console.log(JSON.stringify({n,series:3,mode,samples,coldMs:+coldMs.toFixed(4),prepareMs:{p50:+times[Math.floor(times.length*.5)].toFixed(4),p95:+times[Math.ceil(times.length*.95)-1].toFixed(4)},ordinal,generic,numericGets,xReads,endpointOracle:true,geometryParity:true}));
