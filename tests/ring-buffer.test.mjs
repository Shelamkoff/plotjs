import test from 'node:test';
import assert from 'node:assert/strict';
import * as api from '../dist/index.js';
const {ColumnarData,buildScene,replaceSeriesData}=api;
const ring=capacity=>new api.RingBuffer(capacity);
const columns=rows=>new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN),size:Float64Array.from(rows,p=>p.size??NaN)});
const row=x=>({x,y:x*2});
test('ring capacity, logical positions and clearing',()=>{
 for(const c of [0,-1,1.5,NaN,Infinity,2**32,'5'])assert.throws(()=>ring(c),RangeError);
 const b=ring(3);assert.equal(b.capacity,3);assert.equal(b.length,0);assert.equal(b.at(0),undefined);
 for(let x=0;x<8;x++)b.append(row(x));
 assert.equal(b.length,3);assert.deepEqual([...b.snapshot()],[row(5),row(6),row(7)]);
 assert.deepEqual(b.at(0),row(5));assert.deepEqual(b.at(2),row(7));
 for(const i of [-1,3,1.1,NaN,Infinity,'0'])assert.equal(b.at(i),undefined);
 b.clear();assert.equal(b.length,0);assert.equal(b.capacity,3);assert.deepEqual([...b.snapshot()],[]);
 b.append(row(42));assert.deepEqual([...b.snapshot()],[row(42)]);
});
test('owned exact binary64 rows and stable immutable snapshots',()=>{
 const b=ring(2),p={x:-0,y:null,size:Number.MIN_VALUE};b.append(p);p.x=22;p.y=33;p.size=44;
 const first=b.snapshot();assert.equal(first,b.snapshot());assert.deepEqual([...first],[{x:-0,y:null,size:Number.MIN_VALUE}]);
 const r=b.at(0);r.x=100;assert.deepEqual(b.at(0),first.at(0));
 b.append({x:Number.MAX_VALUE,y:-0});const second=b.snapshot();assert.notEqual(first,second);
 b.append({x:Number.MIN_VALUE,y:Number.MAX_VALUE,size:0});b.clear();
 assert.deepEqual([...second],[{x:-0,y:null,size:Number.MIN_VALUE},{x:Number.MAX_VALUE,y:-0}]);assert.deepEqual([...first],[{x:-0,y:null,size:Number.MIN_VALUE}]);
 assert.ok(second instanceof ColumnarData);
});
test('batch appends preserve order for both storage types and capacity one',()=>{
 for(const cap of [1,3,8]){
  const b=ring(cap);b.appendMany([row(0),row(1)]);b.appendMany(columns([row(2),{x:3,y:null,size:0},row(4),row(5)]));
  assert.deepEqual([...b.snapshot()],[row(0),row(1),row(2),{x:3,y:null,size:0},row(4),row(5)].slice(-cap));
  const previous=b.snapshot();b.appendMany([]);b.appendMany(columns([]));assert.equal(b.snapshot(),previous);
  b.appendMany(Array.from({length:20},(_,i)=>row(10+i)));assert.deepEqual([...b.snapshot()],Array.from({length:cap},(_,i)=>row(30-cap+i)));
 }
});
test('invalid points and batches preserve live rows and published snapshots, even in discarded prefix',()=>{
 const invalid=[null,undefined,{}, {x:NaN,y:0},{x:Infinity,y:null},{x:1,y:NaN},{x:1,y:Infinity},{x:1,y:undefined},{x:1,y:2,size:NaN},{x:1,y:2,size:null},{x:'1',y:2}];
 for(const snapshotStorage of ['contiguous','segmented']){
  const b=new api.RingBuffer(2,{snapshotStorage});b.appendMany([row(1),row(2)]);const before=b.snapshot(),expected=[row(1),row(2)];
  const unchanged=()=>{
   assert.equal(b.length,2);assert.deepEqual([b.at(0),b.at(1)],expected);assert.equal(b.at(2),undefined);
   assert.equal(b.snapshot(),before);assert.deepEqual([...before],expected);
  };
  for(const p of invalid){
   const type=p==null?TypeError:RangeError;
   assert.throws(()=>b.append(p),type);unchanged();
   assert.throws(()=>b.appendMany([p,row(4),row(5)]),type);unchanged();
   assert.throws(()=>b.appendMany([row(3),p]),type);unchanged();
  }
  assert.throws(()=>b.appendMany({length:1,0:row(2)}),TypeError);unchanged();
  assert.throws(()=>b.appendMany(Array(1)),TypeError);unchanged();
  const sourceError=new Error('source failed');let observed;
  const getter={get x(){observed=[b.at(0),b.at(1)];throw sourceError;},y:1};
  assert.throws(()=>b.appendMany([row(3),getter]),error=>error===sourceError);
  assert.deepEqual(observed,expected);unchanged();
  b.append(row(9));assert.deepEqual([...b.snapshot()],[row(2),row(9)]);assert.deepEqual([...before],expected);
 }
});
test('reentrant mutations reject without partial publication; reads see old state',()=>{
 const b=ring(3);b.append(row(0));const before=b.snapshot();
 for(const mutate of [()=>b.append(row(2)),()=>b.appendMany([row(2)]),()=>b.clear()]){
  assert.throws(()=>b.appendMany([row(1),{get x(){mutate();return 5;},y:7}]),/busy/);assert.equal(b.snapshot(),before);
 }
 b.appendMany([row(1),{get x(){assert.equal(b.snapshot(),before);assert.equal(b.length,1);return 2;},y:4}]);assert.deepEqual([...b.snapshot()],[row(0),row(1),row(2)]);
});
test('seeded FIFO oracle including missing data, wraparound, snapshots and clears',()=>{
 let seed=81221;const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
 for(const cap of [1,2,7,31,128]){
  const b=ring(cap);let oracle=[],saved=[];
  for(let i=0;i<500;i++){
   if(rand()<.08){b.clear();oracle=[];}else{
    const n=rand()<.4?1:Math.floor(rand()*cap*3);
    const rows=Array.from({length:n},()=>({x:rand()<.05?-0:Math.floor(rand()*100),y:rand()<.2?null:rand()*8-4,...(rand()<.5?{}:{size:rand()*10})}));
    if(n===1&&rand()<.5)b.append(rows[0]);else b.appendMany(rand()<.5?rows:columns(rows));
    oracle=oracle.concat(rows).slice(-cap);
   }
   assert.equal(b.length,oracle.length);assert.deepEqual([...b.snapshot()],oracle);
   if(i%100===0)saved.push([b.snapshot(),oracle.slice()]);
   for(const [snap,expected] of saved)assert.deepEqual([...snap],expected);
  }
 }
});
test('published snapshots produce identical charts and original hit sources',()=>{
 const b=ring(4);b.appendMany([{x:0,y:0}, {x:1,y:2,size:1},{x:2,y:null},{x:3,y:6,size:3},{x:4,y:8,size:4}]);
 const snapshot=b.snapshot(),rows=[...snapshot];
 for(const kind of ['line','step-line','area','scatter','bubble','bar'])for(const orientation of ['vertical','horizontal']){
  const spec={width:500,height:300,orientation,hitTesting:true,series:[{id:'a',kind,data:rows}]};
  const actual=buildScene(replaceSeriesData(spec,'a',snapshot)),expected=buildScene(spec);
  assert.deepEqual(actual.marks,expected.marks);assert.deepEqual(actual.hitTargets,expected.hitTargets);assert.deepEqual(actual.navigation,expected.navigation);
 }
 b.append(row(5));assert.deepEqual([...snapshot],rows);
});
test('no-op clear, immutable capacity, and exactly-once property reads',()=>{
 const b=ring(2),empty=b.snapshot();b.clear();assert.equal(b.snapshot(),empty);
 assert.throws(()=>new (class extends api.RingBuffer {})(2),TypeError);
 assert.throws(()=>{b.capacity=3;},TypeError);
 let x=0,y=0,size=0;const p={get x(){return ++x;},get y(){return ++y;},get size(){return ++size;}};
 b.append(p);b.appendMany([p]);assert.deepEqual([...b.snapshot()],[{x:1,y:1,size:1},{x:2,y:2,size:2}]);
 for(const length of [-1,1.5,NaN,Infinity,2**32,'2']){
  const fake=new Proxy([],{get(target,key){return key==='length'?length:Reflect.get(target,key);}});
  assert.throws(()=>b.appendMany(fake),RangeError);
 }
 assert.deepEqual([...b.snapshot()],[{x:1,y:1,size:1},{x:2,y:2,size:2}]);
});
test('committed engine and pending frame see the published snapshot, never later writes',()=>{
 const b=ring(2);b.appendMany([row(0),row(1)]);const initial={width:500,height:300,hitTesting:true,series:[{id:'a',kind:'line',data:b.snapshot()}]};
 const chart=api.createChartEngine(initial,{render(){},destroy(){}});let task;
 const updater=api.createFrameUpdater(chart,{request(fn){task=fn;return 1;},cancel(){task=undefined;}});
 const committed=chart.getScene();b.append(row(2));assert.deepEqual(chart.getScene(),committed);
 const published=replaceSeriesData(initial,'a',b.snapshot());updater.schedule(published);b.append(row(3));task();
 assert.deepEqual(chart.getScene(),buildScene(published));
 chart.destroy();
});

