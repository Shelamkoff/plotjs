import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData} from '../dist/data.js';
import {RingBuffer,snapshotOverlap} from '../dist/ring-buffer.js';
import {StackTotals} from '../dist/stack-totals.js';
import {orderedStack,INDEPENDENT_X,writeIndependent} from '../dist/ordered-stack.js';
import {DIRECTORY_BLOCK,buildBucketDirectory,refreshBucketDirectory,visitExpiredBuckets} from '../dist/hit-directory.js';
const seeded=initial=>{let seed=initial;return ()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed;};};
function data(n,x,y){return new ColumnarData({x:Float64Array.from({length:n},(_,i)=>x(i)),y:Float64Array.from({length:n},(_,i)=>y(i)??NaN)});}
const group=(...sources)=>sources.map((data,i)=>({id:String(i),data}));
function legacy(totals,x,value){
 let t=totals.get(x);if(!t)totals.set(x,t=[0,0,0,0]);
 const lane=value<0?2:0,previous=t[lane];let next=previous;
 if(value!==0){const adjusted=Math.abs(value)-t[lane+1];next=previous+adjusted;if(!Number.isFinite(next))throw new RangeError('overflow');t[lane+1]=(next-previous)-adjusted;t[lane]=next;}
 return value<0?[previous===0?0:-previous,next===0?0:-next]:[previous,next];
}
// This reference preserves the legacy compensated accumulation policy.
// The independent category oracle is the occurrence map, not the legacy sum.
function compare(input,previousSources){
 const p=orderedStack(input,previousSources);assert.ok(p);
 const occurrences=new Map(),ids=new Map(),reference=new Map(),totals=new StackTotals(true),out=new Float64Array(2);
 for(const s of input)for(const row of s.data)occurrences.set(row.x,(occurrences.get(row.x)??0)+1);
 let endpoints=0,ordinals=0;
 for(const s of input)for(let i=0;i<s.data.length;i++){
  const x=s.data.xAt(i),id=p.rows.get(s.data)?.[i]??INDEPENDENT_X,y=s.data.yAt(i);
  if(occurrences.get(x)===1)assert.equal(id,INDEPENDENT_X);
  else{assert.ok(id<p.shared);if(ids.has(x))assert.equal(id,ids.get(x));else ids.set(x,id);}
  ordinals++;
  if(y===null)continue;
  if(id===INDEPENDENT_X)writeIndependent(y,out,0);else totals.append(undefined,y,out,0,id);
  const expected=legacy(reference,x,y);
  assert.ok(Object.is(out[0],expected[0]));assert.ok(Object.is(out[1],expected[1]));endpoints++;
 }
 assert.equal(ids.size,p.shared);assert.equal(new Set(ids.values()).size,p.shared);
 return {p,endpoints,ordinals};
}
test('legacy Kahan bitwise parity and independent category membership across mixed directions, shared sources and gaps',()=>{
 const rand=seeded(0x5ca153);
 let endpoints=0,ordinals=0;
 for(let t=0;t<40;t++){
  const n=12000+(rand()%3000),k=3+rand()%3,input=[];
  for(let j=0;j<k;j++){
   const start=rand()%8000-4000,stride=1+rand()%4,reverse=rand()%2;
   input.push(data(n,i=>start+(reverse?n-1-i:i)*stride,i=>rand()%7===0?null:rand()%11===0?-0:(rand()%2?-1:1)*2**(-1074+rand()%2070)));
  }
  if(t%7===0)input.push(input[0]);
  const r=compare(group(...input));endpoints+=r.endpoints;ordinals+=r.ordinals;
 }
 assert.ok(endpoints>1900000);assert.ok(ordinals>2200000);
});
test('independent disjoint, touching signed-zero, repeated sources and representable extremes',()=>{
 const n=40000,a=data(n,i=>i-n+1,i=>i%2?-Number.MAX_VALUE:Number.MIN_VALUE),b=data(n,i=>n-1-i,i=>i===n-1?-0:1);
 const c=data(n,i=>i===0?-0:i,i=>i===0?null:-1);
 compare(group(a,b,c,b));
 const d=compare(group(data(n,i=>i,()=>1),data(n,i=>i+n+1,()=>-1))).p;
 assert.equal(d.rows.size,0);assert.equal(d.shared,0);
 const touching=compare(group(data(n,i=>i-n+1,()=>1),data(n,i=>i===0?-0:i,()=>2))).p;
 assert.equal(touching.shared,1);
 for(const v of [0,-0,Number.MIN_VALUE,-Number.MIN_VALUE,Number.MAX_VALUE,-Number.MAX_VALUE]){
  const out=new Float64Array(2),r=new Float64Array(2);writeIndependent(v,out,0);new StackTotals().append(0,v,r,0);assert.deepEqual(out,r);
 }
});
test('signed lane zero and compensation edge cases, overflow rejection',()=>{
 const totals=new StackTotals(true),reference=new Map(),out=new Float64Array(2),m=2**53;
 for(const value of [m,1,1,-m,-1,-1,-0,0,1,-1]){
  totals.append(undefined,value,out,0,0);assert.deepEqual([...out],legacy(reference,0,value));
 }
 totals.clear();totals.append(undefined,-1,out,0,1);totals.append(undefined,-0,out,0,1);assert.deepEqual([...out],[0,0]);
 totals.clear();totals.append(undefined,Number.MAX_VALUE,out,0,2);assert.throws(()=>totals.append(undefined,Number.MAX_VALUE,out,0,2),/overflow/);
});
test('ordered fallback guards and shared capacity',()=>{
 const n=40000,a=data(n,i=>i,()=>1);
 assert.equal(orderedStack(group(a,data(n,i=>i+1,i=>i%100?null:1))),undefined);
 assert.equal(orderedStack(group(a,data(n,i=>i===1?0:i,()=>1))),undefined);
 assert.equal(orderedStack(group(a,data(n,i=>i%2?i-1:i+1,()=>1))),undefined);
 assert.equal(orderedStack(group(...Array(9).fill(a))),undefined);
 assert.equal(orderedStack(group(a,[{x:0,y:1}])),undefined);
 const large=data(1024*1024+1,i=>i,()=>1);assert.equal(orderedStack(group(large,large)),undefined);
});
test('ordered plans with actual FIFO predecessors preserve every category and endpoint through wraps',()=>{
 const n=18000,rs=[0,1].map(j=>{const r=new RingBuffer(n);r.appendMany(data(n,i=>i+j,()=>j-1));return r;});
 let old=group(...rs.map(r=>r.snapshot())),checked=0;compare(old);
 for(let t=0;t<10;t++){
  rs.forEach((r,j)=>r.appendMany(Array.from({length:100},(_,i)=>({x:n+t*100+i+j,y:j===0?-0:1}))));
  const next=group(...rs.map(r=>r.snapshot())),prev=new Map(old.map(s=>[s.id,s.data]));
  assert.deepEqual(snapshotOverlap(old[0].data,next[0].data),{offset:100,count:n-100});
  assert.equal(snapshotOverlap(old[0].data,next[1].data),undefined);
  // Check the returned warm plan itself, not a second cold invocation.
  const result=compare(next,prev);assert.equal(result.p.shared,n-1);
  assert.equal(result.ordinals,2*n);checked+=result.ordinals;old=next;
 }
 assert.equal(checked,360000);
});
const expected=(bins,base)=>Array.from({length:bins.length},(_,i)=>i).filter(i=>bins[i]?.length&&bins[i][0]<base);
const found=(bins,directory,base)=>{const ids=[];visitExpiredBuckets(bins,directory,base,id=>ids.push(id));return ids;};
test('directory exact expiry through 1000 randomized changes, empty and uint32 boundary blocks',()=>{
 const rand=seeded(0x726f48);
 let bins=new Array(1657),directory=buildBucketDirectory(bins);
 for(let t=0;t<1000;t++){
  const next=bins.slice(),dirty=new Set();
  for(let i=0;i<20;i++){const id=rand()%bins.length;next[id]=rand()%5===0?undefined:Uint32Array.of(rand(),0xffffffff);dirty.add(Math.floor(id/DIRECTORY_BLOCK));}
  const before=directory.slice(),d=refreshBucketDirectory(directory,next,dirty);
  assert.deepEqual(directory,before);assert.deepEqual(d,buildBucketDirectory(next));
  for(const base of [0,1,rand(),0xfffffffe,0xffffffff]){
   assert.deepEqual(found(next,d,base),expected(next,base));assert.deepEqual(found(next,undefined,base),expected(next,base));
  }
  bins=next;directory=d;
 }
});
test('directory reads only one 32-bucket block when one bucket expires',()=>{
 const bins=Array.from({length:128*128},(_,i)=>Uint32Array.of(i===7?1:1000+i,30000+i)),d=buildBucketDirectory(bins);
 let reads=0;
 const proxy=new Proxy(bins,{get(target,key,receiver){if(typeof key==='string'&&/^\d+$/.test(key))reads++;return Reflect.get(target,key,receiver);}});
 assert.deepEqual(found(proxy,d,2),[7]);assert.equal(reads,32);assert.equal(refreshBucketDirectory(d,bins,new Set()),d);
});
