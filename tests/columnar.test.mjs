import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {ColumnarData,pointAt,buildScene,createHitIndex,replaceSeriesData,appendSeriesData,RingBuffer,createSourceData} from '../dist/index.js';
const rows=[{x:0,y:2,size:1},{x:1,y:null},{x:2,y:-3,size:4},{x:3,y:7,size:9}];
const columns=()=>new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN),size:Float64Array.from(rows,p=>p.size??NaN)});
const spec=(data,kind='line',extra={})=>({width:400,height:300,hitTesting:true,series:[{id:'a',kind,data}],...extra});
test('columnar copies inputs, preserves exact numbers, nulls and optional sizes',()=>{
 const x=new Float64Array([-0,Number.MAX_VALUE,Number.MIN_VALUE]),y=new Float64Array([NaN,-0,Number.MIN_VALUE]),size=new Float64Array([NaN,0,9]);
 const data=new ColumnarData({x,y,size});x.fill(10);y.fill(10);size.fill(10);
 assert.equal(data.length,3);assert.deepEqual([...data],[{x:-0,y:null},{x:Number.MAX_VALUE,y:-0,size:0},{x:Number.MIN_VALUE,y:Number.MIN_VALUE,size:9}]);
 assert.equal(data.at(-1),undefined);assert.equal(data.at(1.5),undefined);assert.equal(data.at(3),undefined);assert.equal(pointAt(rows,1),rows[1]);assert.deepEqual(pointAt(data,1),{x:Number.MAX_VALUE,y:-0,size:0});
 const p=data.at(1);p.x=0;assert.equal(data.at(1).x,Number.MAX_VALUE);assert.ok(Object.isFrozen(data));
 assert.deepEqual([...new ColumnarData({x:new Float64Array(),y:new Float64Array()})],[]);
});
test('invalid column shapes and infinity are rejected',()=>{
 const c=(x,y,size)=>new ColumnarData({x,y,...(size===undefined?{}:{size})});
 assert.throws(()=>c(new Float32Array(1),new Float64Array(1)),TypeError);
 assert.throws(()=>c(new Float64Array(1),new Float64Array(2)),RangeError);
 assert.throws(()=>c(new Float64Array(1),new Float64Array(1),new Float64Array(2)),RangeError);
 for(const [x,y,size] of [[NaN,0,0],[Infinity,0,0],[0,Infinity,0],[0,0,-Infinity]])assert.throws(()=>c(Float64Array.of(x),Float64Array.of(y),Float64Array.of(size)),RangeError);
});
test('row and column storage generate identical marks, axes and hit sources',()=>{
 for(const kind of ['line','step-line','area','scatter','bubble','bar'])for(const orientation of ['vertical','horizontal']){
  const extra={orientation,...(kind==='bar'?{barLayout:'stacked'}:{})};
  const a=buildScene(spec(rows,kind,extra)),b=buildScene(spec(columns(),kind,extra));
  assert.deepEqual(a.marks,b.marks);assert.deepEqual(a.xTicks,b.xTicks);assert.deepEqual(a.yTicks,b.yTicks);assert.deepEqual(a.hitTargets,b.hitTargets);
  for(const t of a.hitTargets){const {x,y}=t.geometry;assert.deepEqual(createHitIndex(a).hitTest(x,y),createHitIndex(b).hitTest(x,y));}
 }
});
test('columnar replacement and bounded mixed append retain row order and values',()=>{
 const original=spec(rows),c=columns();const replaced=replaceSeriesData(original,'a',c);assert.equal(replaced.series[0].data,c);
 const a=appendSeriesData(replaced,'a',[{x:4,y:3}],{maxPoints:2});assert.ok(a.series[0].data instanceof ColumnarData);assert.deepEqual([...a.series[0].data],[rows[3],{x:4,y:3}]);
 const b=appendSeriesData(original,'a',c,{maxPoints:5});assert.deepEqual([...b.series[0].data],[rows[3],...rows]);
 assert.equal(appendSeriesData(replaced,'a',[]),replaced);assert.deepEqual([...appendSeriesData(replaced,'a',[],{maxPoints:0}).series[0].data],[]);
});
test('columnar accessors reject invalid runtime indices and storage cannot be subclassed',()=>{
 const c=columns();for(const index of [-1,1.1,NaN,Infinity,'length',4]){assert.equal(c.at(index),undefined);assert.equal(c.xAt(index),undefined);assert.equal(c.yAt(index),undefined);assert.equal(c.sizeAt(index),undefined);}
 assert.throws(()=>new (class extends ColumnarData {})({x:Float64Array.of(0),y:Float64Array.of(1)}),TypeError);
 const a=new ColumnarData({x:Float64Array.of(1),y:Float64Array.of(NaN)});assert.equal(a.yAt(0),null);assert.equal(a.sizeAt(0),undefined);
});
test('seeded mixed row and column append preserves exactly the retained suffix',()=>{
 let seed=3391;const rng=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
 const gen=()=>Array.from({length:Math.floor(rng()*25)},()=>({x:Math.floor(rng()*100),y:rng()<.3?null:rng()*100,...(rng()<.5?{}:{size:rng()*8})}));
 const toCols=points=>new ColumnarData({x:Float64Array.from(points,p=>p.x),y:Float64Array.from(points,p=>p.y??NaN),size:Float64Array.from(points,p=>p.size??NaN)});
 for(let i=0;i<500;i++){
  const a=gen(),b=gen(),limit=Math.floor(rng()*50),left=i%2?toCols(a):a,right=i%2?b:toCols(b);
  assert.deepEqual([...appendSeriesData(spec(left),'a',right,{maxPoints:limit}).series[0].data],[...a,...b].slice(Math.max(0,a.length+b.length-limit)));
 }
 assert.throws(()=>appendSeriesData(spec(columns()),'a',[{x:0,y:NaN}]),/Invalid retained row/);
 assert.deepEqual([...appendSeriesData(spec(columns()),'a',[{x:0,y:NaN},{x:1,y:2}],{maxPoints:1}).series[0].data],[{x:1,y:2}]);
});
test('seeded grouped and stacked series, named axes, viewports and visibility agree across storage formats',()=>{
 let seed=9030;const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
 const toCols=points=>new ColumnarData({x:Float64Array.from(points,p=>p.x),y:Float64Array.from(points,p=>p.y??NaN),size:Float64Array.from(points,p=>p.size??NaN)});
 for(let trial=0;trial<100;trial++){
  const series=Array.from({length:3},(_,s)=>({id:String(s),kind:s===2?'line':'bar',...(s===2?{yAxis:'secondary'}:{}),data:Array.from({length:12},(_,x)=>({x,y:rand()<.25?null:Math.floor(rand()*20)-10}))}));
  const a={width:500,height:300,hitTesting:true,series,orientation:trial%2?'horizontal':'vertical',barLayout:trial%3?'grouped':'stacked',xAxis:{scale:'category',categories:Array.from({length:12},(_,i)=>'c'+i),viewport:[2,8]},yAxis:{domain:[-30,30]},yAxes:[{id:'secondary',domain:[-15,15],viewport:[-8,8]}],hiddenIds:trial%5===0?['0']:[]};
  const b={...a,series:series.map(s=>({...s,data:toCols(s.data)}))};
  const full=buildScene(a),column=buildScene(b);assert.deepEqual(column.marks,full.marks);assert.deepEqual(column.hitTargets,full.hitTargets);assert.deepEqual(column.navigation,full.navigation);assert.deepEqual(column.legend,full.legend);
 }
});

