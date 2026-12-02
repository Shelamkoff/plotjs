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
test('invalid points and batches are atomic, even in discarded prefix',()=>{
 const b=ring(2);b.appendMany([row(1),row(2)]);const before=b.snapshot();
 const invalid=[null,undefined,{}, {x:NaN,y:0},{x:Infinity,y:null},{x:1,y:NaN},{x:1,y:Infinity},{x:1,y:undefined},{x:1,y:2,size:NaN},{x:1,y:2,size:null},{x:'1',y:2}];
 for(const p of invalid){assert.throws(()=>b.append(p));assert.throws(()=>b.appendMany([p,row(4),row(5)]));assert.equal(b.snapshot(),before);}
 assert.throws(()=>b.appendMany({length:1,0:row(2)}),TypeError);assert.throws(()=>b.appendMany(Array(1)));assert.equal(b.snapshot(),before);
 const getter={get x(){throw new Error('source failed');},y:1};assert.throws(()=>b.appendMany([row(3),getter]),/source failed/);assert.equal(b.snapshot(),before);
 b.append(row(9));assert.deepEqual([...b.snapshot()],[row(2),row(9)]);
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
