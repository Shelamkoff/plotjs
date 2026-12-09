import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildScene,createChartEngine,ColumnarData,RingBuffer} from '../dist/index.js';
import {columnarSummary} from '../dist/data.js';

const M=Number.MAX_VALUE,m=Number.MIN_VALUE;
const insets={top:0,right:0,bottom:0,left:0};
function sources(rows){
 const column=()=>new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN)});
 const warm=column();columnarSummary(warm);
 const snapshot=storage=>{const ring=new RingBuffer(rows.length,{snapshotStorage:storage});ring.append({x:0,y:null});ring.appendMany(rows);const data=ring.snapshot();assert.deepEqual([...data],rows);return data;};
 return [['rows',rows],['cold',column()],['warm',warm],['contiguous',snapshot('contiguous')],['segmented',snapshot('segmented')]];
}
function config(data,kind,orientation,extent,xAxis,lineWidth=2){
 return {width:orientation==='horizontal'?128:extent,height:orientation==='horizontal'?extent:128,insets,orientation,xAxis,yAxis:{domain:[0,128]},theme:{tickGap:0},hitTesting:true,
  series:[{id:'a',kind,data,viewportCulling:true,style:{lineWidth}}]};
}
function physical(x,y,orientation){return orientation==='horizontal'?[y,x]:[x,128-y];}
function target(rows,index,x,y,orientation){const [px,py]=physical(x,y,orientation);return {source:{kind:'cartesian',seriesId:'a',pointIndex:index,point:rows[index]},geometry:{kind:'point',x:px,y:py}};}
function expectedScene(rows,extent,kind,orientation){
 const points=[physical(0,10,orientation),physical(extent,20,orientation)];
 const line=kind==='step-line'?[points[0],physical(extent,10,orientation),points[1]]:points;
 const marks=[['polyline',Float64Array.from(line.flat())]];
 if(kind==='area')marks.unshift(['polygon',Float64Array.from([physical(0,0,orientation),...points,physical(extent,0,orientation)].flat())]);
 return {marks,hits:[target(rows,0,0,10,orientation),target(rows,1,extent,20,orientation)]};
}
function verify(scene,wanted){assert.deepEqual(scene.marks.map(mark=>[mark.type,mark.coordinates]),wanted.marks);assert.deepEqual(scene.hitTargets,wanted.hits);}
const projectionError={name:'RangeError',message:'Unrepresentable viewport projection'};

test('culling rejects overflow when a guard limit is infinite, while a finite guard can omit a disjoint run',()=>{
 const inputs=[
  [[{x:0,y:10},{x:1,y:20},{x:1.5,y:null},{x:2,y:40},{x:3,y:50}],{domain:[0,3],viewport:[0,1]}],
  [[{x:-1,y:10},{x:0,y:20},{x:-2,y:null},{x:-4,y:40},{x:-3,y:50}],{domain:[-4,0],viewport:[-1,0]}]
 ];
 let cases=0;
 for(const [rows,xAxis] of inputs)for(const [storage,data] of sources(rows))for(const orientation of ['vertical','horizontal'])for(const kind of ['line','area','step-line']){
  const initial=config(data,kind,orientation,M,xAxis),bad=config(data,kind,orientation,M,xAxis,M);
  // The disjoint run requires probes with a mathematical projection
  // beyond +/- M. A finite guard may classify these as outside.
  // M+2 is finite (rounds to M), whereas M+M/2 is infinite. The latter
  // guard cannot justify ignoring a projection error even for this disjoint run.
  assert.ok(Number.isFinite(M+2));assert.equal(M+M/2,Infinity);
  const expected=expectedScene(rows,M,kind,orientation);verify(buildScene(initial),expected);
  assert.throws(()=>buildScene(bad),projectionError,storage+' '+kind+' '+orientation);
  let renders=0,updates=0,disposes=0;
  const chart=createChartEngine(initial,{render(){renders++;},destroy(){disposes++;}});chart.on('update',()=>updates++);
  try{
   const frame=chart.getFrame(),scene=chart.getScene(),hit={...expected.hits[0],distance:0};
   verify(scene,expected);assert.deepEqual(chart.hitTest(hit.geometry.x,hit.geometry.y,0),hit);
   assert.throws(()=>chart.update(bad),projectionError);
   assert.equal(chart.getFrame(),frame);assert.deepEqual(chart.getScene(),scene);assert.deepEqual([renders,updates,disposes],[1,0,0]);
   assert.equal(chart.getHitTargetCount(),2);assert.deepEqual(chart.getHitTargetAt(0),expected.hits[0]);
   assert.deepEqual(chart.hitTest(hit.geometry.x,hit.geometry.y,0),hit);
   chart.update(config(data,kind,orientation,128,xAxis));verify(chart.getScene(),expectedScene(rows,128,kind,orientation));
   assert.deepEqual([renders,updates,disposes],[2,1,0]);assert.notEqual(chart.getFrame(),frame);verify(scene,expected);
  }finally{chart.destroy();}
  assert.equal(disposes,1);cases++;
 }
 assert.equal(cases,60);
});

