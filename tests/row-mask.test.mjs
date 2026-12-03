import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RowMask} from '../dist/row-mask.js';
import {BubbleHitRange,bubbleHits} from '../dist/hit-storage.js';
import {ColumnarData,RingBuffer,createRegistry,buildScene,createHitIndex,createChartEngine} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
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
test('incremental Bubble does not allocate or scan full per-point mappings',()=>{
 const n=3000,row=i=>({x:i%100,y:i%97===96?null:i%100,size:i%31}),ring=new RingBuffer(n);
 ring.appendMany(Array.from({length:n},(_,i)=>row(i)));
 const spec=()=>({width:800,height:450,xAxis:{domain:[0,100]},yAxis:{domain:[0,100]},hitTesting:true,series:[{id:'a',kind:'bubble',sizeDomainMax:30,data:ring.snapshot()}]});
 const registry=createRegistry();let build=buildCachedScene(spec(),registry);
 for(let t=0;t<40;t++){
  const old=build,prior=old.hits.slice(0,old.hits.length);
  assert.ok(prior instanceof BubbleHitRange);
  ring.appendMany(Array.from({length:1+t%63},(_,i)=>row(n+t*63+i)));const cfg=spec();
  const original=globalThis.Uint32Array,allocations=[];
  globalThis.Uint32Array=new Proxy(original,{construct(target,args){const result=Reflect.construct(target,args,target);allocations.push(result.length);return result;}});
  try{build=buildCachedScene(cfg,registry,old);}finally{globalThis.Uint32Array=original;}
  const range=build.hits.slice(0,build.hits.length);
  assert.ok(range instanceof BubbleHitRange);assert.notEqual(range.mask,prior.mask);
  assert.ok(allocations.every(size=>size<=Math.ceil(n/32)+1),JSON.stringify(allocations));
  assert.deepEqual(build.scene,buildScene(cfg));assert.deepEqual(old.scene.hitTargets,prior.length?Array.from({length:prior.length},(_,i)=>prior.at(i)):[]);
 }
});
