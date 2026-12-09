import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RingBuffer,createChartEngine,buildScene,createHitIndex} from '../dist/index.js';

for(const snapshotStorage of ['contiguous','segmented'])for(const orientation of ['vertical','horizontal']){
 test(`wrapped scatter retains literal geometry, exact source rows and detached hits (${snapshotStorage}, ${orientation})`,()=>{
  const n=1024,ring=new RingBuffer(n,{snapshotStorage});
  const expired={x:20,y:80,size:0},tie={x:40,y:60,size:1},gap={x:25,y:null,size:2};
  const rows=[expired,tie,gap,...Array.from({length:n-4},(_,i)=>({x:10,y:10,size:i+3})),{x:40,y:60,size:n-1}];
  ring.appendMany(rows);
  const config=data=>({width:240,height:240,insets:{left:20,right:20,top:20,bottom:20},orientation,hitTesting:true,
   xAxis:{domain:[0,100],viewport:[0,100]},yAxis:{domain:[0,100],viewport:[0,100]},series:[{id:'a',kind:'scatter',data,style:{radius:4}}]});
  // Fixed 200px plot, 2px per unit, no projection derived from the library.
  const positions=orientation==='vertical'?[[60,60],[100,100],[40,200],[160,180]]:[[180,60],[140,100],[40,40],[60,160]];
  const target=(pointIndex,point,[x,y])=>({source:{kind:'cartesian',seriesId:'a',pointIndex,point},geometry:{kind:'circle',x,y,radius:4}});
  const hit=(pointIndex,point,p,distance=0)=>({...target(pointIndex,point,p),distance});
  const [gone,shared,filler,fresh]=positions;
  const initial=config(ring.snapshot()),renderError=Error('candidate rejected');let fail=false;
  const chart=createChartEngine(initial,{render(){if(fail)throw renderError;},destroy(){}});
  try{
   const check=(index,p,expected,tolerance=0)=>assert.deepEqual(index.hitTest(...p,tolerance),expected);
   const oldScene=chart.getScene(),oldIndex=createHitIndex(oldScene),oldFrame=chart.getFrame();
   assert.deepEqual(oldScene.plot,{x:20,y:20,width:200,height:200});
   assert.equal(chart.getHitTargetCount(),n-1);
   assert.deepEqual(chart.getHitTargetAt(0),target(0,expired,gone));
   assert.deepEqual(chart.getHitTargetAt(2),target(3,rows[3],filler));
   const oldWinner=hit(n-1,rows.at(-1),shared);
   check(chart,gone,hit(0,expired,gone));check(chart,shared,oldWinner);
   check(chart,[shared[0]+7,shared[1]],undefined,2);
   check(chart,[shared[0]+7,shared[1]],{...oldWinner,distance:3},3);
   const added={x:70,y:20,size:n},latest={x:40,y:60,size:n+1};
   ring.appendMany([added,latest]);const next=config(ring.snapshot());
   fail=true;assert.throws(()=>chart.update(next),e=>e===renderError);
   assert.equal(chart.getFrame(),oldFrame);check(chart,gone,hit(0,expired,gone));check(chart,shared,oldWinner);
   fail=false;chart.update(next);
   const expectedRows=rows.slice(2).concat(added,latest);
   const expectedTargets=expectedRows.flatMap((p,i)=>p.y===null?[]:[target(i,p,p.size===n?fresh:p.x===40?shared:filler)]);
   for(const scene of [chart.getScene(),buildScene(config(expectedRows)),buildScene(next)]){
    assert.deepEqual(scene.hitTargets,expectedTargets);
    assert.equal(scene.marks.length,1);assert.equal(scene.marks[0].type,'dots');assert.equal(scene.marks[0].radius,4);
    assert.deepEqual(scene.marks[0].coordinates,Float64Array.from(expectedTargets.flatMap(t=>[t.geometry.x,t.geometry.y])));
   }
   assert.equal(chart.getHitTargetCount(),expectedTargets.length);
   for(let i=0;i<expectedTargets.length;i++)assert.deepEqual(chart.getHitTargetAt(i),expectedTargets[i]);
   assert.equal(chart.getHitTargetAt(n-1),undefined);
   const winner=hit(n-1,latest,shared);
   for(const index of [chart,createHitIndex(buildScene(next))]){
    check(index,gone,undefined);check(index,fresh,hit(n-2,added,fresh));check(index,shared,winner);
    check(index,[shared[0]+7,shared[1]],undefined,2);
    check(index,[shared[0]+7,shared[1]],{...winner,distance:3},3);
   }
   check(oldIndex,gone,hit(0,expired,gone));check(oldIndex,shared,oldWinner);check(oldIndex,fresh,undefined);
  }finally{chart.destroy();}
 });
}
