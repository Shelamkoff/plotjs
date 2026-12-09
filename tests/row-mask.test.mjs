import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RowMask} from '../dist/row-mask.js';
import {BubbleHitRange,bubbleHits} from '../dist/hit-storage.js';
import {ColumnarData,RingBuffer,createRegistry,buildScene,createHitIndex,createChartEngine} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';

/** Synchronous, isolated test-only probe of Uint32Array construction and
 * standard TypedArray species creation. Count new owned backing stores,
 * not subarray/view objects. This is not a process-wide memory profiler. */
function traceUint32Allocations(fn){
 const native=globalThis.Uint32Array;
 const descriptor=Object.getOwnPropertyDescriptor(native,Symbol.species);
 const allocations=[];
 const proxy=new Proxy(native,{construct(target,args,newTarget){
  const value=Reflect.construct(target,args,newTarget===proxy?target:newTarget);
  if(!(args[0] instanceof ArrayBuffer)&&!(args[0] instanceof SharedArrayBuffer))allocations.push(value.length);
  return value;
 }});
 try{
  // Native instances created before instrumentation resolve their
  // constructor's species, not the current global constructor.
  Object.defineProperty(native,Symbol.species,{configurable:true,get(){return this===native||this===proxy?proxy:this;}});
  globalThis.Uint32Array=proxy;
  return {value:fn(),allocations};
 }finally{
  globalThis.Uint32Array=native;
  if(descriptor)Object.defineProperty(native,Symbol.species,descriptor);else delete native[Symbol.species];
 }
}

function check(mask,rows,length){
 assert.equal(mask.sourceLength,length);assert.equal(mask.count,rows.length);
 assert.equal(mask.byteLength,4*(Math.ceil(length/32)+Math.ceil(Math.ceil(length/32)/8)+1));
 for(let i=0;i<rows.length;i++)assert.equal(mask.rowAt(i),rows[i]);
 for(let i=rows.length-1;i>=0;i--)assert.equal(mask.rowAt(i),rows[i]);
 let n=0;for(let i=0;i<=length;i++){assert.equal(mask.rank(i),n);if(rows[n]===i)n++;}
}
test('rank/select bitmap handles empty blocks, word boundaries, high bits and sequential/random reads',()=>{
 for(const length of [0,1,31,32,33,255,256,257,513,2049]){
  for(const rows of [[],Array.from({length},(_,i)=>i),Array.from({length},(_,i)=>i).filter(i=>i%31===0||i%32===31||i%257===256)]){
   const input=Uint32Array.from(rows),mask=RowMask.fromRows(length,input);input.fill(0);check(mask,rows,length);
   for(const i of [-1,rows.length,NaN,.5])assert.throws(()=>mask.rowAt(i),/Invalid row ordinal/);
  }
 }
 for(const rows of [[1,1],[2,1],[10],[0xffffffff]])assert.throws(()=>RowMask.fromRows(10,Uint32Array.from(rows)),/Invalid ordered/);
 assert.throws(()=>RowMask.fromRows(-1,new Uint32Array()),/Invalid row mask length/);
});
test('FIFO bitmap shifts preserve exact ranks and never retain the previous mapping',()=>{
 let seed=0x613b;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
 for(let trial=0;trial<200;trial++){
  const n=1+Math.floor(rand()*1000),rows=Array.from({length:n},(_,i)=>i).filter(()=>rand()<.4),mask=RowMask.fromRows(n,Uint32Array.from(rows));
  const offset=Math.floor(rand()*(n+1)),retained=n-offset,length=retained+Math.floor(rand()*100),tail=Array.from({length:length-retained},()=>rand()<.4);
  const next=mask.advance(offset,retained,length,i=>tail[i-retained]);
  const expected=rows.filter(i=>i>=offset).map(i=>i-offset).concat(tail.flatMap((v,i)=>v?[retained+i]:[]));
  check(next,expected,length);check(mask,rows,n);
 }
 const mask=RowMask.fromRows(33,Uint32Array.of(0,31,32));
 for(const args of [[-1,34,40],[1,31,40],[1,32,31]])assert.throws(()=>mask.advance(...args,()=>true),/Invalid row mask overlap/);
});
test('native bubble compact range stores one bit per row and preserves every public hit',()=>{
 const n=100000,data=new ColumnarData({x:Float64Array.from({length:n},(_,i)=>i%100),y:Float64Array.from({length:n},(_,i)=>i%101===100?NaN:i%100),size:Float64Array.from({length:n},(_,i)=>i%31)});
 const cfg={width:800,height:450,xAxis:{domain:[0,100]},yAxis:{domain:[0,100]},hitTesting:true,series:[{id:'a',kind:'bubble',sizeDomainMax:30,data}]};
 const build=buildCachedScene(cfg,createRegistry()),range=build.hits.slice(0,build.hits.length);
 assert.ok(range instanceof BubbleHitRange);assert.ok(range.mask.byteLength<range.length*4/20);
 const expected=buildScene(cfg);
 assert.deepEqual(build.scene.hitTargets,expected.hitTargets);
 assert.deepEqual(range.at(range.length-1),expected.hitTargets.at(-1));
 const mark=expected.marks[0];assert.throws(()=>bubbleHits(data,'a',mark,Uint32Array.of(0)),/Invalid pointIndices/);
 const small=new ColumnarData({x:Float64Array.of(1,2),y:Float64Array.of(1,NaN)});
 assert.throws(()=>bubbleHits(small,'a',{type:'circles',coordinates:Float64Array.of(1,2,3),color:'red'},Uint32Array.of(1)),/non-null point/);
});
test('incremental Bubble bounds observed Uint32 storage and preserves every selected source row',()=>{
 const n=3000,row=i=>({x:i%100,y:i%97===96?null:i%100,size:i%31}),ring=new RingBuffer(n);
 let rows=Array.from({length:n},(_,i)=>row(i));ring.appendMany(rows);
 const spec=()=>({width:800,height:450,xAxis:{domain:[0,100]},yAxis:{domain:[0,100]},hitTesting:true,series:[{id:'a',kind:'bubble',sizeDomainMax:30,data:ring.snapshot()}]});
 const registry=createRegistry();let build=buildCachedScene(spec(),registry);
 for(let t=0;t<40;t++){
  const old=build,prior=old.hits.slice(0,old.hits.length);
  assert.ok(prior instanceof BubbleHitRange);
  const batch=Array.from({length:1+t%63},(_,i)=>row(n+t*63+i));ring.appendMany(batch);rows=rows.concat(batch).slice(-n);
  const cfg=spec(),trace=traceUint32Allocations(()=>buildCachedScene(cfg,registry,old));build=trace.value;
  const range=build.hits.slice(0,build.hits.length);
  assert.ok(range instanceof BubbleHitRange);assert.notEqual(range.mask,prior.mask);
  const allocations=trace.allocations;
  assert.ok(allocations.length>0,'expected a newly allocated selection');
  assert.ok(allocations.every(size=>size<=Math.ceil(n/32)+1),JSON.stringify(allocations));
  const expected=rows.flatMap((point,pointIndex)=>point.y!==null&&point.size>0?[{kind:'cartesian',seriesId:'a',pointIndex,point}]:[]);
  assert.equal(range.length,expected.length);
  for(let i=0;i<expected.length;i++)assert.deepEqual(range.at(i).source,expected[i]);
  assert.deepEqual(build.scene,buildScene(cfg));assert.deepEqual(old.scene.hitTargets,prior.length?Array.from({length:prior.length},(_,i)=>prior.at(i)):[]);
 }
});

