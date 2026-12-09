import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,sampleIndices} from '../dist/index.js';
import {columnarSummary,cachedColumnarRuns} from '../dist/data.js';

const options=budget=>({algorithm:'min-max',maxPointsPerSegment:budget});
// Independently split maximal non-null segments, partition their interior
// with exact rational integer boundaries, and rank each bucket by value,
// then original index. Missing runs retain exactly their first row.
function reference(rows,budget){
 const selected=[];
 for(let start=0;start<rows.length;){
  const missing=rows[start].y===null;
  let end=start+1;
  while(end<rows.length&&(rows[end].y===null)===missing)end++;
  if(missing)selected.push(start);
  else if(end-start<=budget)for(let i=start;i<end;i++)selected.push(i);
  else{
   selected.push(start);
   const count=BigInt(Math.floor((budget-2)/2)),interior=BigInt(end-start-2);
   for(let b=0n;b<count;b++){
    const from=start+1+Number(b*interior/count),to=start+1+Number((b+1n)*interior/count);
    const candidates=Array.from({length:to-from},(_,i)=>from+i);
    const ranked=candidates.slice().sort((i,j)=>rows[i].y<rows[j].y?-1:rows[i].y>rows[j].y?1:i-j);
    const lo=ranked[0],maximum=rows[ranked.at(-1)].y,hi=candidates.find(i=>rows[i].y===maximum);
    selected.push(...[...new Set([lo,hi])].sort((a,b)=>a-b));
   }
   selected.push(end-1);
  }
  start=end;
 }
 return selected;
}
function columns(rows){return new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN),size:Float64Array.from(rows,p=>p.size??NaN)});}
const values=[-Number.MAX_VALUE,-1,-Number.MIN_VALUE,-0,0,Number.MIN_VALUE,1,Number.MAX_VALUE];
function dataset(pattern){
 const lengths=[3,65,66,67,129,130,131,2049,13,1],ys=[null,null];
 for(const [j,n] of lengths.entries()){
  for(let i=0;i<n;i++){
   const y=pattern===0?values[(i*3+j)%values.length]:pattern===1?(i%17===0?-8:i%19===0?8:i%2?-0:0):pattern===2?(i%2?-0:0):pattern===3?(i===n-2?9:0):(i===n-2?-9:0);
   ys.push(y);
  }
  ys.push(...Array(1+j%4).fill(null));
 }
 return ys.map((y,i)=>({x:(i*17)%137-68,y,size:i%3===0?-0:i}));
}
function sources(rows){
 const cold=columns(rows),warm=columns(rows);columnarSummary(warm);
 assert.equal(cachedColumnarRuns(cold),undefined);assert.ok(cachedColumnarRuns(warm));
 const ring=storage=>{
  const r=new RingBuffer(rows.length,{snapshotStorage:storage});
  const shift=1021;
  r.appendMany(rows.slice(-shift));r.appendMany(rows.slice(0,-shift));r.appendMany(rows.slice(-shift));
  const result=r.snapshot();assert.deepEqual([...result],rows);return result;
 };
 return [rows,cold,warm,ring('contiguous'),ring('segmented')];
}
function equalIndices(actual,expected){
 assert.equal(actual.length,expected.length,'Selected index count');
 for(let i=0;i<expected.length;i++)assert.equal(actual[i],expected[i],'Selected ordinal '+i);
}
function verify(data,rows,budget){
 const expected=reference(rows,budget),first=sampleIndices(data,options(budget)),second=sampleIndices(data,options(budget));
 assert.ok(first instanceof Uint32Array);equalIndices(first,expected);equalIndices(second,expected);
 assert.equal(first.byteOffset,0);assert.equal(first.byteLength,first.buffer.byteLength);assert.notEqual(first.buffer,second.buffer);
 if(first.length)first[0]=0xffffffff;
 equalIndices(second,expected);
}
test('min-max independently preserves exact first extrema and gap representatives across storage and segmented bucket thresholds',()=>{
 let checked=0;
 for(let pattern=0;pattern<5;pattern++){
  const rows=dataset(pattern),saved=structuredClone(rows);
  for(const data of sources(rows))for(const budget of [4,5,6,7,8,9,16,17,64,127]){
   verify(data,rows,budget);checked++;
  }
  assert.deepEqual(rows,saved);
 }
 assert.equal(checked,250);
});
test('fragmented segmented sampling retains leading, interior and trailing gap representatives with long sampled runs',()=>{
 const rows=[{x:0,y:null},{x:1,y:null}];
 // Over 16,384 non-null runs forces the fragmented segmented path.
 for(let i=0;i<16385;i++){
  rows.push({x:rows.length,y:i%2?-0:0},{x:rows.length+1,y:null},{x:rows.length+2,y:null});
  if(i===1023||i===16384){
   for(let j=0;j<131;j++)rows.push({x:rows.length,y:j%19===0?7:j%23===0?-7:0});
   rows.push({x:rows.length,y:null},{x:rows.length+1,y:null});
  }
 }
 const ring=new RingBuffer(rows.length,{snapshotStorage:'segmented'}),shift=1027;
 ring.appendMany(rows.slice(-shift));ring.appendMany(rows.slice(0,-shift));ring.appendMany(rows.slice(-shift));
 const snapshot=ring.snapshot();assert.equal(cachedColumnarRuns(snapshot),undefined);
 assert.deepEqual([...snapshot],rows);
 for(const budget of [4,5,6,7,8,9,16,17,64,127])for(const data of [snapshot,rows])verify(data,rows,budget);
});
