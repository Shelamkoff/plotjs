import test from 'node:test';
import assert from 'node:assert/strict';
import {dirtyRegion} from '../benchmarks/canvas-prefix-region.mjs';
const dots=(rows,radius=2)=>({type:'dots',radius,coordinates:Float64Array.from(rows.flat())});
const circles=rows=>({type:'circles',coordinates:Float64Array.from(rows.flat())});
const rects=rows=>({type:'rects',coordinates:Float64Array.from(rows.flat())});
test('prefix dirty region includes both old and new primitive bounds with outward device padding',()=>{
 const old=[dots([[10.25,20.5]],2.25),rects([[12,21,3,7]])],next=[circles([[30.25,40.5,4.25]])];
 // x: 8*1.25 to 34.5*1.25, y: 18.25*2 to 44.75*2
 assert.deepEqual(dirtyRegion(old,next,100,100,1.25,2),{x:6,y:32,width:42,height:62});
 assert.deepEqual(dirtyRegion(next,old,100,100,1.25,2),dirtyRegion(old,next,100,100,1.25,2));
 assert.deepEqual(dirtyRegion([dots([[0,0]])],[],100,100,1,1),{x:0,y:0,width:6,height:6});
 assert.deepEqual(dirtyRegion([],[rects([[98,98,8,8]])],100,100,1,1),{x:94,y:94,width:6,height:6});
 assert.equal(dirtyRegion([],[],100,100,1,1),null);
 assert.equal(dirtyRegion([dots([[-50,50]])],[],100,100,1,1),null);
});
test('prefix dirty region rejects unsupported, malformed, extreme and over-budget primitive bounds',()=>{
 for(const bad of [
  {type:'polyline',coordinates:Float64Array.of(1,2,3,4)},dots([[1,2]],0),
  circles([[1,2,-1]]),dots([[NaN,2]]),circles([[2**20,1,2]]),
  rects([[1,2,-3,4]]),{type:'rects',coordinates:Float64Array.of(1,2,3)},
  dots(Array.from({length:2049},()=>[1,2]))
 ])assert.equal(dirtyRegion([], [bad],100,100,1,1),undefined);
 assert.equal(dirtyRegion([dots([[2**19,20]])],[],100,100,4,1),undefined);
 assert.equal(dirtyRegion([],[],100,100,Infinity,1),undefined);
 assert.equal(dirtyRegion([],[],100,100,0,1),undefined);
 assert.equal(dirtyRegion([],[],8193,100,1,1),undefined);
});
test('bounded random dirty regions enclose every intersecting old and new primitive',()=>{
 let seed=1729;
 const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
 for(let t=0;t<1000;t++){
  const sx=.5+rand()*2.5,sy=.5+rand()*2.5;
  const rows=Array.from({length:12},()=>[-50+rand()*200,-50+rand()*200,.1+rand()*12]);
  const region=dirtyRegion([circles(rows.slice(0,6))],[circles(rows.slice(6))],100,100,sx,sy);
  assert.notEqual(region,undefined);
  for(const [x,y,r] of rows){
   const l=Math.max(0,(x-r)*sx),u=Math.min(100,(x+r)*sx),a=Math.max(0,(y-r)*sy),b=Math.min(100,(y+r)*sy);
   if(u<=l||b<=a)continue;
   assert.ok(region);
   assert.ok(region.x<=l&&region.y<=a&&region.x+region.width>=u&&region.y+region.height>=b);
  }
 }
});

test('experimental dirty-region guard preserves exact scalar and backing-store boundaries',()=>{
 const before=[dots([[10,10]],1)],after=[rects([[20,30,0,0]])];
 assert.deepEqual(dirtyRegion(before,after,8192,8192,2,3),{x:14,y:23,width:30,height:71});
 const repeated=dots(Array.from({length:2048},()=>[10,20]),1);
 assert.deepEqual(dirtyRegion([], [repeated],100,100,1,1),{x:5,y:15,width:10,height:10});
 assert.equal(dirtyRegion([repeated],[dots([[10,20]],1)],100,100,1,1),undefined);
 assert.deepEqual(dirtyRegion([], [rects([[0,0,0,0]])],100,100,1,1),{x:0,y:0,width:4,height:4});
 assert.equal(dirtyRegion([], [rects([[-5,-5,0,0]])],100,100,1,1),null);
 for(const [width,height,sx,sy] of [[8193,100,1,1],[100,8193,1,1],[0,100,1,1],[100,1.5,1,1],[100,100,2**-21,1],[100,100,1,2**21]]){
  assert.equal(dirtyRegion(before,after,width,height,sx,sy),undefined);
 }
});
