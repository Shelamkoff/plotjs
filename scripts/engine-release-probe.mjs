import assert from 'node:assert/strict';
import {ColumnarData,createChartEngine,createRadialChartEngine,createRegistry} from '../dist/index.js';
if(typeof globalThis.gc!=='function')throw Error('Run with --expose-gc');
const handles=[],references=[];
function addReference(name,object){references.push({name,ref:new WeakRef(object)});}
function scenario(radial,fail){
 const prefix=(radial?'radial':'cartesian')+(fail?'-failure':'-success');
 const payload={buffer:new Float64Array(100000)};
 const renderer={payload,render(){},destroy(){if(fail)throw Error('device cleanup');}};
 const registry=createRegistry();
 const source=new ColumnarData({x:Float64Array.of(0,1),y:Float64Array.of(0,1)});
 const spec=radial?{width:400,height:300,kind:'pie',data:[{id:'a',value:1}]}:{width:400,height:300,series:[{id:'a',kind:'line',data:source}],hitTesting:true};
 const chart=radial?createRadialChartEngine(spec,renderer):createChartEngine(spec,renderer,registry);
 if(!radial)chart.hitTest(100,100,6);
 addReference(prefix+' renderer',renderer);addReference(prefix+' payload',payload);
 addReference(prefix+' spec',spec);
 if(!radial){addReference(prefix+' registry',registry);addReference(prefix+' source',source);}
 if(fail)chart.on('destroy',()=>{throw Error('observer');});
 if(fail)assert.throws(()=>chart.destroy(),AggregateError);else chart.destroy();
 chart.destroy();handles.push(chart);
}
for(const radial of [false,true])for(const fail of [false,true])scenario(radial,fail);
// No deref calls during collection; WeakRef keeps a target alive for the
// current job. Force collections across event-loop turns in isolated V8.
for(let i=0;i<12;i++){
 await new Promise(resolve=>setImmediate(resolve));
 globalThis.gc();
}
await new Promise(resolve=>setImmediate(resolve));
const retained=references.filter(({ref})=>ref.deref()!==undefined).map(({name})=>name);
for(const chart of handles)assert.throws(()=>chart.getFrame(),/destroyed/);
console.log(JSON.stringify({retainedHandles:handles.length,tracked:references.length,retained,allCollected:retained.length===0}));
assert.deepEqual(retained,[]);