test('culling accepts a finite guard equal to the plot span but not a wider guard or unrepresentable retained endpoint',()=>{
 const rows=[{x:0,y:10},{x:m,y:20},{x:1,y:null},{x:1,y:40},{x:2,y:50}],xAxis={domain:[0,M],viewport:[0,m]};
 let cases=0;
 for(const [storage,data] of sources(rows))for(const orientation of ['vertical','horizontal'])for(const kind of ['line','area','step-line']){
  for(const width of [252,254])verify(buildScene(config(data,kind,orientation,128,xAxis,width)),expectedScene(rows,128,kind,orientation));
  assert.throws(()=>buildScene(config(data,kind,orientation,128,xAxis,256)),projectionError,storage);
  // A connected edge crosses the entire viewport. The far endpoint
  // cannot be silently removed, even with a small finite guard.
  const crossing=[{x:0,y:10},{x:M,y:20}];
  assert.throws(()=>buildScene(config(crossing,kind,orientation,128,xAxis)),projectionError);
  cases++;
 }
 assert.equal(cases,30);
});

test('nonmonotone runs with offscreen endpoints retain interior crossings, and Area rejects descending order outside the viewport',()=>{
 const rows=[{x:0,y:1},{x:80,y:8},{x:0,y:3},{x:1,y:4},{x:2,y:5},{x:3,y:6},{x:4,y:7},{x:0,y:null},{x:200,y:2},{x:198,y:4},{x:196,y:6}];
 const xAxis={domain:[0,256],viewport:[64,192]},runs=[[0,1,2,3,4,5,6],[8,9,10]];
 let cases=0;
 for(const [storage,data] of sources(rows))for(const orientation of ['vertical','horizontal'])for(const kind of ['line','step-line']){
  const cfg=config(data,kind,orientation,128,xAxis),scene=buildScene(cfg),expected=rows.flatMap((p,i)=>p.y===null?[]:[target(rows,i,p.x-64,p.y,orientation)]);
  assert.deepEqual(scene.hitTargets,expected,storage+' '+kind);
  const coords=runs.map(ids=>{
   const values=[];
   for(const [j,i] of ids.entries()){
    const p=rows[i];if(kind==='step-line'&&j)values.push(...physical(p.x-64,rows[ids[j-1]].y,orientation));
    values.push(...physical(p.x-64,p.y,orientation));
   }
   return ['polyline',Float64Array.from(values)];
  });
  assert.deepEqual(scene.marks.map(mark=>[mark.type,mark.coordinates]),coords);
  cases++;
 }
 assert.equal(cases,20);
 // The first visible run is valid; the wholly discarded second run
 // still violates Area's original-order requirement.
 const invalid=[{x:80,y:1},{x:100,y:2},{x:0,y:null},{x:250,y:3},{x:240,y:4}];
 for(const [storage,data] of sources(invalid))for(const orientation of ['vertical','horizontal']){
  const cfg=config(data,'area',orientation,128,xAxis);
  for(const sampling of [undefined,{algorithm:'min-max',maxPointsPerSegment:4},{algorithm:'lttb',maxPointsPerSegment:3}]){
   assert.throws(()=>buildScene({...cfg,series:[{...cfg.series[0],sampling}]}),{name:'RangeError',message:'Area requires nondecreasing X order within a segment'},storage);
  }
 }
});