test('internal circular copy handles every wrap boundary and owns only selected rows',async()=>{
 const {copyColumnarWindow}=await import('../dist/data.js');
 const points=[{x:-0,y:null},{x:1,y:-0,size:0},{x:2,y:Number.MIN_VALUE,size:Number.MAX_VALUE},{x:3,y:-5}];
 const source={x:Float64Array.from(points,p=>p.x),y:Float64Array.from(points,p=>p.y??NaN),size:Float64Array.from(points,p=>p.size??NaN)};
 const snapshots=[];
 for(let start=0;start<points.length;start++)for(let length=0;length<=points.length;length++){
  const expected=Array.from({length},(_,i)=>points[(start+i)%points.length]);
  const data=copyColumnarWindow(source,start,length);assert.deepEqual([...data],expected);snapshots.push([data,expected]);
 }
 source.x.fill(99);source.y.fill(99);source.size.fill(99);
 for(const [data,expected] of snapshots)assert.deepEqual([...data],expected);
 const empty={x:new Float64Array(),y:new Float64Array()};assert.equal(copyColumnarWindow(empty,0,0).length,0);
 const noSize={x:Float64Array.of(1,2),y:Float64Array.of(NaN,3)};assert.deepEqual([...copyColumnarWindow(noSize,1,2)],[{x:2,y:3},{x:1,y:null}]);
 for(const [start,length] of [[-1,1],[2,1],[.5,1],[0,-1],[0,3],[0,1.5],[NaN,0],[0,Infinity]])assert.throws(()=>copyColumnarWindow(noSize,start,length),RangeError);
 assert.throws(()=>copyColumnarWindow({x:Float64Array.of(1,2),y:Float64Array.of(0)},0,1),RangeError);
 assert.throws(()=>copyColumnarWindow({x:Float64Array.of(1,2),y:Float64Array.of(0,Infinity)},1,1),RangeError);
});
test('ordinary column constructors never inspect private copy descriptors on user records',()=>{
 const source={x:Float64Array.of(1,2),y:Float64Array.of(3,4)};
 const proxy=new Proxy(source,{get(target,key){if(typeof key==='symbol')throw Error('unexpected property');return Reflect.get(target,key);}});
 assert.deepEqual([...new ColumnarData(proxy)],[{x:1,y:3},{x:2,y:4}]);
});

