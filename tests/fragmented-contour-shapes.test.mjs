import test from 'node:test';
import assert from 'node:assert/strict';
import {ContourShapes} from '../dist/hit-contour.js';
import {RingBuffer,createRegistry,createHitIndex,buildScene} from '../dist/index.js';
import {columnarSummary} from '../dist/data.js';
import {buildCachedScene} from '../dist/scene.js';
import {carryStreamGrids,createCachedHitIndex,buildPackedGrid} from '../dist/hit.js';

const geometry=(singleton,radius=3)=>singleton?{kind:'circle',x:1,y:2,radius}:{kind:'point',x:1,y:2};
function range(flags,read=()=>{}){
 return {length:flags.length,geometryAt(i){read(i);return geometry(flags[i]);}};
}
function verifyShapes(shapes,flags){
 assert.ok(shapes);assert.equal(shapes.length,flags.length);
 assert.equal(shapes.byteLength,Math.ceil(flags.length/32)*4);
 for(let i=0;i<flags.length;i++)assert.equal(shapes.isSingleton(i),flags[i],'ordinal '+i);
}
test('ordinal shape bitmap shifts across words, edits only changed boundaries and tail, and owns its bits',()=>{
 let seed=0x5ca149;
 const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
 for(let trial=0;trial<180;trial++){
  const n=1+Math.floor(random()*2049),flags=Array.from({length:n},()=>random()<.37);
  const old=ContourShapes.collect(range(flags));verifyShapes(old,flags);
  assert.throws(()=>old.isSingleton(-1),RangeError);assert.throws(()=>old.isSingleton(n),RangeError);assert.throws(()=>old.isSingleton(.5),RangeError);
  const removed=Math.min(n-1,[0,1,31,32,33,255,256,Math.floor(random()*n)][trial%8]);
  const retained=n-removed,tail=Array.from({length:Math.floor(random()*129)},()=>random()<.4);
  const next=flags.slice(removed).concat(tail),firstChanged=trial%3===0,lastChanged=trial%5===0;
  if(firstChanged)next[0]=!next[0];
  if(lastChanged&&(!firstChanged||retained>1))next[retained-1]=!next[retained-1];
  const reads=[];
  const shapes=old.advance(removed,retained,range(next,i=>reads.push(i)),firstChanged,lastChanged);
  verifyShapes(shapes,next);verifyShapes(old,flags);
  const expectedReads=[...(firstChanged?[0]:[]),...(lastChanged&&(!firstChanged||retained>1)?[retained-1]:[]),...tail.map((_,i)=>retained+i)];
  assert.deepEqual(reads,expectedReads);
  assert.equal(old.advance(0,n,range(flags,()=>{throw Error('Unexpected shape read');}),false,false),old);
 }
 const old=ContourShapes.collect(range([false,true,false]));
 assert.equal(ContourShapes.collect({length:2,geometryAt:i=>geometry(true,i+1)}),undefined);
 assert.equal(ContourShapes.collect({length:1,geometryAt:()=>({kind:'rect',x:1,y:1,width:1,height:1})}),undefined);
 assert.equal(old.advance(1,2,{length:3,geometryAt:()=>geometry(true,4)},false,false),undefined);
 for(const args of [[-1,4],[1,1],[.5,2.5],[1,3]])assert.throws(()=>old.advance(...args,range([false,true]),false,false),RangeError);
});
function compare(index,scene){
 const p=scene.plot,oracle=createHitIndex(scene);
 for(const q of [[p.x,p.y,0],[p.x+p.width*.42,p.y+p.height*.64,6],[p.x+p.width/2,p.y+p.height/2,Number.MAX_VALUE],...[0,1,scene.hitTargets.length-1].flatMap(i=>{const g=scene.hitTargets[i]?.geometry;return g&&g.x>=p.x&&g.x<=p.x+p.width&&g.y>=p.y&&g.y<=p.y+p.height?[[g.x,g.y,0]]:[];})])assert.deepEqual(index.hitTest(...q),oracle.hitTest(...q));
}
function verifyGrid(g,plot,rows){
 const packed=buildPackedGrid(g.targets,plot,g.n);assert.ok(packed);
 const cells=g.n**2;
 for(let i=0;i<=cells;i++)assert.deepEqual((i===cells?g.spill:g.bins[i])??new Uint32Array(),Uint32Array.from(packed.ids.subarray(packed.offsets[i],packed.offsets[i+1]),v=>v+g.base));
 // Real source rows, not generated marks, define singleton contours.
 const ordinals=rows.flatMap((p,i)=>p.y===null?[]:[i]);
 const flags=ordinals.map(i=>(i===0||rows[i-1].y===null)&&(i===rows.length-1||rows[i+1].y===null));
 assert.equal(g.targets.length,ordinals.length);
 for(const [i,row] of ordinals.entries()){
  assert.equal(g.targets.rowAt(i),row);
  assert.equal(g.targets.geometryAt(i).kind,flags[i]?'circle':'point');
 }
 verifyShapes(g.contourShapes,flags);
 for(const i of [0,1,31,32,Math.floor(ordinals.length/2),ordinals.length-1]){
  const pointIndex=ordinals[i];
  assert.deepEqual(g.targets.at(i).source,{kind:'cartesian',seriesId:'a',pointIndex,point:rows[pointIndex]});
 }
}
test('large fragmented Line, Step Line and Area detach old geometry across skipped commits and singleton boundary changes',()=>{
 const n=84004;
 for(const kind of ['line','step-line','area']){
  const ring=new RingBuffer(n,{snapshotStorage:'segmented'}),registry=createRegistry(),cache=new WeakMap();
  const row=i=>({x:i<2?20:50,y:i!==n&&(i%12===2||i%12===4)?null:50,size:i});
  let rows=Array.from({length:n},(_,i)=>row(i)),cursor=n;
  ring.appendMany(rows);
  const cfg=data=>({width:800,height:450,xAxis:{domain:[0,100],viewport:[25,75]},yAxis:{domain:[0,100]},hitTesting:true,series:[{id:'a',kind,data,...(kind==='step-line'?{step:'middle'}:{}),style:{radius:100}}]});
  let b=buildCachedScene(cfg(ring.snapshot()),registry),key=()=>b.geometry.get('a').key;
  const before=b,firstIndex=createCachedHitIndex(b,cache),first=cache.get(key()).stream;
  assert.equal(columnarSummary(ring.snapshot()).runs,undefined);assert.ok(first.targets.length>=65536);verifyGrid(first,b.scene.plot,rows);
  for(const [batch,query] of [[1,true],[17,false],[31,false],[33,true],[1025,true]]){
   const old=b,cached=cache.get(key()),oldShapes=cached.seed?.shapes??cached.stream.contourShapes;
   const tail=Array.from({length:batch},(_,i)=>row(cursor+i));cursor+=batch;
   ring.appendMany(tail);rows=rows.concat(tail).slice(-n);
   b=buildCachedScene(cfg(ring.snapshot()),registry,old);carryStreamGrids(old,b,cache);
   const detached=cache.get(key());assert.ok(detached?.seed);assert.equal(detached.seed.shapes,oldShapes);
   assert.equal(detached.stream,undefined);assert.equal(detached.index,undefined);
   if(query){
    const index=createCachedHitIndex(b,cache),g=cache.get(key()).stream;
    assert.ok(g.base>0);verifyGrid(g,b.scene.plot,rows);
    if(batch===1){assert.equal(g.targets.geometryAt(0).kind,'circle');assert.equal(g.targets.geometryAt(g.targets.length-2).kind,'point');}
    compare(index,b.scene);
    // Compare against ordinary row build, independently of the shape map.
    assert.deepEqual(b.scene,buildScene(cfg(rows)));
   }
  }
  compare(firstIndex,before.scene);
 }
});
