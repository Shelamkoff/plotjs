import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,createChartEngine,createHitIndex,buildScene} from '../dist/index.js';

// Fixed viewports map [0,16] to [32,160] and [-8,8] to
// [160,32]. Every expected slot and stack endpoint below is integral.
function data(rows,storage){
 if(storage==='rows')return rows;
 if(storage==='columns')return new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN)});
 const ring=new RingBuffer(Math.max(1,rows.length),{snapshotStorage:storage});
 ring.append({x:0,y:null});ring.clear();ring.appendMany(rows);
 const snapshot=ring.snapshot();assert.deepEqual([...snapshot],rows);return snapshot;
}
const rows={a:[{x:4,y:2},{x:12,y:-2}],empty:[],missing:[{x:4,y:null},{x:12,y:null}],b:[{x:4,y:3},{x:12,y:-3}],c:[{x:4,y:1},{x:12,y:-1}]};
const styles={a:{fill:'red',barWidth:4},empty:{fill:'gray',barWidth:8},missing:{fill:'gray',barWidth:8},b:{fill:'blue',barWidth:4},c:{fill:'green',barWidth:8}};
function makeSeries(id,storage,stack){return {id,kind:'bar',data:data(rows[id],storage),style:styles[id],...(stack!==undefined?{stack}:{})};}
function config(series,orientation,barLayout){return {width:192,height:192,insets:{top:32,right:32,bottom:32,left:32},orientation,barLayout,theme:{barGap:4},xAxis:{domain:[0,16],viewport:[0,16]},yAxis:{domain:[-8,8],viewport:[-8,8]},series,hitTesting:true};}
function expected(orientation,entries){
 const marks=[],hits=[];
 for(const [id,left,width,from,to] of entries){
  const coords=[];
  for(const [pointIndex,p] of rows[id].entries()){
   const x=32+8*p.x+left,y1=96-8*from[pointIndex],y2=96-8*to[pointIndex];
   const rect=[x,Math.min(y1,y2),width,Math.abs(y1-y2)],physical=orientation==='horizontal'?[192-rect[1]-rect[3],rect[0],rect[3],rect[2]]:rect;
   coords.push(...physical);const [px,py,w,h]=physical;
   hits.push({source:{kind:'cartesian',seriesId:id,pointIndex,point:p},geometry:{kind:'rect',x:px,y:py,width:w,height:h}});
  }
  marks.push({type:'rects',color:styles[id].fill,coordinates:Float64Array.from(coords)});
 }
 return {marks,hits};
}
function verify(scene,index,orientation,entries){
 const wanted=expected(orientation,entries);
 assert.deepEqual(scene.plot,{x:32,y:32,width:128,height:128});
 assert.deepEqual(scene.marks.map(({type,color,coordinates})=>({type,color,coordinates})),wanted.marks);
 assert.deepEqual(scene.hitTargets,wanted.hits);
 for(const center of [64,128])for(let x=center-18;x<=center+18;x++)for(const y of [56,72,80,96,112,120,136]){
  const q=orientation==='horizontal'?[192-y,x]:[x,y];
  const winner=wanted.hits.findLast(({geometry:g})=>q[0]>=g.x&&q[0]<=g.x+g.width&&q[1]>=g.y&&q[1]<=g.y+g.height);
  assert.deepEqual(index.hitTest(...q,0),winner?{...winner,distance:0}:undefined);
 }
}
const a=(left)=>['a',left,4,[0,0],[2,-2]],b=(left)=>['b',left,4,[0,0],[3,-3]],c=(left)=>['c',left,8,[0,0],[1,-1]];

test('empty and all-missing grouped series reserve slots through reorder, hide, removal and restoration',()=>{
 let checks=0;
 for(const storage of ['rows','columns','contiguous','segmented'])for(const orientation of ['vertical','horizontal'])for(const absent of ['empty','missing']){
  const A=makeSeries('a',storage),B=makeSeries('b',storage),E=makeSeries(absent,storage),spec=config([A,E,B],orientation,'grouped');
  // Widths 4,8,4 and gaps 4,4 give total span 24; left edges
  // -12,-4,+8. With the middle slot removed the span is 12.
  const initial=[a(-12),b(8)],hidden=[a(-6),b(2)],reversed=[b(-12),a(8)];
  const first=buildScene(spec);verify(first,createHitIndex(first),orientation,initial);
  let renders=0,updates=0;const chart=createChartEngine(spec,{render(){renders++;},destroy(){}});chart.on('update',()=>updates++);
  try{
   const saved=chart.getScene(),oldIndex=createHitIndex(saved);
   verify(saved,chart,orientation,initial);
   for(const [next,wanted] of [[{...spec,hiddenIds:[absent]},hidden],[{...spec,series:[A,B]},hidden],[{...spec,series:[B,E,A]},reversed],[spec,initial]]){
    chart.update(next);verify(chart.getScene(),chart,orientation,wanted);verify(saved,oldIndex,orientation,initial);
   }
   assert.deepEqual([renders,updates],[5,4]);checks++;
  }finally{chart.destroy();}
 }
 assert.equal(checks,16);
});
test('an empty first member preserves a stack slot and the following signed endpoints',()=>{
 let checks=0;
 for(const storage of ['rows','columns','contiguous','segmented'])for(const orientation of ['vertical','horizontal'])for(const absent of ['empty','missing']){
  const A=makeSeries('a',storage,'left'),B=makeSeries('b',storage,'left'),E=makeSeries(absent,storage,'right'),C=makeSeries('c',storage,'right');
  const spec=config([E,A,C,B],orientation,'stacked');
  // right stack width 8 occurs first, left width 4 second. Span
  // 16 -> offsets -8 and +4. Left B stacks on A, not on C.
  const before=[a(4),c(-8),['b',4,4,[2,-2],[5,-5]]];
  const after=[a(-8),c(0),['b',-8,4,[2,-2],[5,-5]]];
  const chart=createChartEngine(spec,{render(){},destroy(){}});
  try{
   const saved=chart.getScene(),oldIndex=createHitIndex(saved);verify(saved,chart,orientation,before);
   chart.update({...spec,hiddenIds:[absent]});verify(chart.getScene(),chart,orientation,after);
   chart.update(spec);verify(chart.getScene(),chart,orientation,before);verify(saved,oldIndex,orientation,before);checks++;
  }finally{chart.destroy();}
 }
 assert.equal(checks,16);
});
