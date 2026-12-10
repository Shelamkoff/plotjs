import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,createRegistry,createChartEngine,buildScene,createHitIndex,SeriesRegistry} from '../dist/index.js';
import {bubbleExtent} from '../dist/series.js';
import {columnarBubbleSizes} from '../dist/bubble-size.js';
const row=i=>({x:(i*17%997)/10,y:i%97===96?null:(i*37%991)/100-5,size:i%97===96?-1:i%31});
const columns=rows=>new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN),size:Float64Array.from(rows,p=>p.size??NaN)});
const series=(data,extra={})=>({id:'a',kind:'bubble',data,...extra});
const spec=(data,extra={},options={})=>({width:800,height:450,xAxis:{domain:[0,100]},yAxis:{domain:[-10,15]},hitTesting:true,series:[series(data,extra)],...options});
const recorder=()=>({scene:undefined,fail:false,render(scene){if(this.fail)throw Error('device');this.scene=scene;},destroy(){}});
function reads(fn){const original=ColumnarData.prototype.sizeAt;let count=0;ColumnarData.prototype.sizeAt=function(i){count++;return original.call(this,i);};try{fn();return count;}finally{ColumnarData.prototype.sizeAt=original;}}
function summaryOracle(data,limit){
 let max=0,count=0;
 for(const p of data){
  if(p.y===null)continue;
  if(typeof p.size!=='number'||!Number.isFinite(p.size)||p.size<0)throw new RangeError('Bubble size must be finite and nonnegative');
  if(limit!==undefined&&p.size>limit)throw new RangeError('Bubble size exceeds sizeDomainMax');
  if(p.size>0){max=Math.max(max,p.size);count++;}
 }
 return {max,count,domain:limit??max};
}
test('native bubble measurement rescans only changed block boundaries and appended rows',()=>{
 const n=100000,ring=new RingBuffer(n);
 ring.appendMany(Array.from({length:n},(_,i)=>row(i)));
 let data=ring.snapshot(),r=recorder(),chart=createChartEngine(spec(data,{sizeDomainMax:30}),r),old=r.scene;
 const nextRows=Array.from({length:100},(_,i)=>row(n+i));ring.appendMany(nextRows);data=ring.snapshot();
 const count=reads(()=>chart.update(spec(data,{sizeDomainMax:30})));
 // Size reads include the new radius pass and geometry checks, not just summary.
 assert.ok(count<4000,'read count '+count);
 assert.equal(reads(()=>chart.update(spec(data,{sizeDomainMax:30}))),0);
 assert.deepEqual(chart.getScene(),buildScene(spec(data,{sizeDomainMax:30})));
 assert.deepEqual(old,buildScene(spec(columns(Array.from({length:n},(_,i)=>row(i))),{sizeDomainMax:30})));chart.destroy();
});
test('aligned block metadata preserves maximum and positive count as unique extrema expire',()=>{
 const n=4099,ring=new RingBuffer(n);
 ring.appendMany(Array.from({length:n},(_,i)=>({...row(i),size:i===0?Number.MAX_VALUE:i===1024?2**500:i%97===96?-1:i%31})));
 let previous=ring.snapshot();
 assert.deepEqual(bubbleExtent(series(previous)),summaryOracle(previous));
 for(const batch of [1,31,100,991,1024,2,2050,1]){
  ring.appendMany(Array.from({length:batch},(_,i)=>row(n+i)));
  const next=ring.snapshot();let actual;
  const count=reads(()=>{actual=bubbleExtent(series(next),previous);});
  assert.deepEqual(actual,summaryOracle(next));
  assert.ok(count<=Math.min(n,batch+2048),'read count '+count);
  assert.deepEqual(bubbleExtent(series(previous)),summaryOracle(previous));
  previous=next;
 }
});
test('first invalid prefix and explicit-domain errors remain ordered after retained-block reuse',()=>{
 const n=4096,ring=new RingBuffer(n);
 ring.appendMany(Array.from({length:n},(_,i)=>({x:i%100,y:1,size:i===100?40:1})));
 let previous=ring.snapshot();bubbleExtent(series(previous));
 ring.appendMany([{x:1,y:1,size:60},{x:2,y:1,size:-1},{x:3,y:1,size:100}]);
 const bad=ring.snapshot();
 for(const limit of [undefined,1,39,40,59,60,100]){
  let expected;
  try{summaryOracle(bad,limit);}catch(e){expected=e.message;}
  assert.throws(()=>bubbleExtent(series(bad,{sizeDomainMax:limit}),previous),e=>e.message===expected);
 }
 // Repeated failures do not scan again. The invalid tail is immutable.
 assert.equal(reads(()=>assert.throws(()=>bubbleExtent(series(bad),previous),/finite and nonnegative/)),0);
 ring.appendMany(Array.from({length:n},(_,i)=>({x:i%100,y:1,size:2})));
 const recovered=ring.snapshot();assert.deepEqual(bubbleExtent(series(recovered),bad),{max:2,count:n,domain:2});
 assert.throws(()=>bubbleExtent(series(bad)),/finite and nonnegative/);
 // An invalid earlier row must win over a later too-large size.
 const invalid=columns([{x:1,y:1},{x:2,y:1,size:100}]);
 assert.throws(()=>bubbleExtent(series(invalid,{sizeDomainMax:2})),/finite and nonnegative/);
});
test('new snapshots remain independently valid across style, domain, orientation and failed renders',()=>{
 const ring=new RingBuffer(5000);ring.appendMany(Array.from({length:5000},(_,i)=>row(i)));
 const r=recorder(),initial=spec(ring.snapshot(),{sizeDomainMax:30}),chart=createChartEngine(initial,r);
 const before=chart.getScene(),hit=chart.hitTest(300,200,100);
 ring.appendMany(Array.from({length:100},(_,i)=>row(5000+i)));
 const data=ring.snapshot(),failed=spec(data,{sizeDomainMax:60,style:{radius:5}},{orientation:'horizontal',width:900});
 r.fail=true;assert.throws(()=>chart.update(failed),/device/);assert.deepEqual(chart.getScene(),before);assert.deepEqual(chart.hitTest(300,200,100),hit);
 r.fail=false;chart.update(failed);assert.deepEqual(chart.getScene(),buildScene(failed));
 ring.append({x:1,y:1,size:61});const bad=spec(ring.snapshot(),{sizeDomainMax:60});
 assert.throws(()=>chart.update(bad),/exceeds sizeDomainMax/);assert.deepEqual(chart.getScene(),buildScene(failed));
 chart.destroy();
});
test('metadata stays lazy for non-Bubble, hidden, and custom definitions; reverse and foreign sources rescan',()=>{
 const ring=new RingBuffer(4096);ring.appendMany(Array.from({length:4096},(_,i)=>row(i)));
 const a=ring.snapshot();
 const scatter={...spec(a,{}, {hitTesting:false}),series:[series(a,{kind:'scatter'})]};
 assert.equal(reads(()=>buildScene(scatter)),0);
 assert.equal(reads(()=>buildScene(spec(a,{}, {hiddenIds:['a']}))),0);
 const custom=new SeriesRegistry().register('bubble',{build(){return [];}});
 assert.equal(reads(()=>buildScene(spec(a),custom)),0);
 const present=Array.from(a).filter(p=>p.y!==null).length;
 assert.equal(reads(()=>bubbleExtent(series(a))),present);
 ring.appendMany([row(4096),row(4097)]);const b=ring.snapshot();
 assert.deepEqual(bubbleExtent(series(b),a),summaryOracle(b));
 // Uncached older snapshot, despite having a newer valid source.
 const olderRing=new RingBuffer(4096);olderRing.appendMany(Array.from({length:4096},(_,i)=>row(i)));
 const old=olderRing.snapshot();olderRing.append(row(4096));const newer=olderRing.snapshot();bubbleExtent(series(newer));
 assert.equal(reads(()=>bubbleExtent(series(old),newer)),present);
 const foreign=new RingBuffer(4096);foreign.appendMany(Array.from({length:4096},(_,i)=>row(i)));
 const f=foreign.snapshot();
 assert.equal(reads(()=>bubbleExtent(series(f),b)),present);
});
test('seeded snapshot growth, wraps, skipped sources, clears and invalid sizes agree with an independent oracle',()=>{
 let seed=0x5b10c;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
 for(const n of [1,31,1023,1024,1025,2049,6000]){
  const ring=new RingBuffer(n);let previous=ring.snapshot();
  for(let t=0;t<45;t++){
   if(rand()<.04)ring.clear();
   else ring.appendMany(Array.from({length:1+Math.floor(rand()*Math.min(n+20,1500))},(_,i)=>({x:i%100,y:rand()<.1?null:1,size:rand()<.003?-1:rand()<.2?0:Math.floor(rand()*100)})));
   const next=ring.snapshot(),limit=t%3===0?60:undefined;
   let expected,error;
   try{expected=summaryOracle(next,limit);}catch(e){error=e.message;}
   if(error)assert.throws(()=>bubbleExtent(series(next,{sizeDomainMax:limit}),previous),e=>e.message===error);
   else assert.deepEqual(bubbleExtent(series(next,{sizeDomainMax:limit}),previous),expected);
   if(t%4!==0)previous=next;
  }
 }
});

