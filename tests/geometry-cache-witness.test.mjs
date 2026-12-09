import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,createChartEngine,createHitIndex} from '../dist/index.js';
import {hasSegmentedRows} from '../dist/data.js';

const insets={top:32,right:32,bottom:32,left:32};
function sources(rows){
 const result=[['columns',new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y)})]];
 for(const snapshotStorage of ['contiguous','segmented']){
  const ring=new RingBuffer(rows.length,{snapshotStorage});ring.append({x:-1,y:-1});ring.appendMany(rows);
  const data=ring.snapshot();assert.deepEqual([...data],rows);
  assert.equal(hasSegmentedRows(data),snapshotStorage==='segmented');result.push([snapshotStorage,data]);
 }
 return result;
}
function recorder(config){
 let scene,renders=0,updates=0,disposes=0;
 const chart=createChartEngine(config,{render(value){scene=value;renders++;},destroy(){disposes++;}});
 chart.on('update',()=>updates++);
 return {chart,get scene(){return scene;},counts:()=>[renders,updates,disposes]};
}
function target(rows,pointIndex,position,radius){
 const [x,y]=position;
 return {source:{kind:'cartesian',seriesId:'a',pointIndex,point:rows[pointIndex]},geometry:radius===undefined?{kind:'point',x,y}:{kind:'circle',x,y,radius}};
}
function verifyQueries(index,targets,positions){
 // All fixture centers are distinct, and all disks have radius two.
 for(const position of positions){
  const expected=targets.findLast(({geometry:g})=>g.x===position[0]&&g.y===position[1]);
  assert.deepEqual(index.hitTest(...position,0),expected?{...expected,distance:0}:undefined);
 }
}
function verifyRecords(chart,expected){
 assert.equal(chart.getHitTargetCount(),expected.length);
 for(const [i,t] of expected.entries())assert.deepEqual(chart.getHitTargetAt(i),t);
}

test('changing only the sampling algorithm invalidates geometry and original-vertex hits with an unchanged budget',()=>{
 const rows=[1,3,10,2,1].map((y,x)=>({x,y}));
 // Four-point Min-Max keeps min/max of rows 1..3: [2,3].
 // LTTB's first candidate is row 1; the second bucket compares
 // triangles using row 1 as anchor and row 4 as the next mean.
 // Their unsigned doubled areas are 23 and 1, so row 2 wins.
 const picks={'min-max':[0,2,3,4],lttb:[0,1,2,4]};
 let checked=0;
 for(const [storage,data] of sources(rows))for(const orientation of ['vertical','horizontal'])for(const kind of ['line','area']){
  const horizontal=orientation==='horizontal';
  const positions=rows.map(({x,y})=>horizontal?[32+8*y,32+32*x]:[32+32*x,160-8*y]);
  const sampling={algorithm:'min-max',maxPointsPerSegment:4},series={id:'a',kind,data,baseline:0,sampling};
  const cfg={width:192,height:192,insets,orientation,xAxis:{domain:[0,4],viewport:[0,4]},yAxis:{domain:[0,16],viewport:[0,16]},hitTesting:true,series:[series]};
  const r=recorder(cfg),{chart}=r;
  function verify(scene,index,algorithm){
   const ids=picks[algorithm],points=ids.map(i=>positions[i]),expected=ids.map(i=>target(rows,i,positions[i]));
   const marks=[];
   if(kind==='area'){
    const base=p=>horizontal?[32,p[1]]:[p[0],160];
    marks.push(['polygon',Float64Array.from([base(points[0]),...points,base(points.at(-1))].flat())]);
   }
   marks.push(['polyline',Float64Array.from(points.flat())]);
   assert.deepEqual(scene.plot,{x:32,y:32,width:128,height:128});
   assert.deepEqual(scene.marks.map(m=>[m.type,m.coordinates]),marks,storage+' '+kind+' '+orientation+' '+algorithm);
   assert.deepEqual(scene.hitTargets,expected);verifyQueries(index,expected,positions);
   return expected;
  }
  try{
   const initial=chart.getScene(),oldIndex=createHitIndex(initial),firstMark=r.scene.marks.at(-1);
   verifyRecords(chart,verify(initial,chart,'min-max'));assert.deepEqual(r.counts(),[1,0,0]);
   // A label-only change remains cacheable. The old renderer buffers
   // are observed, never mutated, under the synchronous renderer contract.
   series.label='Renamed';chart.update(cfg);assert.equal(r.scene.marks.at(-1),firstMark);
   sampling.algorithm='lttb';chart.update(cfg);
   verifyRecords(chart,verify(chart.getScene(),chart,'lttb'));
   assert.notEqual(r.scene.marks.at(-1),firstMark);assert.deepEqual(r.counts(),[3,2,0]);
   assert.equal(chart.getFrame().legend[0].label,'Renamed');
   verify(initial,oldIndex,'min-max');
   const lttbScene=chart.getScene(),lttbIndex=createHitIndex(lttbScene);
   sampling.algorithm='min-max';chart.update(cfg);
   verifyRecords(chart,verify(chart.getScene(),chart,'min-max'));verify(lttbScene,lttbIndex,'lttb');
   assert.deepEqual(r.counts(),[4,3,0]);checked++;
  }finally{chart.destroy();}
  assert.equal(r.counts()[2],1);
 }
 assert.equal(checked,12);
});

