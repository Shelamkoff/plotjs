import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {createHash} from 'node:crypto';
import {serializeSvgPath} from '../dist/svg-path.js';
if(typeof globalThis.gc!=='function')throw Error('Use node --expose-gc');
const kind=process.argv[2]??'circles',n=Number(process.argv[3]??200000);
if(!['polyline','polygon','dots','circles'].includes(kind)||!Number.isInteger(n)||n<1024||n>500000)throw Error('Usage: svg-serialization-memory.mjs <polyline|polygon|dots|circles> <1024..500000>');
const stride=kind==='circles'?3:2,c=new Float64Array(n*stride);
for(let i=0;i<n;i++){
 const j=i*stride;
 c[j]=i*.00317;c[j+1]=Math.sin(i*.13)*100+200;
 if(stride===3)c[j+2]=Math.sqrt(1+i%30)*.57;
}
const mark={type:kind,coordinates:c,color:'red',...(kind==='dots'?{radius:2.3}:kind==='polyline'?{lineWidth:1}:{})};
globalThis.gc();
const before=process.memoryUsage(),rssBefore=process.resourceUsage().maxRSS;
const start=performance.now(),d=serializeSvgPath(mark),elapsed=performance.now()-start;
const after=process.memoryUsage(),rssAfter=process.resourceUsage().maxRSS;
assert.ok(d.length>0&&d.startsWith('M'));
const digest=createHash('sha256').update(d).digest('hex');
const join=Array.prototype.join,staged=[];
globalThis.gc();
Array.prototype.join=function(separator){
 if(separator===''&&typeof this[0]==='string')staged.push(this.length);
 return join.call(this,separator);
};
let instrumented;
try{instrumented=serializeSvgPath(mark);}finally{Array.prototype.join=join;}
assert.equal(instrumented,d);
assert.ok(staged.length>0);
console.log(JSON.stringify({kind,n,characters:d.length,sha256:digest,ms:+elapsed.toFixed(3),heapDeltaAfterCall:after.heapUsed-before.heapUsed,rssHighWaterKiB:rssAfter,rssHighWaterBeforeKiB:rssBefore,largestJoinInput:Math.max(...staged),joinCalls:staged.length,exact:true}));