test('ordinary column constructors and arbitrary circular copies cannot opt out of numeric validation',async()=>{
 const {copyColumnarWindow,columnarSummary}=await import('../dist/data.js');
 const valid=new ColumnarData({x:Float64Array.of(1),y:Float64Array.of(2)});
 const summary=columnarSummary(valid);
 for(const [x,y,size] of [[NaN,0,0],[Infinity,0,0],[0,Infinity,0],[0,0,-Infinity]]){
  const source={x:Float64Array.of(x),y:Float64Array.of(y),size:Float64Array.of(size),validated:true};
  assert.throws(()=>new ColumnarData(source),/Invalid numeric column value/);
  assert.throws(()=>copyColumnarWindow(source,0,1,summary),/Invalid numeric column value/);
 }
 // The ordinary circular copy only validates the selected window,
 // not discarded borrowed storage. It never trusts a provided summary.
 const source={x:Float64Array.of(Infinity,-0),y:Float64Array.of(Infinity,NaN)};
 assert.deepEqual([...copyColumnarWindow(source,1,1)],[{x:-0,y:null}]);
 assert.throws(()=>copyColumnarWindow(source,1,2,summary),RangeError);
});

test('columnar copies precisely the supplied offset views and remains usable after caller buffers are detached',()=>{
 const storage=Float64Array.of(91,-0,2,3,92,93,NaN,-0,Number.MIN_VALUE,94,95,NaN,Number.MAX_VALUE,-0,96);
 const x=storage.subarray(1,4),y=storage.subarray(6,9),size=storage.subarray(11,14);
 const expected=[{x:-0,y:null},{x:2,y:-0,size:Number.MAX_VALUE},{x:3,y:Number.MIN_VALUE,size:-0}];
 const data=new ColumnarData({x,y,size});
 assert.deepEqual([...data],expected);
 storage.fill(7);
 assert.deepEqual([...data],expected);
 structuredClone(storage.buffer,{transfer:[storage.buffer]});
 assert.equal(storage.byteLength,0);
 assert.deepEqual([...data],expected);
 for(const [i,p] of expected.entries()){
  assert.equal(data.xAt(i),p.x);assert.equal(data.yAt(i),p.y);assert.equal(data.sizeAt(i),p.size);
  const first=data.at(i),second=data.at(i);
  assert.notEqual(first,second);
  first.x=123;first.y=456;first.size=789;
  assert.deepEqual(second,p);assert.deepEqual(data.at(i),p);
 }
});