test('switching a primary or named value scale kind invalidates projections even with identical numerical domains and ranges',()=>{
 const rows=[{x:0,y:1},{x:5,y:4},{x:10,y:16}];let checked=0;
 for(const [storage,data] of sources(rows))for(const orientation of ['vertical','horizontal'])for(const named of [false,true]){
  const horizontal=orientation==='horizontal',axis={scale:'linear',domain:[1,16],viewport:[1,16]},id=named?'secondary':'primary';
  const series={id:'a',kind:'scatter',data,style:{radius:2},...(named?{yAxis:id}:{})};
  const cfg={width:224,height:224,insets,orientation,xAxis:{domain:[0,10],viewport:[0,10]},yAxis:named?{domain:[1,16],viewport:[1,16]}:axis,...(named?{yAxes:[Object.assign(axis,{id})]}:{}),hitTesting:true,series:[series]};
  // 4 is one fifth of the linear span [1,16], but exactly halfway
  // in log space. With a 160px plot these offsets are 32 and 80.
  const positions=scale=>[0,scale==='log'?80:32,160].map((v,i)=>horizontal?[32+v,32+i*80]:[32+i*80,192-v]);
  const queries=positions('linear').concat(positions('log')),r=recorder(cfg),{chart}=r;
  function verify(scene,index,scale){
   const coords=positions(scale),expected=rows.map((_,i)=>target(rows,i,coords[i],2));
   assert.deepEqual(scene.plot,{x:32,y:32,width:160,height:160});
   assert.deepEqual(scene.navigation.yAxes.find(a=>a.id===id),{id,kind:scale,fullDomain:[1,16],domain:[1,16],range:horizontal?[32,192]:[192,32]});
   assert.deepEqual(scene.marks.map(m=>[m.type,m.radius,m.coordinates]),[['dots',2,Float64Array.from(coords.flat())]],storage+' '+orientation+' '+id+' '+scale);
   assert.deepEqual(scene.hitTargets,expected);verifyQueries(index,expected,queries);return expected;
  }
  try{
   const initial=chart.getScene(),oldIndex=createHitIndex(initial),firstMark=r.scene.marks[0];
   verifyRecords(chart,verify(initial,chart,'linear'));
   axis.format=v=>'value '+v;chart.update(cfg);assert.equal(r.scene.marks[0],firstMark);
   axis.scale='log';chart.update(cfg);verifyRecords(chart,verify(chart.getScene(),chart,'log'));
   assert.notEqual(r.scene.marks[0],firstMark);verify(initial,oldIndex,'linear');
   const logScene=chart.getScene(),logIndex=createHitIndex(logScene);
   axis.scale='linear';chart.update(cfg);verifyRecords(chart,verify(chart.getScene(),chart,'linear'));verify(logScene,logIndex,'log');
   assert.deepEqual(r.counts(),[4,3,0]);checked++;
  }finally{chart.destroy();}
  assert.equal(r.counts()[2],1);
 }
 assert.equal(checked,12);
});