test('blockwise Bubble metadata preserves literal extrema and the valid prefix after FIFO expiry',()=>{
 const n=2051;
 const initial=Array.from({length:n},(_,i)=>({x:i%16,y:i===1023?null:1,size:i===1023?-1:i===0?64:i===1?1:4}));
 const check=(data,previous,expected)=>{
  assert.deepEqual(columnarBubbleSizes(data,previous),expected);
  assert.ok(Object.isFrozen(columnarBubbleSizes(data)));
  if(!expected.invalid)assert.deepEqual(bubbleExtent(series(data)),{max:expected.max,count:expected.count,domain:expected.max});
 };
 const a={max:64,minPositive:1,count:n-1,invalid:false},
  b={max:4,minPositive:1,count:n-1,invalid:false},
  c={max:16,minPositive:4,count:n-1,invalid:false},
  d={max:16,minPositive:4,count:n-3,invalid:true},
  e={max:2,minPositive:2,count:n-2,invalid:false};
 let checked=0;
 for(const snapshotStorage of ['contiguous','segmented']){
  const ring=new RingBuffer(n,{snapshotStorage});ring.appendMany(initial);
  const old=ring.snapshot();assert.deepEqual([...old],initial);check(old,undefined,a);
  ring.append({x:1,y:1,size:4});const second=ring.snapshot();check(second,old,b);
  ring.append({x:2,y:1,size:16});const third=ring.snapshot();check(third,second,c);
  ring.appendMany([{x:3,y:1,size:9},{x:4,y:1,size:-1},{x:5,y:1,size:100}]);
  const invalid=ring.snapshot();check(invalid,third,d);
  // A limit exceeded before the first invalid observation must win.
  // The size 100 after the invalid row cannot affect that decision.
  for(const [limit,message] of [[4,'Bubble size exceeds sizeDomainMax'],[15,'Bubble size exceeds sizeDomainMax'],
   [16,'Bubble size must be finite and nonnegative'],[99,'Bubble size must be finite and nonnegative'],
   [undefined,'Bubble size must be finite and nonnegative']]){
   const s=series(invalid,{sizeDomainMax:limit});
   assert.throws(()=>bubbleExtent(s),{name:'RangeError',message});
   assert.throws(()=>buildScene(spec(invalid,{sizeDomainMax:limit})),{name:'RangeError',message});
  }
  const recoveredRows=Array.from({length:n},(_,i)=>({x:i%16,y:i===0?null:1,size:i===0?-1:i===1?-0:2}));
  ring.appendMany(recoveredRows);const recovered=ring.snapshot();
  assert.deepEqual([...recovered],recoveredRows);check(recovered,invalid,e);
  for(const [data,expected] of [[old,a],[second,b],[third,c],[invalid,d],[recovered,e]])check(data,undefined,expected);
  assert.deepEqual([...old],initial);checked+=5;
 }
 assert.equal(checked,10);
});
