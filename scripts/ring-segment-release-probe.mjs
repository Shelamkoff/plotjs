import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer} from '../dist/index.js';
import {snapshotOverlap} from '../dist/ring-buffer.js';

if(typeof globalThis.gc!=='function')throw Error('Run with --expose-gc');
const capacity=1_000_003,blockSize=1024,blockCount=Math.ceil(capacity/blockSize);
const row=i=>({x:i,y:i%19===0?null:i%71===0?-0:i%101-50,...(i%13===0?{}:{size:i%31})});
function batch(start,count){
 const x=new Float64Array(count),y=new Float64Array(count),size=new Float64Array(count);
 for(let i=0;i<count;i++){const p=row(start+i);x[i]=p.x;y[i]=p.y??NaN;size[i]=p.size??NaN;}
 return new ColumnarData({x,y,size});
}
function track(refs,fn){
 const original=globalThis.Float64Array;
 try{
  globalThis.Float64Array=new Proxy(original,{construct(target,args){
   const array=Reflect.construct(target,args,target);
   refs.push({array:new WeakRef(array),buffer:new WeakRef(array.buffer),bytes:array.byteLength});
   return array;
  }});
  return fn();
 }finally{globalThis.Float64Array=original;}
}
async function collect(){
 for(let i=0;i<8;i++){await new Promise(r=>setImmediate(r));globalThis.gc();}
 await new Promise(r=>setImmediate(r));
}
function inspect(refs){
 let arrays=0,buffers=0,bytes=0;
 for(const r of refs){
  if(r.array.deref())arrays++;
  if(r.buffer.deref()){buffers++;bytes+=r.bytes;}
 }
 return {arrays,buffers,bytes};
}
function live(refs){return refs.filter(r=>r.deref()!==undefined).length;}
function verify(snapshot,end){
 assert.equal(snapshot.length,capacity);
 for(const i of [0,1,1023,1024,capacity-2,capacity-1]){
  const expected=row(end-capacity+i),actual=snapshot.at(i);
  assert.deepEqual(actual,expected);
 }
}
const physical=[],columns=[],snapshots=[],ringRef=[];
const memory=()=>{const p=process.memoryUsage();return {arrayBuffers:p.arrayBuffers,heapUsed:p.heapUsed,rss:p.rss};};
async function checkpoint(stage,expected){
 await collect();
 const row={stage,physical:inspect(physical),columns:inspect(columns),liveSnapshots:live(snapshots),liveRings:live(ringRef),...memory()};
 for(const [key,value] of Object.entries(expected))assert.deepEqual(row[key],value,stage+' '+key);
 console.log('PLOTJS_SEGMENT_RELEASE '+JSON.stringify(row));
 return row;
}
const one={arrays:blockCount*3,buffers:blockCount*3,bytes:capacity*24};
async function exercise(){
 let ring,retained,current,end=capacity;
 ring=track(physical,()=>new RingBuffer(capacity,{snapshotStorage:'segmented'}));
 ringRef.push(new WeakRef(ring));
 assert.equal(physical.length,3);
 ring.appendMany(batch(0,capacity));
 retained=track(columns,()=>ring.snapshot());
 current=retained;snapshots.push(new WeakRef(retained));verify(current,end);
 assert.equal(columns.length,blockCount*3);
 await checkpoint('first',{physical:{arrays:3,buffers:3,bytes:capacity*24},columns:one,liveSnapshots:1,liveRings:1});
 let allocated=0;
 for(let t=0;t<240;t++){
  const n=t%31===0?1100:100;
  ring.appendMany(batch(end,n));end+=n;
  const before=columns.length;
  const next=track(columns,()=>ring.snapshot());
  for(let i=before;i<columns.length;i++)allocated+=columns[i].bytes;
  assert.deepEqual(snapshotOverlap(current,next),{offset:n,count:capacity-n});
  current=next;snapshots.push(new WeakRef(next));
  if(t%30===29)verify(current,end);
 }
 await checkpoint('retained-first-and-current',{liveSnapshots:2,liveRings:1});
 verify(retained,capacity);retained=undefined;
 await checkpoint('current-only',{columns:one,liveSnapshots:1,liveRings:1});
 const copiedBytes=allocated,contiguousBytes=240*capacity*24;
 assert.ok(copiedBytes<contiguousBytes/100,'Expected at least 100x fewer copied column bytes');
 // Clear while the last snapshot remains alive. The cache must not
 // mutate or retain an extra generation of immutable data.
 ring.clear();
 assert.equal(ring.snapshot().length,0);
 await checkpoint('cleared',{columns:one,liveSnapshots:1,liveRings:1});
 ring=undefined;
 await checkpoint('snapshot-outlives-ring',{physical:{arrays:0,buffers:0,bytes:0},columns:one,liveSnapshots:1,liveRings:0});
 verify(current,end);current=undefined;
 // End the entire async activation that used the snapshots before the
 // last collection: V8 may keep await-spanning temporary registers live.
 return {copiedBytes,contiguousBytes};
}
const {copiedBytes,contiguousBytes}=await exercise();
await checkpoint('released',{physical:{arrays:0,buffers:0,bytes:0},columns:{arrays:0,buffers:0,bytes:0},liveSnapshots:0,liveRings:0});
console.log('PLOTJS_SEGMENT_RELEASE_SUMMARY '+JSON.stringify({node:process.version,capacity,blockCount,updates:240,copiedBytes,contiguousBytes,ratio:copiedBytes/contiguousBytes,exact:true}));