test('lazy frames publish only the final ring window, including writes after scheduling',()=>{
 const b=ring(3);b.append(row(0));const initial={width:500,height:300,hitTesting:true,series:[{id:'a',kind:'line',data:b.snapshot()}]};
 const chart=api.createChartEngine(initial,{render(){},destroy(){}});let task,publications=0,expected;
 const updater=api.createFrameUpdater(chart,{request(fn){task=fn;return 1;},cancel(){task=undefined;}});
 const publish=()=>{publications++;expected=replaceSeriesData(initial,'a',b.snapshot());return expected;};
 for(let x=1;x<10;x++){b.append(row(x));updater.scheduleLazy(publish);}
 b.append(row(10));assert.equal(publications,0);task();assert.equal(publications,1);
 assert.deepEqual(chart.getScene(),buildScene(expected));assert.deepEqual([...expected.series[0].data],[row(8),row(9),row(10)]);
 const committed=chart.getScene();b.append(row(11));assert.deepEqual(chart.getScene(),committed);chart.destroy();
});

test('owned columnar ingestion copies the retained suffix directly, including absent sizes and binary64 extremes',()=>{
 const x=Float64Array.of(-0,Number.MIN_VALUE,Number.MAX_VALUE,-1,2,-0,4,5),
  y=Float64Array.of(NaN,-0,Number.MIN_VALUE,1,NaN,Number.MAX_VALUE,-3,4),
  size=Float64Array.of(1,NaN,-0,-4,Number.MIN_VALUE,Number.MAX_VALUE,0,7);
 const withSize=new ColumnarData({x,y,size}),withoutSize=new ColumnarData({x,y});
 const savedWith=[...withSize],savedWithout=[...withoutSize];
 x.fill(99);y.fill(99);size.fill(99);
 for(const capacity of [1,3,8,11])for(const offset of [0,1,capacity-1]){
  const b=ring(capacity),initial=Array.from({length:offset},(_,i)=>({x:i,y:i,size:123}));
  b.appendMany(initial);const before=b.snapshot();
  const old=ColumnarData.prototype.at,original=globalThis.Float64Array;
  let rowReads=0,staged=0;
  try{
   ColumnarData.prototype.at=function(){rowReads++;throw Error('Unexpected columnar materialization');};
   globalThis.Float64Array=new Proxy(original,{construct(target,args){staged++;return Reflect.construct(target,args,target);}});
   b.appendMany(withSize);
   b.appendMany(withoutSize);
  }finally{ColumnarData.prototype.at=old;globalThis.Float64Array=original;}
  assert.equal(rowReads,0);assert.equal(staged,0);
  assert.deepEqual([...b.snapshot()],[...initial,...savedWith,...savedWithout].slice(-capacity));
  assert.deepEqual([...before],initial);
  assert.deepEqual([...withSize],savedWith);assert.deepEqual([...withoutSize],savedWithout);
 }
});
test('native columnar transfer preserves genuine ring snapshot provenance and exact wraparound',()=>{
 const source=ring(9),target=ring(7);
 source.appendMany(Array.from({length:17},(_,i)=>({x:i,y:i%3===0?null:i,size:i%2===0?0:undefined})));
 const snapshot=source.snapshot(),rows=[...snapshot];
 target.appendMany([row(-2),row(-1)]);target.appendMany(snapshot);
 const committed=target.snapshot();
 assert.deepEqual([...committed],rows.slice(-7));
 target.appendMany(committed);source.clear();
 assert.deepEqual([...target.snapshot()],rows.slice(-7));assert.deepEqual([...snapshot],rows);
});
test('unbranded columnar lookalikes retain row validation and atomic failure',()=>{
 const b=ring(3);b.appendMany([row(0),row(1)]);const before=b.snapshot();
 const genuine=columns([row(2),row(3),row(4),row(5)]);
 let reads=0;
 const proxy=new Proxy(genuine,{get(target,key){if(key==='length')return target.length;if(key==='at')return i=>{reads++;return i===0?{x:NaN,y:0}:target.at(i);};return Reflect.get(target,key);}});
 assert.throws(()=>b.appendMany(proxy),RangeError);assert.equal(reads,1);assert.equal(b.snapshot(),before);
 const fake=Object.create(ColumnarData.prototype,{length:{value:4},at:{value:i=>row(i+2)}});
 b.appendMany(fake);assert.deepEqual([...b.snapshot()],[row(3),row(4),row(5)]);
});

