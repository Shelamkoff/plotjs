import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,buildScene,createChartEngine} from '../dist/index.js';

const rows=Object.freeze([{x:0,y:null},{x:2,y:2},{x:4,y:4},{x:6,y:6},{x:8,y:null}].map(Object.freeze));
function source(storage){
 if(storage==='rows')return rows;
 if(storage==='columns')return new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN)});
 const ring=new RingBuffer(rows.length,{snapshotStorage:storage});
 ring.append({x:-1,y:-1});ring.appendMany(rows);return ring.snapshot();
}
const xAxis={domain:[0,8],viewport:[2,6]},yAxis={domain:[0,8],viewport:[0,8]};
const invalid=[
 ...[null,[2],[2,6,7]].map(viewport=>[{xAxis:{...xAxis,viewport}},'TypeError',/Viewport must be a pair/]),
 ...[[2,2],[6,2],[-1,6],[2,9],[2,Infinity],[2,NaN]].map(viewport=>[{xAxis:{...xAxis,viewport}},'RangeError',/Viewport must ascend within the full domain/]),
 [{xAxis:{domain:[1,7],viewport:[2,6]}},'RangeError',/Value outside fixed domain/],
 [{xAxis:{scale:'time',domain:[0,8],viewport:[2.5,6]}},'RangeError',/Expected integral UTC epoch milliseconds/],
 [{xAxis:{scale:'category',categories:['a','b','c','d','e','f','g','h','i'],viewport:[2,9]}},'RangeError',/Viewport must ascend within the full domain/],
 [{xAxis:{scale:'log',domain:[1,8],viewport:[2,6]}},'RangeError',/Log axis values must be positive/],
 [{yAxis:{...yAxis,viewport:[0,9]}},'RangeError',/Viewport must ascend within the full domain/]
];
const coords={vertical:{initial:[32,224,160,160,288,96],next:[-96,224,32,160,160,96]},horizontal:{initial:[96,32,160,160,224,288],next:[96,-96,160,32,224,160]}};
function expectedTargets(coordinates){
 return [1,2,3].map((pointIndex,i)=>({source:{kind:'cartesian',seriesId:'a',pointIndex,point:rows[pointIndex]},geometry:{kind:'circle',x:coordinates[2*i],y:coordinates[2*i+1],radius:2}}));
}
function verify(scene,orientation,domain,coordinates){
 assert.deepEqual(scene.plot,{x:32,y:32,width:256,height:256});
 assert.deepEqual(scene.navigation.x,{kind:'linear',fullDomain:[0,8],domain,range:[32,288]});
 assert.equal(scene.orientation,orientation);
 assert.equal(scene.marks.length,1);assert.equal(scene.marks[0].type,'dots');assert.equal(scene.marks[0].radius,2);
 assert.deepEqual([...scene.marks[0].coordinates],coordinates);
 assert.deepEqual(scene.hitTargets,expectedTargets(coordinates));
}
for(const storage of ['rows','columns','contiguous','segmented'])for(const orientation of ['vertical','horizontal'])test('rejected viewport candidates preserve the committed scene and permit recovery ('+storage+', '+orientation+')',()=>{
 const spec={width:320,height:320,insets:{left:32,right:32,top:32,bottom:32},hitTesting:true,orientation,xAxis,yAxis,series:[{id:'a',kind:'scatter',data:source(storage),style:{radius:2}}]};
 const {initial,next}=coords[orientation];let renders=0,updates=0,disposed=0;
 const chart=createChartEngine(spec,{render(){renders++;},destroy(){disposed++;}});
 chart.on('update',()=>updates++);
 try{
  const frame=chart.getFrame(),scene=chart.getScene(),wanted=expectedTargets(initial),query=[160,160,0];
  verify(scene,orientation,[2,6],initial);
  assert.deepEqual(chart.hitTest(...query),{...wanted[1],distance:0});
  // Even the missing-Y rows at X=0 and X=8 participate in the full X
  // domain. The invalid fixed/log domains above cannot ignore them.
  for(const [patch,name,message] of invalid){
   assert.throws(()=>chart.update({...spec,width:448,...patch}),{name,message});
   assert.deepEqual([renders,updates,disposed],[1,0,0]);
   assert.equal(chart.getFrame(),frame);assert.deepEqual(chart.getScene(),scene);
   assert.equal(chart.getHitTargetCount(),3);
   for(const [i,target] of wanted.entries())assert.deepEqual(chart.getHitTargetAt(i),target);
   assert.deepEqual(chart.hitTest(...query),{...wanted[1],distance:0});
  }
  const recovered={...spec,xAxis:{domain:[0,8],viewport:[4,8]}};
  chart.update(recovered);assert.notEqual(chart.getFrame(),frame);
  verify(chart.getScene(),orientation,[4,8],next);verify(buildScene(recovered),orientation,[4,8],next);
  const expected=expectedTargets(next);
  assert.deepEqual([renders,updates,disposed],[2,1,0]);
  assert.equal(chart.hitTest(...query),undefined);
  assert.deepEqual(chart.hitTest(next[2],next[3],0),{...expected[1],distance:0});
  verify(scene,orientation,[2,6],initial);
 }finally{chart.destroy();}
 assert.equal(disposed,1);
});
