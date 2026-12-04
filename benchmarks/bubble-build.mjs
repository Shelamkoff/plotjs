import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [arg='1000000',mode='dense',modulePath]=process.argv.slice(2),n=Number(arg);
if(!Number.isInteger(n)||n<100||n>1000000||!['dense','sparse','underflow'].includes(mode))throw Error('Usage: bubble-build.mjs <100..1000000> <dense|sparse|underflow> [compiled index.js path]');
const {ColumnarData,createChartEngine,buildScene}=await import(modulePath?pathToFileURL(resolve(modulePath)).href:new URL('../dist/index.js',import.meta.url).href);
const max=mode==='underflow'?Number.MAX_VALUE:30,radius=mode==='underflow'?1e-100:4;
const data=new ColumnarData({x:Float64Array.from({length:n},(_,i)=>i/n),y:Float64Array.from({length:n},(_,i)=>i%97===96?NaN:(i*17%1009)/1009),size:Float64Array.from({length:n},(_,i)=>mode==='dense'?i%31:i%10000===0?max:mode==='sparse'?0:Number.MIN_VALUE)});
const spec=width=>({width,height:500,xAxis:{domain:[0,1]},yAxis:{domain:[0,1]},hitTesting:true,series:[{id:'a',kind:'bubble',data,sizeDomainMax:max,style:{radius}}]});
let recorded;
const renderer={render(scene){recorded=scene;},destroy(){}};
const start=performance.now(),chart=createChartEngine(spec(1000),renderer),coldMs=performance.now()-start;
const warmup=n>=1000000?3:5,iterations=n>=1000000?7:15,times=[];
for(let i=0;i<warmup+iterations;i++){
 const start=performance.now();chart.update(spec(1000+(i+1)%2));
 if(i>=warmup)times.push(performance.now()-start);
}
times.sort((a,b)=>a-b);
const original=globalThis.Uint32Array,f64=globalThis.Float64Array,allocations=[],coordinateAllocations=[];
globalThis.Uint32Array=new Proxy(original,{construct(target,args){const result=Reflect.construct(target,args,target);allocations.push(result.byteLength);return result;}});
globalThis.Float64Array=new Proxy(f64,{construct(target,args){const result=Reflect.construct(target,args,target);coordinateAllocations.push(result.byteLength);return result;}});
try{chart.update(spec(1010));}finally{globalThis.Uint32Array=original;globalThis.Float64Array=f64;}
const actual=recorded;const fresh=buildScene({...spec(1010),hitTesting:false});assert.deepEqual(actual.marks,fresh.marks);
const c=fresh.marks[0]?.coordinates??[],plot=fresh.plot,q=[plot.x+plot.width*.42,plot.y+plot.height*.64,6];
let nearest=q[2],best=-1,out=0;
for(let i=0;i<n;i++){
 const size=data.sizeAt(i);
 if(data.yAt(i)===null||size===0)continue;
 const expectedRadius=radius*(Math.sqrt(size)/Math.sqrt(max));
 if(expectedRadius===0)continue;
 const x=c[out++],y=c[out++],r=c[out++];assert.equal(r,expectedRadius);
 if(x+r<plot.x||x-r>plot.x+plot.width||y+r<plot.y||y-r>plot.y+plot.height)continue;
 const d=Math.max(0,Math.hypot(q[0]-x,q[1]-y)-r);if(d<=nearest){nearest=d;best=i;}
}
assert.equal(out,c.length);
const hit=chart.hitTest(...q);if(best<0)assert.equal(hit,undefined);else{assert.equal(hit.source.pointIndex,best);assert.deepEqual(hit.source.point,data.at(best));assert.equal(hit.distance,nearest);}
chart.destroy();
console.log(JSON.stringify({n,mode,visible:c.length/3,coldMs:+coldMs.toFixed(4),updateMs:{p50:+times[Math.floor(times.length*.5)].toFixed(4),p95:+times[Math.ceil(times.length*.95)-1].toFixed(4)},uint32Bytes:allocations.reduce((a,b)=>a+b,0),maxUint32Bytes:Math.max(0,...allocations),allocations,coordinateBytes:coordinateAllocations.reduce((a,b)=>a+b,0),maxCoordinateBytes:Math.max(0,...coordinateAllocations),coordinateAllocations,geometryParity:true,queryOracle:true}));
