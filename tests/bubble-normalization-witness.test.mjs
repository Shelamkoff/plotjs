import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,createChartEngine,createHitIndex,buildScene} from '../dist/index.js';
import {columnarBubbleVisibility} from '../dist/bubble-size.js';

const m=Number.MIN_VALUE;
const insets={top:32,right:32,bottom:32,left:32};
function sources(rows){
 const column=new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN),size:Float64Array.from(rows,p=>p.size??NaN)});
 const result=[column];
 for(const snapshotStorage of ['contiguous','segmented']){
  const ring=new RingBuffer(rows.length,{snapshotStorage});ring.append({x:0,y:null});ring.appendMany(rows);
  const data=ring.snapshot();assert.deepEqual([...data],rows);result.push(data);
 }
 return result;
}
function config(data,orientation,hitTesting,style,sizeDomainMax){
 return {width:192,height:192,insets,orientation,hitTesting,xAxis:{domain:[0,16],viewport:[0,16]},yAxis:{domain:[0,16],viewport:[0,16]},
  series:[{id:'a',kind:'bubble',data,style,sizeDomainMax}]};
}
function center(point,orientation){return orientation==='horizontal'?[32+8*point.y,32+8*point.x]:[32+8*point.x,160-8*point.y];}
function expected(rows,radii,orientation){
 const hits=[],coordinates=[];
 for(const [pointIndex,point] of rows.entries()){
  const radius=radii[pointIndex];if(radius===0)continue;
  assert.ok(point.y!==null&&radius>0);
  const [x,y]=center(point,orientation);coordinates.push(x,y,radius);
  hits.push({source:{kind:'cartesian',seriesId:'a',pointIndex,point},geometry:{kind:'circle',x,y,radius}});
 }
 return {hits,marks:coordinates.length?[{type:'circles',color:'red',coordinates:Float64Array.from(coordinates)}]:[]};
}
function verify(scene,wanted,hitTesting){
 assert.deepEqual(scene.plot,{x:32,y:32,width:128,height:128});
 assert.deepEqual(scene.navigation.x,{kind:'linear',fullDomain:[0,16],domain:[0,16],range:[32,160]});
 assert.deepEqual(scene.marks,wanted.marks);
 assert.deepEqual(scene.hitTargets,hitTesting?wanted.hits:undefined);
}
function query(index,hits,queries){
 for(const [x,y] of queries){
  // The chosen queries are integer pixel centers or axis-aligned
  // offsets. Subnormal radii can only contain exact-center queries.
  const winner=hits.findLast(({geometry:g})=>g.x===x?Math.abs(g.y-y)<=g.radius:g.y===y&&Math.abs(g.x-x)<=g.radius);
  assert.deepEqual(index.hitTest(x,y,0),winner?{...winner,distance:0}:undefined);
 }
}
function current(chart,wanted,queries,hitTesting){
 verify(chart.getScene(),wanted,hitTesting);
 if(hitTesting){
  assert.equal(chart.getHitTargetCount(),wanted.hits.length);
  for(const [i,t] of wanted.hits.entries())assert.deepEqual(chart.getHitTargetAt(i),t);
  query(chart,wanted.hits,queries);
 }
}

