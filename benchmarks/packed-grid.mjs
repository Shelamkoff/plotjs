import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [mode='dense',arg='100000',modulePath]=process.argv.slice(2),n=Number(arg);
if(!['dense','spread','bars','nonzero'].includes(mode)||!Number.isInteger(n)||n<1||n>1000000)throw Error('Usage: packed-grid.mjs <dense|spread|bars|nonzero> <count up to 1000000> [compiled index.js path]');
const {ColumnarData,createChartEngine}=await import(modulePath?pathToFileURL(resolve(modulePath)).href:new URL('../dist/index.js',import.meta.url).href);
const spread=mode==='spread'||mode==='bars';
const x=Float64Array.from({length:n},(_,i)=>spread?i/n:.5);
const y=Float64Array.from({length:n},(_,i)=>spread?((i*17%1009)/1009):.5);
const data=new ColumnarData({x,y});
const spec={width:1000,height:500,xAxis:{domain:[0,1]},yAxis:{domain:[0,1]},hitTesting:true,series:[{id:'a',kind:mode==='bars'?'bar':mode==='nonzero'?'line':'scatter',data,style:{radius:3,barWidth:1}}]};
const renderer={render(){},destroy(){}};
function gc(){globalThis.gc?.();globalThis.gc?.();}
function mem(){const m=process.memoryUsage();return {heapMiB:+(m.heapUsed/2**20).toFixed(2),arrayBufferMiB:+(m.arrayBuffers/2**20).toFixed(2)};}
function stats(a){a.sort((x,y)=>x-y);return {p50:+a[Math.floor(a.length*.5)].toFixed(4),p95:+a[Math.ceil(a.length*.95)-1].toFixed(4)};}
const chart=createChartEngine(spec,renderer),p=chart.getFrame().plot;
const cx=p.x+p.width/2,cy=p.y+p.height/2;
const q=mode==='nonzero'?[cx+(n===1?4:1),cy,6]:[cx,cy,6];
gc();const before=mem();
const start=performance.now(),first=chart.hitTest(...q),firstMs=performance.now()-start;
if(!spread){assert.equal(first.source.pointIndex,n-1);assert.equal(first.distance,mode==='nonzero'?1:0);}
gc();const retained=mem();
const times=[],iterations=mode==='nonzero'?30:300;
for(let i=0;i<iterations+20;i++){
 const query=spread?[p.x+p.width*((i*31%997)/997),p.y+p.height*((i*17%991)/991),6]:q;
 const t=performance.now(),hit=chart.hitTest(...query),elapsed=performance.now()-t;
 if(i>=20)times.push(elapsed);
 if(!spread)assert.deepEqual(hit,first);
 else if(hit){assert.deepEqual(hit.source.point,data.at(hit.source.pointIndex));assert.ok(hit.distance<=query[2]);}
}
chart.destroy();
console.log(JSON.stringify({mode,n,firstMs:+firstMs.toFixed(3),warmMs:stats(times),before,retained,iterations}));
