import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const [arg='1000000',mode='gaps',modulePath]=process.argv.slice(2),n=Number(arg);
if(!Number.isInteger(n)||n<100||n>1000000||!['gaps','dense','continuous'].includes(mode))throw Error('Usage: bubble-memory.mjs <100..1000000> <gaps|dense|continuous> [compiled index.js path]');
if(!globalThis.gc)throw Error('Run with --expose-gc');
const {RingBuffer,ColumnarData,createChartEngine}=await import(modulePath?pathToFileURL(resolve(modulePath)).href:new URL('../dist/index.js',import.meta.url).href);
const ring=new RingBuffer(n),row=i=>mode==='dense'?{x:.5,y:.5,size:30}:{x:(i%1009)/1009,y:mode==='gaps'&&i%1001===0?null:(i*17%1013)/1013,size:mode==='gaps'&&i%1001===0?-1:i%31};
ring.appendMany(new ColumnarData({x:Float64Array.from({length:n},(_,i)=>row(i).x),y:Float64Array.from({length:n},(_,i)=>row(i).y??NaN),size:Float64Array.from({length:n},(_,i)=>row(i).size)}));
const spec=data=>({width:1000,height:500,xAxis:{domain:[0,1]},yAxis:{domain:[0,1]},hitTesting:true,series:[{id:'a',kind:'bubble',sizeDomainMax:30,data}]});
let recorded,data=ring.snapshot(),chart=createChartEngine(spec(data),{render(scene){recorded=scene;},destroy(){recorded=undefined;}});
const p=chart.getFrame().plot,q=[p.x+p.width*.5,p.y+p.height*.5,6];
chart.hitTest(...q);
const refs={sources:[],scenes:[],coordinates:[]};
function update(i){
 refs.sources.push(new WeakRef(data));refs.scenes.push(new WeakRef(recorded));refs.coordinates.push(new WeakRef(recorded.marks[0].coordinates));
 ring.appendMany(Array.from({length:100},(_,j)=>row(n+i*100+j)));data=ring.snapshot();chart.update(spec(data));chart.hitTest(...q);
}
// No local strong scene/geometry reference spans the GC checkpoints.
async function collect(){for(let i=0;i<5;i++){await new Promise(resolve=>setImmediate(resolve));globalThis.gc();}await new Promise(resolve=>setImmediate(resolve));}
function memory(){const m=process.memoryUsage();return {heapMiB:+(m.heapUsed/2**20).toFixed(2),arrayBufferMiB:+(m.arrayBuffers/2**20).toFixed(2),rssMiB:+(m.rss/2**20).toFixed(2)};}
function survivors(){return Object.fromEntries(Object.entries(refs).map(([k,v])=>[k,v.flatMap((r,i)=>r.deref()===undefined?[]:[i])]));}
const checkpoints=[];
for(let i=0;i<20;i++){update(i);if(i%5===4){await collect();checkpoints.push({frame:i+1,...memory(),previous:survivors()});}}
const hit=chart.hitTest(...q);if(hit){assert.deepEqual(hit.source.point,data.at(hit.source.pointIndex));assert.ok(hit.distance<=q[2]);}
chart.destroy();chart=undefined;data=undefined;
await collect();console.log(JSON.stringify({n,mode,checkpoints,afterDestroy:memory(),previousAfterDestroy:survivors()}));
