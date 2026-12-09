import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,NO_POINT} from '../dist/index.js';
import {mappedHits,HitList,rankHitRows} from '../dist/hit-storage.js';

// Source coordinates deliberately differ from the committed physical
// primitive coordinates. Duplicate row references retain draw order;
// synthetic vertices consume physical slots but never produce hits.
const rows=[{x:-0,y:-0,size:-0},{x:1,y:null},{x:2,y:4},{x:3,y:7,size:9}];
const marks=[
 {type:'polyline',coordinates:Float64Array.of(10,11,20,21,30,31,40,41,50,51,60,61),lineWidth:1,color:'red'},
 {type:'dots',coordinates:Float64Array.of(10,11,20,21,30,31,40,41,50,51,60,61),radius:3,color:'red'},
 {type:'circles',coordinates:Float64Array.of(10,11,1,20,21,2,30,31,3,40,41,4,50,51,5,60,61,6),color:'red'},
 {type:'rects',coordinates:Float64Array.of(10,11,1,2,20,21,2,3,30,31,3,4,40,41,4,5,50,51,5,6,60,61,6,7),color:'red'}
];
const selections=[
 {mapping:[NO_POINT,3,NO_POINT,0,3,NO_POINT],ordinals:[1,3,4],sources:[3,0,3]},
 {mapping:[0,0,2,3,2,0],ordinals:[0,1,2,3,4,5],sources:[0,0,2,3,2,0]},
 {mapping:[NO_POINT,NO_POINT,NO_POINT,NO_POINT,NO_POINT,2],ordinals:[5],sources:[2]},
 {mapping:Array(6).fill(NO_POINT),ordinals:[],sources:[]}
];
function columnSource(storage){
 if(storage==='columns')return new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN),size:Float64Array.from(rows,p=>p.size??NaN)});
 const ring=new RingBuffer(rows.length,{snapshotStorage:storage});
 ring.append({x:99,y:99,size:99});ring.appendMany(rows);return ring.snapshot();
}
function geometry(type,ordinal){
 const x=(ordinal+1)*10,y=x+1;
 if(type==='polyline')return {kind:'point',x,y};
 if(type==='dots')return {kind:'circle',x,y,radius:3};
 if(type==='circles')return {kind:'circle',x,y,radius:ordinal+1};
 return {kind:'rect',x,y,width:ordinal+1,height:ordinal+2};
}
function expected(mark,selection){return selection.ordinals.map((ordinal,i)=>({source:{kind:'cartesian',seriesId:'witness',pointIndex:selection.sources[i],point:rows[selection.sources[i]]},geometry:geometry(mark.type,ordinal)}));}

test('mapped hits preserve physical vertex addresses, source order and borrowed mapping isolation for every supported primitive',()=>{
 let checked=0;
 for(const storage of ['columns','contiguous','segmented'])for(const mark of marks)for(const selection of selections)for(const offset of [0,2]){
  const data=columnSource(storage),backing=new Uint32Array(6+offset*2).fill(NO_POINT),mapping=backing.subarray(offset,offset+6);
  mapping.set(selection.mapping);const wanted=expected(mark,selection);
  const range=mappedHits(data,'witness',mark,mapping);
  backing.fill(1); // borrowed mapping, including its original backing array
  if(!wanted.length){assert.equal(range,undefined);checked++;continue;}
  assert.equal(range.length,wanted.length);
  for(const order of [wanted.map((_,i)=>i),wanted.map((_,i)=>wanted.length-1-i)])for(const i of order){
   assert.equal(range.rowAt(i),wanted[i].source.pointIndex);
   assert.deepEqual(range.geometryAt(i),wanted[i].geometry);
   const record=range.at(i);assert.deepEqual(record,wanted[i]);
   for(const obj of [record,record.source,record.source.point,record.geometry])assert.ok(Object.isFrozen(obj));
  }
  const list=new HitList([range]);
  assert.deepEqual(list.materialize(),wanted);assert.equal(list.materialize(),list.materialize());
  assert.ok(Object.isFrozen(list.materialize()));checked++;
 }
 assert.equal(checked,96);
});

test('mapped ranges reject invalid later row references, not merely malformed first mappings',()=>{
 let checked=0;
 for(const storage of ['columns','contiguous','segmented'])for(const mark of marks){
  const data=columnSource(storage);
  for(const bad of [1,4,0xfffffffe]){
   const mapping=Uint32Array.of(0,NO_POINT,2,NO_POINT,3,bad);
   assert.throws(()=>mappedHits(data,'witness',mark,mapping),{name:'RangeError',message:/non-null point/});checked++;
  }
  assert.throws(()=>mappedHits(data,'witness',mark,Uint32Array.of(0)),{name:'TypeError',message:/Invalid pointIndices/});
  const good=mappedHits(data,'witness',mark,Uint32Array.of(NO_POINT,0,NO_POINT,2,NO_POINT,3));
  const ordered=[0,2,3];
  for(let row=0;row<=rows.length;row++)assert.equal(rankHitRows(good,row),ordered.filter(i=>i<row).length);
 }
 assert.equal(checked,36);
});
