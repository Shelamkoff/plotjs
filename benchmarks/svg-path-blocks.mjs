import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {prepareSvgPath,serializeSvgPath} from '../dist/svg-path.js';
const n=Number(process.argv[2]??100000),kind=process.argv[3]??'circles';
if(!Number.isInteger(n)||n<1024||n>250000||!['polyline','polygon','dots','circles'].includes(kind))throw Error('Usage: svg-path-blocks.mjs <1024..250000> <polyline|polygon|dots|circles>');
const stride=kind==='circles'?3:2,extra=kind==='polygon'?4:0;
function mark(start){
 const c=new Float64Array(n*stride+extra),offset=kind==='polygon'?2:0;
 for(let i=0;i<n;i++){
  const j=offset+i*stride,point=start+i;
  c[j]=point*0.00317;c[j+1]=Math.sin(point*.13)*100+200;
  if(stride===3)c[j+2]=Math.sqrt(1+point%30)*.57;
 }
 if(kind==='polygon'){c[0]=c[2];c[1]=0;c[c.length-2]=c[c.length-4];c[c.length-1]=0;}
 return {type:kind,coordinates:c,color:'rgba(1,2,3,.4)',...(kind==='dots'?{radius:2.3}:kind==='polyline'?{lineWidth:1}: {})};
}
const batch=100,warmup=4,iterations=12;
let cache=prepareSvgPath(mark(0)).cache;
const times={full:[],cached:[]},commands=[],chars=[];
for(let i=1;i<=warmup+iterations;i++){
 const m=mark(i*batch),prior=cache;
 let d,p;
 // Alternating order minimizes directional warmup bias.
 if(i%2===0){let s=performance.now();d=serializeSvgPath(m);if(i>warmup)times.full.push(performance.now()-s);s=performance.now();p=prepareSvgPath(m,prior,{expired:batch,retained:n-batch});if(i>warmup)times.cached.push(performance.now()-s);}
 else {let s=performance.now();p=prepareSvgPath(m,prior,{expired:batch,retained:n-batch});if(i>warmup)times.cached.push(performance.now()-s);s=performance.now();d=serializeSvgPath(m);if(i>warmup)times.full.push(performance.now()-s);}
 assert.equal(p.d,d);
 const old=new Set(prior.chunks);
 if(i>warmup){commands.push(p.cache.chunks.reduce((sum,c)=>sum+(old.has(c)?0:c.count),0));chars.push(p.cache.characters);}
 cache=p.cache;
}
function stats(v){v.sort((a,b)=>a-b);return {p50:+v[Math.floor(v.length/2)].toFixed(3),p95:+v[Math.ceil(v.length*.95)-1].toFixed(3)};}
console.log(JSON.stringify({kind,n,batch,iterations,fullMs:stats(times.full),cachedMs:stats(times.cached),serializedCommands:{min:Math.min(...commands),max:Math.max(...commands)},retainedCoreCodeUnits:{min:Math.min(...chars),max:Math.max(...chars)},chunks:cache.chunks.length,exact:true}));
