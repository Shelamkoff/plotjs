import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {ColumnarData,prepareViewportLayout,previewChartLayout} from '../dist/index.js';

const [size='1000000',mode='stacked']=process.argv.slice(2),n=Number(size);
if(!Number.isInteger(n)||n<256||n>1000000||!['rows','columns','stacked'].includes(mode))throw Error('Usage: viewport-layout.mjs <256..1000000> <rows|columns|stacked>');
const value=(i,series)=>i%97===96?null:((i*17+series*11)%1009-504)/504;
const column=series=>new ColumnarData({x:Float64Array.from({length:n},(_,i)=>i),y:Float64Array.from({length:n},(_,i)=>value(i,series)??NaN)});
const data=mode==='rows'?[Array.from({length:n},(_,i)=>({x:i,y:value(i,0)}))]:mode==='columns'?[column(0)]:[column(0),column(1)];
const spec={width:1000,height:550,hitTesting:true,barLayout:mode==='stacked'?'stacked':'overlay',
 xAxis:{domain:[0,n-1],ticks:7,tickMode:'nice',format:v=>v>n*.8?'Long date '+v:'X'+v},
 yAxis:{ticks:7,format:v=>'Y'+v.toFixed(3)},yAxes:[{id:'alt',domain:[1,1000],scale:'log',ticks:7,format:v=>'Log '+v.toPrecision(3)}],
 axisLabelLayout:{autoInsets:true,autoAxisSpacing:true,avoidCornerCollisions:true,minGap:6,
  measure:label=>({width:8*label.length,height:label.startsWith('Long')?30:16})},
 series:data.map((d,i)=>({id:String(i),kind:mode==='stacked'?'bar':'line',data:d,style:{barWidth:1}}))};
const windows=Array.from({length:6},(_,i)=>Object.freeze([Math.floor((n-1)*(.05+i*.07)),Math.ceil((n-1)*(.96-i*.08))]));
const candidateSpecs=windows.map(viewport=>({...spec,xAxis:{...spec.xAxis,viewport}}));
function direct(){
 const results=[],times=[];
 for(const candidate of candidateSpecs){const start=performance.now();results.push(previewChartLayout(candidate));times.push(performance.now()-start);}
 return {results,first:times[0],total:times.reduce((a,b)=>a+b,0)};
}
function prepared(){
 const start=performance.now(),session=prepareViewportLayout(spec),prep=performance.now()-start,results=[],times=[];
 for(const viewport of windows){const start=performance.now();results.push(session.preview(viewport));times.push(performance.now()-start);}
 const total=times.reduce((a,b)=>a+b,0);
 return {results,prep,first:times[0],total,includingPreparation:prep+total};
}
const warmup=2,samples=5,records=[];
for(let i=0;i<warmup+samples;i++){
 // Alternate order. Do not time equality checking, input creation or
 // explicit GC; natural GC occurring during a timed operation is included.
 globalThis.gc?.();
 let a,b;
 if(i%2===0){a=direct();b=prepared();}else{b=prepared();a=direct();}
 assert.deepEqual(b.results,a.results,'prepared projection parity');
 if(i>=warmup)records.push({directOne:a.first,directSix:a.total,prepare:b.prep,preparedOne:b.first,preparedSix:b.total,
  preparedOneWithSetup:b.prep+b.first,preparedSixWithSetup:b.includingPreparation,sixSpeedup:a.total/b.includingPreparation});
}
function stats(key){
 const sorted=records.map(r=>r[key]).sort((a,b)=>a-b);
 return {p50:+sorted[Math.floor(sorted.length/2)].toFixed(4),p95:+sorted[Math.ceil(sorted.length*.95)-1].toFixed(4)};
}
const report=Object.fromEntries(Object.keys(records[0]).map(key=>[key,stats(key)]));
console.log('PLOTJS_LAYOUT_BENCH '+JSON.stringify({node:process.version,n,series:data.length,sourceRows:n*data.length,mode,windows:windows.length,warmup,samples,
 gcBeforePair:typeof globalThis.gc==='function',layoutParity:true,...report}));
