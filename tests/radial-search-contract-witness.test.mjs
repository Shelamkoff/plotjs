import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHitIndex,buildRadialScene,createRadialChartEngine} from '../dist/index.js';
import {indexRadialTargets,indexTargets} from '../dist/hit.js';
import {arrayHits} from '../dist/hit-storage.js';

const quarter=Math.PI/2,tau=4*quarter,M=Number.MAX_VALUE;

// Explicit angular intervals, not a second invocation of PlotJS's
// scene builder. The major terminal covers exactly three quadrants.
function boundaries(kind,n){
 if(kind==='uniform')return Array.from({length:n+1},(_,i)=>tau*i/n);
 if(kind==='first-major')return [0,...Array.from({length:n+1},(_,i)=>3*quarter+quarter*i/n)];
 return [...Array.from({length:n+1},(_,i)=>quarter*i/n),tau];
}
function fixture(kind,n,unit,inner){
 const angles=boundaries(kind,n),cx=17*unit,cy=-23*unit,outer=128*unit;
 const plot={x:cx-256*unit,y:cy-256*unit,width:512*unit,height:512*unit};
 const hitTargets=angles.slice(0,-1).map((a,i)=>{
  const datum={id:'d'+(3*i+2),label:'Datum '+(3*i+2),value:i+1,color:'red'};
  return {source:{kind:'radial',datumIndex:3*i+2,datum},
   geometry:{kind:'sector',x:cx,y:cy,innerRadius:inner*unit,outerRadius:outer,startAngle:a,sweep:angles[i+1]-a}};
 });
 // All planned boundaries in this fixture are exactly reconstructible.
 for(const [i,t] of hitTargets.entries())assert.equal(t.geometry.startAngle+t.geometry.sweep,angles[i+1]);
 return {angles,cx,cy,plot,hitTargets};
}
function angleOwner(angles,dx,dy){
 const cardinal=dx===0||dy===0;
 let a=dx===0?(dy>0?quarter:3*quarter):dy===0?(dx>0?0:2*quarter):Math.atan2(dy,dx);
 if(a<0)a+=tau;
 if(!cardinal)assert.ok(angles.every(b=>Math.abs(a-b)>1e-5),'noncardinal direction must be separated from each represented boundary');
 // Forward enumeration of closed intervals, with the later paint
 // ordinal winning at every shared cardinal ray and at the turn seam.
 let ordinal=-1;
 for(let i=0;i<angles.length-1;i++){
  if(angles[i]<=a&&a<=angles[i+1]||a===0&&angles[i+1]===tau)ordinal=i;
 }
 assert.ok(ordinal>=0);
 return ordinal;
}
function target(t,distance){return {...t,distance};}
function expect(index,x,y,tolerance,wanted){
 assert.deepEqual(index.hitTest(x,y,tolerance),wanted,JSON.stringify({x,y,tolerance,wanted:wanted?.source.datumIndex}));
}

test('certified radial nearest search preserves literal cardinal seams, major terminals and exact radial gaps',()=>{
 let fixtures=0,positive=0,queries=0;
 for(const n of [64,512])for(const kind of ['uniform','first-major','last-major'])for(const exponent of [-1066,-1000,0,900,1000])for(const inner of [0,64]){
  const unit=2**exponent,{angles,cx,cy,plot,hitTargets}=fixture(kind,n,unit,inner);
  const items=arrayHits(hitTargets),fast=indexRadialTargets(items,plot);
  assert.ok(fast,'fixture must certify radial search: '+JSON.stringify({kind,n,exponent,inner}));
  const index=createHitIndex({coordinateSystem:'radial',plot,hitTargets});
  const indexes=[fast,index];
  // The unoptimized scan is checked against the same external oracle
  // on the small fixtures, not used as the expected-value generator.
  if(n===64&&exponent===0)indexes.push(indexTargets(items,plot,0));
  const last=hitTargets.at(-1),centerGap=inner*unit;
  for(const ix of indexes){
   expect(ix,cx,cy,centerGap,target(last,centerGap));
   if(inner>0)expect(ix,cx,cy,(inner-1)*unit,undefined);
   expect(ix,plot.x-unit,cy,M,undefined);
  }
  for(const [dx,dy,norm] of [[1,0,1],[0,1,1],[-1,0,1],[0,-1,1],[3,4,5],[-3,4,5],[-3,-4,5],[3,-4,5]]){
   const ordinal=angleOwner(angles,dx,dy);
   // Exact Pythagorean directions (3,4,5) and cardinal rays.
   // Their normal-scale lengths and radial gaps are integral dyadics.
   // At the subnormal scale only exercise containment, not a unique
   // positive-distance winner: other angular distances may round equal.
   const radii=exponent===-1066?[80]:[40,80,160];
   if(norm===1)radii.push(64,128);
   for(const radius of radii){
    const k=radius/norm,x=cx+dx*k*unit,y=cy+dy*k*unit;
    const gap=Math.max(0,inner-radius,radius-128),distance=gap*unit;
    const wanted=target(hitTargets[ordinal],distance);
    for(const ix of indexes){
     expect(ix,x,y,distance,wanted);
     expect(ix,x,y,M,wanted);
     if(gap>0){expect(ix,x,y,(gap-.5)*unit,undefined);positive++;}
     queries+=gap>0?3:2;
    }
   }
  }
  fixtures++;
 }
 assert.equal(fixtures,60);assert.ok(positive>500);assert.ok(queries>3000);
});

