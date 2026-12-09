import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildBucketDirectory,refreshBucketDirectory,visitExpiredBuckets} from '../dist/hit-directory.js';

// Documented internal directory granularity, including the final short
// block. Independent scalar reductions over the actual bucket records.
const block=32,max=0xffffffff;
function minima(bins){
 const result=[];
 for(let start=0;start<bins.length;start+=block){
  const firsts=bins.slice(start,start+block).flatMap(b=>b?.length?[b[0]]:[]);
  result.push(firsts.reduce((a,b)=>Math.min(a,b),max));
 }
 return Uint32Array.from(result);
}
function watched(bins){
 const reads=[];
 const proxy=new Proxy(bins,{get(target,key,receiver){
  if(typeof key==='string'&&/^\d+$/.test(key))reads.push(Number(key));
  return Reflect.get(target,key,receiver);
 }});
 return {proxy,reads};
}
function expired(bins,base){return bins.flatMap((b,i)=>b?.length&&b[0]<base?[i]:[]);}

test('expiry directory recomputes only dirty blocks, including a partial final block, without changing old minima',()=>{
 for(const count of [1657,16384]){
  const old=Array.from({length:count},(_,i)=>Uint32Array.of(1000+i,max));
  const previous=buildBucketDirectory(old),saved=minima(old);
  assert.deepEqual(previous,saved);
  const next=old.slice(),last=Math.floor((count-1)/block),dirty=new Set([0,17,last]);
  next[0]=undefined;next[17*block+19]=Uint32Array.of(0,max);
  for(let i=last*block;i<count;i++)next[i]=i%2?undefined:new Uint32Array();
  const expected=minima(next),{proxy,reads}=watched(next);
  const changed=refreshBucketDirectory(previous,proxy,dirty);
  assert.notEqual(changed,previous);assert.deepEqual(changed,expected);assert.deepEqual(previous,saved);
  assert.equal(changed[0],1001);assert.equal(changed[17],0);assert.equal(changed[last],max);
  const permitted=Array.from({length:count},(_,i)=>i).filter(i=>dirty.has(Math.floor(i/block)));
  assert.ok(reads.length>0&&reads.length<=permitted.length,'dirty refresh read '+reads.length+' buckets instead of at most '+permitted.length);
  const allowed=new Set(permitted);
  assert.ok(reads.every(i=>allowed.has(i)),'dirty refresh read an unchanged block');
  reads.length=0;assert.equal(refreshBucketDirectory(changed,proxy,new Set()),changed);assert.deepEqual(reads,[]);
  for(const base of [0,1,1001,1002,2000,max]){
   const actual=[];visitExpiredBuckets(next,changed,base,i=>actual.push(i));
   assert.deepEqual(actual,expired(next,base));
   const historical=[];visitExpiredBuckets(old,previous,base,i=>historical.push(i));
   assert.deepEqual(historical,expired(old,base));
  }
 }
});