test('changing only the effective size domain reclassifies subnormal radii on the same immutable source',()=>{
 const rows=[{x:2,y:4,size:1},{x:4,y:4,size:4},{x:6,y:4,size:9},{x:8,y:4,size:16},{x:10,y:4,size:-0},{x:12,y:null,size:-1},{x:14,y:4,size:0}];
 // With radius m and domain 16, sizes 1 and 4 round to zero
 // (the latter is exactly the half-quantum tie), while 9 and 16
 // round to m. Domain 36 instead makes size 9 the zero tie.
 // All four parameter pairs have both visible and invisible sizes.
 const cases=[{domain:16,radius:m,values:[0,0,m,m,0,0,0]},
  {domain:36,radius:m,values:[0,0,0,m,0,0,0]},
  {domain:36,radius:2*m,values:[0,m,m,m,0,0,0]},
  {domain:16,radius:2*m,values:[0,m,2*m,2*m,0,0,0]}];
 let checked=0;
 for(const data of sources(rows))for(const orientation of ['vertical','horizontal'])for(const hitTesting of [false,true]){
  const style={fill:'red',radius:m},make=c=>config(data,orientation,hitTesting,{...style,radius:c.radius},c.domain);
  const queries=rows.filter(p=>p.y!==null).map(p=>center(p,orientation));
  let renders=0,updates=0;
  const chart=createChartEngine(make(cases[0]),{render(){renders++;},destroy(){}});chart.on('update',()=>updates++);
  const saved=[];
  try{
   const order=[...cases,cases[0],cases[1]];
   for(const [i,c] of order.entries()){
    const wanted=expected(rows,c.values,orientation);
    // Observe the public update before the internal visibility probe.
    // Calling that probe first could warm the candidate's count cache.
    if(i)chart.update(make(c));
    current(chart,wanted,queries,hitTesting);verify(buildScene(make(c)),wanted,hitTesting);
    const plan=columnarBubbleVisibility(data,Math.sqrt(c.domain),c.radius);
    assert.equal(plan.count,wanted.hits.length);
    for(const [j,p] of rows.entries())if(p.y!==null)assert.equal(p.size>plan.skipThrough,c.values[j]>0);
    assert.deepEqual([renders,updates],[i+1,i]);
    saved.push([chart.getScene(),wanted]);
   }
   const frame=chart.getFrame(),prior=chart.getScene();
   assert.throws(()=>chart.update(make({...cases[1],domain:8})),{name:'RangeError',message:'Bubble size exceeds sizeDomainMax'});
   assert.equal(chart.getFrame(),frame);assert.deepEqual(chart.getScene(),prior);assert.deepEqual([renders,updates],[6,5]);
   chart.update(make(cases[0]));current(chart,expected(rows,cases[0].values,orientation),queries,hitTesting);
   for(const [scene,wanted] of saved){verify(scene,wanted,hitTesting);if(hitTesting)query(createHitIndex(scene),wanted.hits,queries);}
   checked++;
  }finally{chart.destroy();}
 }
 assert.equal(checked,12);
});

test('automatic maximum eviction and growth renormalize every retained FIFO disk and its closed hit boundary',()=>{
 const n=256,small=i=>i%2?{x:4,y:4,size:1}:{x:12,y:12,size:4};
 const steps=[{row:small(n),radii:{1:2,4:4}},
  {row:small(n+1),radii:{1:2,4:4}},
  {row:{x:8,y:8,size:64},radii:{1:.5,4:1,64:4}}];
 let checked=0;
 for(const snapshotStorage of ['contiguous','segmented'])for(const orientation of ['vertical','horizontal'])for(const hitTesting of [false,true]){
  let rows=Array.from({length:n},(_,i)=>i===0?{x:8,y:8,size:16}:small(i));
  const ring=new RingBuffer(n,{snapshotStorage});ring.appendMany(rows);
  const make=()=>config(ring.snapshot(),orientation,hitTesting,{fill:'red',radius:4},undefined);
  const queries=[{x:4,y:4},{x:8,y:8},{x:12,y:12}].flatMap(p=>{
   const [x,y]=center(p,orientation);return [0,.5,1,2,3,4,5].flatMap(d=>[[x+d,y],[x,y+d]]);
  });
  const chart=createChartEngine(make(),{render(){},destroy(){}}),saved=[];
  const check=radii=>{
   const wanted=expected(rows,rows.map(p=>radii[p.size]),orientation);
   current(chart,wanted,queries,hitTesting);verify(buildScene(make()),wanted,hitTesting);
   saved.push([chart.getScene(),wanted]);
  };
  try{
   check({1:1,4:2,16:4});
   for(const step of steps){ring.append(step.row);rows=rows.slice(1).concat(step.row);chart.update(make());check(step.radii);}
   for(const [scene,wanted] of saved){verify(scene,wanted,hitTesting);if(hitTesting)query(createHitIndex(scene),wanted.hits,queries);}
   checked++;
  }finally{chart.destroy();}
 }
 assert.equal(checked,8);
});