test('radial certification refuses different centers, inner radii and a discontinuous terminal without changing general picking',()=>{
 const {plot,hitTargets}=fixture('uniform',64,1,64);
 const valid=arrayHits(hitTargets);
 assert.ok(indexRadialTargets(valid,plot));
 const patch=(i,change)=>hitTargets.map((t,j)=>i===j?{...t,geometry:{...t.geometry,...change}}:t);
 const last=hitTargets.length-1,lastGeometry=hitTargets[last].geometry;
 const changes=[
  patch(13,{innerRadius:80}),
  patch(last,{innerRadius:80}),
  patch(13,{y:hitTargets[13].geometry.y+1}),
  patch(last,{y:lastGeometry.y+1}),
  patch(last,{startAngle:lastGeometry.startAngle+lastGeometry.sweep/4,sweep:lastGeometry.sweep*3/4})
 ];
 for(const targets of changes)assert.equal(indexRadialTargets(arrayHits(targets),plot),undefined);
 // The displaced last start leaves a true angular gap. Unlike a
 // merely rearranged model, this gap has no zero-distance candidate.
 const gapTargets=changes.at(-1),g=lastGeometry;
 const a=g.startAngle+g.sweep/8,r=96,x=g.x+r*Math.cos(a),y=g.y+r*Math.sin(a);
 const general=createHitIndex({coordinateSystem:'radial',plot,hitTargets:gapTargets});
 expect(general,x,y,0,undefined);
 // Different inner radii must also remain observable by the general
 // index: the selected original sector has a larger hole.
 const changed=createHitIndex({coordinateSystem:'radial',plot,hitTargets:changes[0]});
 const t=hitTargets[13],mid=t.geometry.startAngle+t.geometry.sweep/2;
 expect(changed,t.geometry.x+72*Math.cos(mid),t.geometry.y+72*Math.sin(mid),0,undefined);
});

test('public radial engine keeps exact cardinal hit provenance through hidden rows and a rejected frame',()=>{
 const data=Array.from({length:256},(_,i)=>({id:'s'+i,label:'Slice '+i,value:i%2===0?1:0,color:'red'}));
 const config={width:512,height:512,insets:{left:0,right:0,top:0,bottom:0},kind:'donut',innerRadiusRatio:.5,startAngle:0,hitTesting:true,data};
 let fail=false,updates=0;
 const failure=new Error('radial frame rejected');
 const chart=createRadialChartEngine(config,{render(){if(fail)throw failure;},destroy(){}});
 chart.on('update',()=>updates++);
 const scene=buildRadialScene(config),old=createHitIndex(scene),frame=chart.getFrame();
 const candidates=[[256+192,256,254],[256,256+192,64],[256-192,256,128],[256,256-192,192]];
 function check(index,x,y,datumIndex,distance=0,tolerance=0){
  const hit=index.hitTest(x,y,tolerance);
  assert.ok(hit);assert.equal(hit.distance,distance);assert.equal(hit.source.datumIndex,datumIndex);
  assert.deepEqual(hit.source.datum,data[datumIndex]);
 }
 try{
  for(const [x,y,i] of candidates){check(chart,x,y,i);check(old,x,y,i);}
  const hiddenIds=data.filter((_,i)=>i%4===0).map(d=>d.id),next={...config,hiddenIds};
  fail=true;assert.throws(()=>chart.update(next),e=>e===failure);
  assert.equal(chart.getFrame(),frame);assert.equal(updates,0);
  for(const [x,y,i] of candidates)check(chart,x,y,i);
  fail=false;chart.update(next);assert.equal(updates,1);
  assert.equal(chart.getHitTargetCount(),64);
  for(const [x,y,i] of candidates){
   check(chart,x,y,i===254?254:i+2);
   check(old,x,y,i);
  }
  check(chart,256,256,254,128,128);
  assert.equal(chart.hitTest(256,256,127),undefined);
 }finally{chart.destroy();}
});
