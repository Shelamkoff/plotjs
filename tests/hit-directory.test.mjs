import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DIRECTORY_BLOCK,buildBucketDirectory,refreshBucketDirectory,visitExpiredBuckets} from '../dist/hit-directory.js';
import {RingBuffer,ColumnarData,createRegistry,buildScene,createHitIndex} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {carryStreamGrids,createCachedHitIndex,buildPackedGrid} from '../dist/hit.js';

const expected=(bins,base)=>Array.from({length:bins.length},(_,i)=>i).filter(i=>bins[i]?.length&&bins[i][0]<base);
const found=(bins,directory,base)=>{const ids=[];visitExpiredBuckets(bins,directory,base,id=>ids.push(id));return ids;};
function expectedMinima(bins){
 // Independent block reduction over the first ordinal of every nonempty
 // bucket. The internal directory policy uses 32 buckets per block.
 return Uint32Array.from({length:Math.ceil(bins.length/32)},(_,block)=>{
  const firsts=bins.slice(32*block,32*(block+1)).flatMap(bucket=>bucket?.length?[bucket[0]]:[]);
  return Math.min(0xffffffff,...firsts);
 });
}
test('expiry directory handles empty blocks, tail blocks and uint32 boundary ordinals',()=>{
 const bins=new Array(101);
 bins[0]=Uint32Array.of(0,7);bins[31]=Uint32Array.of(31,80);bins[32]=Uint32Array.of(0xfffffffe,0xffffffff);
 bins[64]=new Uint32Array();bins[100]=Uint32Array.of(0xffffffff);
 const d=buildBucketDirectory(bins);
 assert.deepEqual([...d],[0,0xfffffffe,0xffffffff,0xffffffff]);
 for(const base of [0,1,31,32,0xfffffffe,0xffffffff]){
  assert.deepEqual(found(bins,d,base),expected(bins,base));assert.deepEqual(found(bins,undefined,base),expected(bins,base));assert.deepEqual(found(bins,new Uint32Array(1),base),expected(bins,base));
 }
});
test('directory skips untouched blocks and updates only changed blocks without mutating prior state',()=>{
 const n=128*128,bins=Array.from({length:n},(_,i)=>Uint32Array.of(i===7?1:1000+i,30000+i));
 const directory=buildBucketDirectory(bins),saved=directory.slice(),reads=[];
 const proxy=new Proxy(bins,{get(target,key,receiver){if(typeof key==='string'&&/^\d+$/.test(key))reads.push(Number(key));return Reflect.get(target,key,receiver);}});
 assert.deepEqual(found(proxy,directory,2),[7]);assert.equal(reads.length,DIRECTORY_BLOCK);
 assert.equal(refreshBucketDirectory(directory,bins,new Set()),directory);
 const next=bins.slice();next[7]=undefined;next[100]=Uint32Array.of(0,10000);
 const accessed=[];
 const tracked=new Proxy(next,{get(target,key,receiver){if(typeof key==='string'&&/^\d+$/.test(key))accessed.push(Number(key));return Reflect.get(target,key,receiver);}});
 const changed=refreshBucketDirectory(directory,tracked,new Set([0,3]));
 assert.deepEqual(accessed,[...Array.from({length:32},(_,i)=>i),...Array.from({length:32},(_,i)=>96+i)]);
 assert.deepEqual(directory,saved);assert.notEqual(changed,directory);
 assert.deepEqual(changed,expectedMinima(next));assert.deepEqual(changed,buildBucketDirectory(next));
 assert.equal(changed[0],1000);assert.equal(changed[3],0);
 assert.deepEqual(found(next,changed,2),[100]);
});
test('seeded directories match a complete expiry scan through replacements and removals',()=>{
 let state=0x5ca153;const rand=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state;};
 let bins=new Array(1657),directory=buildBucketDirectory(bins);
 for(let t=0;t<300;t++){
  const next=bins.slice(),dirty=new Set();
  for(let i=0;i<20;i++){const id=rand()%bins.length;next[id]=rand()%5===0?undefined:Uint32Array.of(rand(),0xffffffff);dirty.add(Math.floor(id/DIRECTORY_BLOCK));}
  const previous=directory.slice(),newDirectory=refreshBucketDirectory(directory,next,dirty);
  assert.deepEqual(directory,previous);assert.deepEqual(newDirectory,expectedMinima(next));assert.deepEqual(newDirectory,buildBucketDirectory(next));
  for(const base of [0,rand(),0xffffffff])assert.deepEqual(found(next,newDirectory,base),expected(next,base));
  bins=next;directory=newDirectory;
 }
});
function cfg(data,kind){return {width:800,height:450,xAxis:{domain:[0,100]},yAxis:{domain:[0,100]},hitTesting:true,series:[{id:'a',kind,data,...(kind==='bubble'?{sizeDomainMax:30}:{}),style:{radius:3,barWidth:3}}]};}
test('large current and detached grids maintain exact minima and complete packed memberships',()=>{
 const n=70000,row=i=>({x:(i*17%997)/10,y:i%997===0?null:(i*31%991)/10,size:30});
 for(const kind of ['line','scatter','bubble','bar']){
  const ring=new RingBuffer(n);ring.appendMany(Array.from({length:n},(_,i)=>row(i)));
  const registry=createRegistry(),cache=new WeakMap();let built=buildCachedScene(cfg(ring.snapshot(),kind),registry);
  let index=createCachedHitIndex(built,cache),key=built.geometry.get('a').key,old=cache.get(key).stream;
  assert.ok(old.directory);assert.deepEqual(old.directory,expectedMinima(old.bins));const saved=old.directory.slice(),before=built;
  for(let i=0;i<4;i++){
   ring.appendMany(Array.from({length:5},(_,j)=>row(n+i*5+j)));const candidate=buildCachedScene(cfg(ring.snapshot(),kind),registry,built);
   carryStreamGrids(built,candidate,cache);built=candidate;key=built.geometry.get('a').key;
   assert.equal(cache.get(key).seed.directory,old.directory);
  }
  const next=createCachedHitIndex(built,cache),g=cache.get(key).stream,packed=buildPackedGrid(g.targets,built.scene.plot,g.n),cells=g.n*g.n;
  assert.deepEqual(g.directory,expectedMinima(g.bins));assert.deepEqual(old.directory,saved);
  for(let id=0;id<=cells;id++){
   const actual=id===cells?g.spill:g.bins[id];
   assert.deepEqual(actual??new Uint32Array(),Uint32Array.from(packed.ids.subarray(packed.offsets[id],packed.offsets[id+1]),v=>v+g.base));
  }
  const p=built.scene.plot,q=[p.x+p.width*.42,p.y+p.height*.64,6];
  assert.deepEqual(next.hitTest(...q),createHitIndex(buildScene(cfg(ring.snapshot(),kind))).hitTest(...q));
  assert.deepEqual(index.hitTest(...q),createHitIndex(before.scene).hitTest(...q));
 }
});

test('directory exact block boundaries and equality at the maximum ordinal',()=>{
 assert.equal(DIRECTORY_BLOCK,32);
 for(const length of [0,1,31,32,33,63,64,65]){
  const bins=new Array(length);
  for(let i=0;i<length;i++){
   if(i%3===0)bins[i]=Uint32Array.of(i,0xffffffff);
   else if(i%3===1)bins[i]=Uint32Array.of(0xffffffff);
  }
  const previous=buildBucketDirectory(bins);
  assert.deepEqual(previous,expectedMinima(bins));
  for(const base of [0,1,31,32,33,64,65,0xffffffff]){
   const want=expected(bins,base);
   assert.deepEqual(found(bins,previous,base),want);
   assert.deepEqual(found(bins,undefined,base),want);
  }
  const next=bins.slice(),dirty=new Set();
  if(length){next[length-1]=Uint32Array.of(0);dirty.add(Math.floor((length-1)/32));}
  const changed=refreshBucketDirectory(previous,next,dirty);
  assert.deepEqual(changed,expectedMinima(next));
  assert.deepEqual(previous,expectedMinima(bins));
  if(length)assert.notEqual(changed,previous);else assert.equal(changed,previous);
 }
});
