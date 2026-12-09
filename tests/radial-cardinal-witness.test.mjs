import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildRadialScene,createHitIndex,createRadialChartEngine} from '../dist/index.js';
import {indexRadialTargets,indexTargets} from '../dist/hit.js';
import {arrayHits} from '../dist/hit-storage.js';

// Four quarter-turns, or 128 equal angular intervals. All physical
// coordinates below are integer multiples of the minimum subnormal.
// This forces the exceptional finite-segment distance path while keeping
// the ray boundaries, cardinal queries and radii exactly representable.
const m=Number.MIN_VALUE;
function fixture(n){
 return {width:128*m,height:128*m,insets:{top:0,right:0,bottom:0,left:0},kind:'donut',innerRadiusRatio:.5,
  startAngle:0,hitTesting:true,data:Array.from({length:n},(_,i)=>({id:String(i),label:'Datum '+i,value:1,color:'red'}))};
}
function expected(scene,n,ordinal,distance){
 const g={kind:'sector',x:64*m,y:64*m,innerRadius:32*m,outerRadius:64*m,startAngle:ordinal*(2*Math.PI/n),sweep:2*Math.PI/n};
 // The generated sweep is the difference of adjacent rounded boundary
 // values, not necessarily bitwise equal to the nominal angular step.
 const source={kind:'radial',datumIndex:ordinal,datum:{id:String(ordinal),label:'Datum '+ordinal,value:1,color:'red'}};
 assert.deepEqual(scene.hitTargets[ordinal].source,source);
 const geometry=scene.hitTargets[ordinal].geometry;
 assert.equal(geometry.kind,g.kind);assert.equal(geometry.x,g.x);assert.equal(geometry.y,g.y);
 assert.equal(geometry.innerRadius,g.innerRadius);assert.equal(geometry.outerRadius,g.outerRadius);
 assert.equal(geometry.startAngle,g.startAngle);
 assert.ok(Math.abs(geometry.sweep-g.sweep)<=Number.EPSILON*8);
 return {source,geometry,distance};
}
for(const n of [4,128])test('subnormal cardinal seam picks preserve the later closed interval without admitting the opposite ray ('+n+' slices)',()=>{
 const spec=fixture(n),scene=buildRadialScene(spec);
 const range=arrayHits(scene.hitTargets),scan=indexTargets(range,scene.plot,0),index=createHitIndex(scene);
 const specialized=indexRadialTargets(range,scene.plot);
 if(n===128)assert.ok(specialized,'fixture must certify radial search');
 else assert.equal(specialized,undefined);
 const chart=createRadialChartEngine(spec,{render(){},destroy(){}});
 try{
  const indexes=[scan,index,chart,...(specialized?[specialized]:[])];
  for(const [dx,dy,ordinal] of [[1,0,n-1],[0,1,n/4],[-1,0,n/2],[0,-1,3*n/4]]){
   for(const radius of [32,40,64]){
    const q=[(64+dx*radius)*m,(64+dy*radius)*m,0],wanted=expected(scene,n,ordinal,0);
    for(const ix of indexes)assert.deepEqual(ix.hitTest(...q),wanted,JSON.stringify({n,dx,dy,radius}));
   }
  }
  for(const ix of indexes){
   assert.equal(ix.hitTest(64*m,64*m,31*m),undefined);
   assert.deepEqual(ix.hitTest(64*m,64*m,32*m),expected(scene,n,n-1,32*m));
  }
 }finally{chart.destroy();}
});
test('subnormal four-sector inner gaps retain the exact tolerance and later cardinal seam source',()=>{
 const scene=buildRadialScene(fixture(4)),indexes=[createHitIndex(scene),indexTargets(arrayHits(scene.hitTargets),scene.plot,0)];
 for(const [dx,dy,ordinal] of [[1,0,3],[0,1,1],[-1,0,2],[0,-1,3]])for(const radius of [4,16,24,31]){
  const x=(64+dx*radius)*m,y=(64+dy*radius)*m,gap=32-radius,wanted=expected(scene,4,ordinal,gap*m);
  for(const index of indexes){
   assert.equal(index.hitTest(x,y,(gap-1)*m),undefined);
   assert.deepEqual(index.hitTest(x,y,gap*m),wanted);
   assert.deepEqual(index.hitTest(x,y,(gap+1)*m),wanted);
  }
 }
});