test('ring publication does not revalidate owned numeric values, and still allocates independent snapshots',()=>{
 const b=ring(4099),initial=Array.from({length:4099},(_,i)=>({x:i===0?-0:i,y:i%19===0?null:i%97===0?-0:i,size:i%3===0?undefined:i%5===0?-0:Number.MIN_VALUE}));
 b.appendMany(columns(initial));
 const first=b.snapshot(),saved=[...first],batch=[{x:-0,y:-0,size:-0},{x:Number.MAX_VALUE,y:null},{x:Number.MIN_VALUE,y:Number.MIN_VALUE,size:Number.MAX_VALUE}];
 b.appendMany(batch);
 const finite=Number.isFinite,original=globalThis.Float64Array;let validations=0,allocations=[];
 let after;
 try{
  Number.isFinite=function(value){validations++;return finite(value);};
  globalThis.Float64Array=new Proxy(original,{construct(target,args){const a=Reflect.construct(target,args,target);allocations.push(a.length);return a;}});
  after=b.snapshot();
  assert.equal(b.snapshot(),after);
 }finally{Number.isFinite=finite;globalThis.Float64Array=original;}
 assert.equal(validations,0,'Trusted ring values must not be rescanned by ColumnarData');
 assert.deepEqual(allocations,[4099,4099,4099]);
 assert.deepEqual([...after],[...saved,...batch].slice(-4099));
 b.clear();b.appendMany([{x:1,y:2,size:3}]);
 assert.deepEqual([...first],saved);
 assert.deepEqual([...after],[...saved,...batch].slice(-4099));
 assert.deepEqual([...b.snapshot()],[{x:1,y:2,size:3}]);
});
test('cold, empty and partially filled ring publications preserve exact values without a second validation pass',()=>{
 for(const capacity of [1,17,1025]){
  const b=ring(capacity);let rows=[];
  for(const n of [0,1,Math.floor(capacity/2),capacity+3,0]){
   const batch=Array.from({length:n},(_,i)=>({x:i===0?-0:i,y:i%2===0?null:-0,...(i%3===0?{size:Number.MIN_VALUE}:{})}));
   b.appendMany(columns(batch));rows=[...rows,...batch].slice(-capacity);
   const finite=Number.isFinite;let validations=0,actual;
   try{Number.isFinite=function(value){validations++;return finite(value);};actual=b.snapshot();}
   finally{Number.isFinite=finite;}
   assert.equal(validations,0);assert.deepEqual([...actual],rows);
  }
  b.clear();assert.deepEqual([...b.snapshot()],[]);
 }
});