test('genuine Float64Array columns from another runtime realm retain their exact owned data',()=>{
 const foreign=runInNewContext(`({
  x:Float64Array.of(-0,2,4,6),y:Float64Array.of(2,NaN,1,-0),
  size:Float64Array.of(3,NaN,2,5),
  Float64Array,Float32Array,Uint32Array,ordinary:[1,2,3,4],
  View:class extends Float64Array {}
 })`);
 const expected=[{x:-0,y:2,size:3},{x:2,y:null},{x:4,y:1,size:2},{x:6,y:-0,size:5}];
 assert.ok(ArrayBuffer.isView(foreign.x));
 assert.equal(foreign.x instanceof Float64Array,false);
 const data=new ColumnarData({x:foreign.x,y:foreign.y,size:foreign.size});
 const mix=new ColumnarData({x:new Float64Array(foreign.x),y:foreign.y,size:new foreign.View(foreign.size)});
 const noSize=new ColumnarData({x:foreign.x,y:new Float64Array(foreign.y)});
 foreign.x.fill(99);foreign.y.fill(99);foreign.size.fill(99);
 assert.deepEqual([...data],expected);assert.deepEqual([...mix],expected);
 assert.deepEqual([...noSize],expected.map(({x,y})=>({x,y})));
 for(const storage of ['contiguous','segmented']){
  const ring=new RingBuffer(3,{snapshotStorage:storage});
  ring.appendMany(data);
  const snapshot=ring.snapshot();
  ring.append({x:8,y:5});
  assert.deepEqual([...snapshot],expected.slice(1));
  assert.deepEqual([...ring.snapshot()],[...expected.slice(2),{x:8,y:5}]);
 }
 const full=buildScene(spec(data,'scatter')),rowScene=buildScene(spec(expected,'scatter'));
 assert.deepEqual(full.marks,rowScene.marks);assert.deepEqual(full.hitTargets,rowScene.hitTargets);
 assert.deepEqual(full.navigation,rowScene.navigation);
 const source=createSourceData(spec(data,'scatter'));
 assert.deepEqual(source.at(2).point,expected[2]);
});

test('column kind validation is the same for local and foreign ordinary data',()=>{
 const foreign=runInNewContext(`({good:Float64Array.of(1,2),bad:[Float32Array.of(1,2),Uint32Array.of(1,2),[1,2]],invalid:Float64Array.of(Infinity,2)})`);
 const good=Float64Array.of(1,2);
 for(const wrong of foreign.bad)for(const key of ['x','y','size']){
  assert.throws(()=>new ColumnarData({x:good,y:foreign.good,[key]:wrong}),TypeError);
 }
 for(const key of ['x','y','size']){
  assert.throws(()=>new ColumnarData({x:good,y:foreign.good,[key]:foreign.invalid}),RangeError);
 }
 assert.throws(()=>new ColumnarData({x:foreign.good,y:Float64Array.of(1)}),RangeError);
 assert.deepEqual([...new ColumnarData({x:new (class extends Float64Array {})([1]),y:Float64Array.of(2)})],[{x:1,y:2}]);
});
