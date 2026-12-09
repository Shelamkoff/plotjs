import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer} from '../dist/index.js';
import {FragmentedContourHitRange,HitList,rankHitRows} from '../dist/hit-storage.js';

// Derive expected records from the original FIFO rows and explicitly
// generated geometry, not from either production contour builder.
const rows=Array.from({length:3080},(_,i)=>({x:i,y:i%11===0||i%11===2||i%11===3||i%11===8?null:i%2?-0:i%31,...(i%7===0?{}:{size:i%3===0?-0:i})}));
function fixture(input,stride,area){
 const marks=[],expected=[],indices=[];
 for(let start=0;start<input.length;){
  if(input[start].y===null){start++;continue;}
  let end=start+1;while(end<input.length&&input[end].y!==null)end++;
  const count=end-start,single=count===1,coordinates=[];
  if(area&&!single)marks.push({type:'polygon',color:'red',coordinates:new Float64Array(count*2+4).fill(-999)});
  for(let i=start;i<end;i++){
   if(i>start)for(let k=1;k<stride;k++)coordinates.push(-10000-i,-20000-k);
   const x=2*i+1,y=3*i+2;coordinates.push(x,y);indices.push(i);
   expected.push({source:{kind:'cartesian',seriesId:'a',pointIndex:i,point:input[i]},geometry:single?{kind:'circle',x,y,radius:3}:{kind:'point',x,y}});
  }
  marks.push(single?{type:'dots',color:'red',radius:3,coordinates:Float64Array.from(coordinates)}:{type:'polyline',color:'red',lineWidth:1,coordinates:Float64Array.from(coordinates)});
  start=end;
 }
 return {marks,expected,indices};
}
function verify(range,expected,indices,length){
 assert.equal(range.length,expected.length);
 let rank=0;
 for(let row=0;row<=length;row++){
  assert.equal(rankHitRows(range,row),rank);
  if(indices[rank]===row)rank++;
 }
 for(const order of [indices.map((_,i)=>i),indices.map((_,i)=>indices.length-1-i),indices.flatMap((_,i)=>i%2===0?[i]:[]).concat(indices.flatMap((_,i)=>i%2===1?[i]:[]))]){
  for(const i of order){
   assert.equal(range.rowAt(i),indices[i]);assert.deepEqual(range.geometryAt(i),expected[i].geometry);
   const record=range.at(i);assert.deepEqual(record,expected[i]);
   for(const obj of [record,record.source,record.source.point,record.geometry])assert.ok(Object.isFrozen(obj));
  }
 }
}
function snapshots(){
 const n=2051,ring=new RingBuffer(n,{snapshotStorage:'segmented'});
 ring.appendMany(rows.slice(0,n));const old=ring.snapshot();ring.appendMany(rows.slice(n));
 const next=ring.snapshot();return [[old,rows.slice(0,n)],[next,rows.slice(-n)]];
}
test('fragmented contours use the original vertex and current source row across segmented wraps and nested slices',()=>{
 let count=0;
 for(const [data,input] of snapshots())for(const [stride,area] of [[1,false],[2,false],[3,false],[1,true]]){
  const {marks,expected,indices}=fixture(input,stride,area),range=new FragmentedContourHitRange(data,'a',marks,stride,area);
  assert.equal(range.descriptorBytes,8*marks.filter(m=>m.type!=='polygon').length);
  verify(range,expected,indices,input.length);
  for(const [start,end] of [[0,0],[0,1],[1,2],[31,65],[range.length-33,range.length],[0,range.length]]){
   const slice=new HitList([range]).slice(start,end);
   verify(slice,expected.slice(start,end),indices.slice(start,end),input.length);
   if(slice.length>2){const nested=new HitList([slice]).slice(1,slice.length-1);verify(nested,expected.slice(start+1,end-1),indices.slice(start+1,end-1),input.length);}
  }
  count++;
 }
 assert.equal(count,8);
});
test('fragmented contour construction rejects mismatched mark kinds even with correct buffer lengths',()=>{
 const [data,input]=snapshots()[1];
 for(const [stride,area] of [[1,false],[2,false],[3,false],[1,true]]){
  const {marks,expected}=fixture(input,stride,area);
  const dot=marks.findIndex(m=>m.type==='dots'),line=marks.findIndex(m=>m.type==='polyline');
  assert.ok(dot>=0&&line>=0);
  const changed=(index,mark)=>marks.map((m,i)=>i===index?mark:m);
  for(const malformed of [changed(dot,{...marks[dot],type:'polyline',lineWidth:1}),changed(line,{...marks[line],type:'dots',radius:3}),changed(line,{...marks[line],coordinates:marks[line].coordinates.subarray(0,-2)}),marks.slice(0,-1),[...marks,marks[dot]]]){
   assert.throws(()=>new FragmentedContourHitRange(data,'a',malformed,stride,area),{name:'Error',message:/Invalid fragmented/});
  }
  const recovered=new FragmentedContourHitRange(data,'a',marks,stride,area);
  assert.equal(recovered.length,expected.length);assert.deepEqual(recovered.at(recovered.length-1),expected.at(-1));
 }
});