test('uint32 probe observes native species copies as well as direct and static construction, not views',()=>{
 const Native=Uint32Array,source=Uint32Array.of(1,2,3,4),saved=Object.getOwnPropertyDescriptor(Native,Symbol.species);
 const {value,allocations}=traceUint32Allocations(()=>{
  const result=[new Uint32Array(2),Uint32Array.from([1,2,3]),Uint32Array.of(1),source.slice(),source.map(v=>v*2),source.filter(v=>v>2),source.subarray(1),new Uint32Array(source.buffer)];
  assert.equal(result[6].buffer,source.buffer);assert.equal(result[7].buffer,source.buffer);
  return result;
 });
 assert.deepEqual(allocations,[2,3,1,4,4,2]);
 assert.deepEqual([...value[3]],[1,2,3,4]);assert.deepEqual([...value[4]],[2,4,6,8]);
 assert.equal(Uint32Array,Native);assert.deepEqual(Object.getOwnPropertyDescriptor(Native,Symbol.species),saved);
});
test('uint32 probe restores both instrumentation seams on failure and forwards the original error',()=>{
 const Native=Uint32Array,saved=Object.getOwnPropertyDescriptor(Native,Symbol.species),error=Error('candidate rejected');
 assert.throws(()=>traceUint32Allocations(()=>{new Uint32Array(1);throw error;}),e=>e===error);
 assert.equal(Uint32Array,Native);assert.deepEqual(Object.getOwnPropertyDescriptor(Native,Symbol.species),saved);
 assert.deepEqual(traceUint32Allocations(()=>Uint32Array.of(9)).allocations,[1]);
});
