import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,buildScene,createChartEngine} from '../dist/index.js';
const columns=rows=>new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN)});
const spec=(data,kind='line',extra={})=>({width:500,height:300,hitTesting:true,series:[{id:'a',kind,data,...(['line','area','step-line'].includes(kind)?{viewportCulling:true}:{})}],...extra});
function equivalent(a,b){
 assert.deepEqual(a.marks,b.marks);assert.deepEqual(a.hitTargets,b.hitTargets);assert.deepEqual(a.navigation,b.navigation);
 assert.deepEqual(a.xTicks,b.xTicks);assert.deepEqual(a.yTicks,b.yTicks);assert.deepEqual(a.legend,b.legend);
}
test('warm columnar summaries avoid rescanning offscreen rows and match fresh row geometry',()=>{
 const rows=Array.from({length:20000},(_,x)=>({x,y:x%100===0?null:x%29-14}));
 const data=columns(rows),options={xAxis:{viewport:[1000,1010]}};
 const chart=spec(data,'line',options);equivalent(buildScene(chart),buildScene(spec(rows,'line',options)));
 // Instrument the existing scalar accessors without changing their results.
 const originalX=ColumnarData.prototype.xAt,originalY=ColumnarData.prototype.yAt;
 let calls=0;
 try {
  ColumnarData.prototype.xAt=function(i){calls++;return originalX.call(this,i);};
  ColumnarData.prototype.yAt=function(i){calls++;return originalY.call(this,i);};
  const next={xAxis:{viewport:[1100,1110]}};
  equivalent(buildScene(spec(data,'line',next)),buildScene(spec(rows,'line',next)));
  assert.ok(calls<5000,`warm traversal made ${calls} scalar calls`);
 } finally {ColumnarData.prototype.xAt=originalX;ColumnarData.prototype.yAt=originalY;}
});
test('cache retains original signs of zero, missing X rows, extreme bounds and defaults',()=>{
 for(const rows of [[],[{x:-0,y:null},{x:0,y:-0},{x:3,y:4}], [{x:0,y:0},{x:-0,y:-0},{x:2,y:5}], [{x:-3,y:-5},{x:0,y:0},{x:-0,y:-0}], [{x:1,y:null},{x:5,y:null}], [{x:-Number.MAX_VALUE,y:-Number.MIN_VALUE},{x:Number.MAX_VALUE,y:Number.MIN_VALUE}]]){
  const data=columns(rows);for(const axes of [{},{xAxis:{scale:'time'},yAxis:{scale:'time'}}]){
   if(axes.xAxis&&rows.some(p=>Math.abs(p.x)>8.64e15||p.y!==null&&!Number.isInteger(p.y)))continue;
   const expected=buildScene(spec(rows,'line',axes));equivalent(buildScene(spec(data,'line',axes)),expected);equivalent(buildScene(spec(data,'line',axes)),expected);
  }
 }
});
test('warm cache must validate interior fractional values and changed axis options',()=>{
 const rows=[{x:0,y:1},{x:1.5,y:2.5},{x:3,y:4}],data=columns(rows);buildScene(spec(data));
 for(const axes of [{xAxis:{scale:'category',categories:['a','b','c','d']}},{xAxis:{scale:'time'}},{yAxis:{scale:'time'}},{yAxis:{domain:[1,3]}},{xAxis:{scale:'log'}}]){
  assert.throws(()=>buildScene(spec(data,'line',axes)),RangeError);assert.throws(()=>buildScene(spec(rows,'line',axes)),RangeError);
 }
 const missing=columns([{x:0,y:1},{x:1.5,y:null},{x:3,y:2}]);buildScene(spec(missing));assert.throws(()=>buildScene(spec(missing,'line',{xAxis:{scale:'time'}})),RangeError);
 const far=columns([{x:1,y:0},{x:8.64e15+1,y:2}]);buildScene(spec(far));assert.throws(()=>buildScene(spec(far,'line',{xAxis:{scale:'time'}})),RangeError);
});
test('area still validates the entire run after a different chart has warmed the cache',()=>{
 const rows=[{x:0,y:2},{x:20,y:3},{x:10,y:2},{x:100,y:null},{x:100,y:1},{x:110,y:2}],data=columns(rows),axes={xAxis:{viewport:[100,110]}};
 for(const kind of ['line','step-line'])equivalent(buildScene(spec(data,kind,axes)),buildScene(spec(rows,kind,axes)));
 assert.throws(()=>buildScene(spec(data,'area',axes)),/nondecreasing/);
});
test('more than the run-cache limit falls back without dropping gaps or hits',()=>{
 const rows=Array.from({length:32771},(_,x)=>({x,y:x%2?null:1})),data=columns(rows);
 const axes={xAxis:{viewport:[10,14]}};const expected=buildScene(spec(rows,'line',axes));
 equivalent(buildScene(spec(data,'line',axes)),expected);equivalent(buildScene(spec(data,'line',axes)),expected);
});
test('mutable arrays including shallow-frozen arrays never reuse stale summaries',()=>{
 const rows=Object.freeze([{x:0,y:2},{x:2,y:4}]);let scene;
 const chart=createChartEngine(spec(rows),{render(s){scene=s;},destroy(){}});assert.deepEqual(scene.yScale.domain,[2,4]);
 rows[0].y=-3;chart.update(spec(rows));assert.deepEqual(scene.yScale.domain,[-3,4]);assert.equal(scene.hitTargets[0].source.point.y,-3);chart.destroy();
});
test('seeded repeated column scenes agree with row scenes across scale types and named axes',()=>{
 let seed=21771;const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
 for(let trial=0;trial<150;trial++){
  const kind=['linear','log','time','category'][trial%4],orientation=trial%2?'horizontal':'vertical';
  const xOf=i=>kind==='time'?1_700_000_000_000+1000*i:kind==='log'?i+1:i;
  const row=Array.from({length:50},(_,i)=>({x:xOf(i),y:rand()<.16?null:Math.floor(rand()*100)-50}));
  const other=row.map(p=>({x:p.x,y:p.y===null?null:Math.abs(p.y)+1}));
  const series=[{id:'a',kind:['line','area','step-line'][trial%3],viewportCulling:true,data:row},{id:'b',kind:'line',viewportCulling:true,yAxis:'secondary',data:other}];
  const cs=series.map(s=>({...s,data:columns(s.data)}));
  for(let update=0;update<3;update++){
   const start=5+update*10,end=start+9;
   const xAxis=kind==='category'?{scale:'category',categories:Array.from({length:50},(_,i)=>`c${i}`),viewport:[start,end]}:{scale:kind,viewport:[xOf(start),xOf(end)]};
   const options={width:500,height:300,hitTesting:true,orientation,xAxis,yAxes:[{id:'secondary',scale:'log'}],hiddenIds:update===2?['b']:[]};
   equivalent(buildScene({...options,series:cs}),buildScene({...options,series}));
  }
 }
});
test('column cache leaves full-data sampling and unsampled geometry unchanged',()=>{
 const row=Array.from({length:100},(_,i)=>({x:i===14?7:i,y:i%19===0?null:i%11-5})),data=columns(row);
 for(const kind of ['line','step-line','scatter']){
  const series={id:'a',kind,viewportCulling:false,data:row};
  for(const sampling of kind==='line'?[undefined,{algorithm:'min-max',maxPointsPerSegment:8},{algorithm:'lttb',maxPointsPerSegment:6}]:[undefined]){
   const s={...series,...(sampling?{sampling}:{})};const opts={width:400,height:300,hitTesting:true};
   const a=buildScene({...opts,series:[s]});const b={...opts,series:[{...s,data}]};equivalent(buildScene(b),a);equivalent(buildScene(b),a);
  }
 }
});
