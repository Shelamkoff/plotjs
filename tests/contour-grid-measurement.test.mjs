import test from 'node:test';
import assert from 'node:assert/strict';
import {RingBuffer} from '../dist/index.js';
import {columnarSummary} from '../dist/data.js';
import {ContourShapes} from '../dist/hit-contour.js';
import {buildPackedGrid,indexStream} from '../dist/hit.js';

const point=(i)=>({kind:'point',x:i%128,y:(i*17)%128});
const circle=(i,radius=3)=>({...point(i),kind:'circle',radius});
function checkProof(shapes,geometries){
 assert.ok(shapes);
 assert.equal(shapes.length,geometries.length);
 assert.equal(shapes.byteLength,Math.ceil(geometries.length/32)*4);
 for(let i=0;i<geometries.length;i++)assert.equal(shapes.isSingleton(i),geometries[i].kind==='circle');
}
test('ordered contour measurement collector closes and never publishes partial or incompatible proofs',()=>{
 const geometry=Array.from({length:99},(_,i)=>i%3===0?circle(i):point(i));
 const collector=ContourShapes.builder(geometry.length);
 for(let i=0;i<geometry.length;i++)collector.add(i,geometry[i]);
 const proof=collector.finish();checkProof(proof,geometry);
 assert.equal(proof.singletonRadius,3);
 assert.throws(()=>collector.add(0,point(0)),/closed/);
 assert.throws(()=>collector.finish(),/closed/);
 for(const length of [-1,.5,Infinity,0x100000000])assert.throws(()=>ContourShapes.builder(length),RangeError);
 const partial=ContourShapes.builder(3);partial.add(0,point(0));assert.equal(partial.finish(),undefined);
 assert.throws(()=>partial.add(1,point(1)),/closed/);
 const ordered=ContourShapes.builder(1);
 assert.throws(()=>ordered.add(1,point(1)),/order/);
 ordered.add(0,point(0));assert.throws(()=>ordered.add(0,point(0)),/order/);
 checkProof(ordered.finish(),[point(0)]);
 const incompatible=ContourShapes.builder(3);
 incompatible.add(0,circle(0,3));incompatible.add(1,circle(1,4));incompatible.add(2,point(2));
 assert.equal(incompatible.finish(),undefined);
 const wrong=ContourShapes.builder(1);wrong.add(0,{kind:'rect',x:0,y:0,width:1,height:1});
 assert.equal(wrong.finish(),undefined);
});
const plot={x:0,y:0,width:128,height:128};
function fixture(n,fragmented=true,radius=3,invalid=false){
 const ring=new RingBuffer(n,{snapshotStorage:'segmented'});
 ring.appendMany(Array.from({length:n},(_,i)=>({x:i,y:fragmented&&i%7===6?null:1})));
 const data=ring.snapshot(),rows=Array.from({length:n},(_,i)=>i).filter(i=>!fragmented||i%7!==6);
 assert.equal(data.length,n);
 const geometry=rows.map((row,i)=>i%3===0?circle(row,invalid&&i===3?radius+1:radius):point(row));
 let reads=0;
 const targets={length:rows.length,rowAt:i=>rows[i],geometryAt(i){reads++;return geometry[i];},at:i=>({source:{kind:'cartesian',seriesId:'a',pointIndex:rows[i],point:data.at(rows[i])},geometry:geometry[i]})};
 return {data,targets,geometry,reads:()=>reads};
}
function verifyGrid(g,geometry,targets){
 const packed=buildPackedGrid(targets,plot,g.n),cells=g.n*g.n;
 assert.ok(packed);assert.equal(g.base,0);
 // Integer fixture coordinates/radii and a 128-pixel square make
 // this cell oracle exact. Do not derive expected coverage from the
 // production packed-grid builder, which shares the measured path.
 const expected=Array.from({length:cells+1},()=>[]);
 const cell=v=>Math.min(g.n-1,Math.floor(v*g.n/128));
 let multi=false,total=0;
 for(const [i,shape] of geometry.entries()){
  const radius=shape.kind==='circle'?shape.radius:0;
  const left=shape.x-radius,right=shape.x+radius,top=shape.y-radius,bottom=shape.y+radius;
  if(right<0||left>128||bottom<0||top>128)continue;
  const l=cell(Math.max(0,left)),r=cell(Math.min(128,right)),t=cell(Math.max(0,top)),b=cell(Math.min(128,bottom));
  const size=(r-l+1)*(b-t+1);
  if(size>64){expected[cells].push(i);total++;}
  else{
   multi||=size>1;total+=size;
   for(let row=t;row<=b;row++)for(let col=l;col<=r;col++)expected[row*g.n+col].push(i);
  }
 }
 assert.equal(g.memberships,total);assert.equal(g.hasMultiCell,multi);
 for(let i=0;i<=cells;i++){
  const want=Uint32Array.from(expected[i]),actual=(i===cells?g.spill:g.bins[i])??new Uint32Array();
  assert.deepEqual(actual,want,'cell '+i);
  assert.deepEqual(packed.ids.subarray(packed.offsets[i],packed.offsets[i+1]),want);
 }
 checkProof(g.contourShapes,geometry);
}
test('large cold fragmented contour measures geometry once and includes clipped singleton shapes',()=>{
 const {data,targets,geometry,reads}=fixture(80003);
 assert.equal(columnarSummary(data).runs,undefined);
 geometry[0]=circle(-1000);
 geometry[1]={kind:'circle',x:-1000,y:-1000,radius:3};
 const indexed=indexStream('line',data,targets,plot);
 assert.ok(indexed.stream);assert.equal(reads(),targets.length,'shape proof must not reread geometry');
 verifyGrid(indexed.stream,geometry,targets);
 assert.equal(indexed.stream.contourShapes.singletonRadius,3);
 assert.ok(indexed.stream.contourShapes.isSingleton(1));
 assert.equal(indexed.stream.spill.includes(1),false);
 assert.ok(indexed.stream.bins.every(bucket=>!bucket?.includes(1)));
});
test('coarsened grid attempts publish only the final complete proof',()=>{
 const {data,targets,geometry,reads}=fixture(80003,true,8);
 // A tight membership budget forces a lower resolution. At n=1 each
 // admitted shape has exactly one membership, so a valid grid exists.
 const limit=targets.length;
 const indexed=indexStream('line',data,targets,plot,undefined,limit),g=indexed.stream;
 assert.ok(g);assert.ok(g.n<Math.ceil(Math.sqrt(targets.length/16)));
 assert.ok(reads()>targets.length);assert.ok(g.memberships<=limit);
 verifyGrid(g,geometry,targets);
 assert.equal(g.contourShapes.singletonRadius,8);
});
test('ordinary, bounded and incompatible streams retain admission semantics',()=>{
 const small=fixture(1025),bounded=fixture(80003,false),bad=fixture(80003,true,3,true);
 for(const f of [small,bounded,bad]){
  const g=indexStream('line',f.data,f.targets,plot).stream;
  assert.ok(g);assert.equal(g.contourShapes,undefined);assert.equal(f.reads(),f.targets.length);
 }
 const f=fixture(80003);
 const g=indexStream('scatter',f.data,f.targets,plot).stream;
 assert.ok(g);assert.equal(g.contourShapes,undefined);assert.equal(f.reads(),f.targets.length);
});
