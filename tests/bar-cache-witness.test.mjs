import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,createChartEngine,createHitIndex} from '../dist/index.js';
import {hasSegmentedRows} from '../dist/data.js';

// Fixed explicit viewports remove automatic mark padding. X and Y both
// map at exactly 8 logical pixels per unit, with a zero-value baseline.
const rows=Object.freeze([{x:4,y:4,size:7},{x:8,y:null},{x:12,y:-4,size:9}].map(Object.freeze));
function sources(){
 const result=[['columns',new ColumnarData({x:Float64Array.of(4,8,12),y:Float64Array.of(4,NaN,-4),size:Float64Array.of(7,NaN,9)})]];
 for(const snapshotStorage of ['contiguous','segmented']){
  const ring=new RingBuffer(rows.length,{snapshotStorage});ring.append({x:0,y:null});ring.appendMany(rows);
  const data=ring.snapshot();assert.deepEqual([...data],rows);
  assert.equal(hasSegmentedRows(data),snapshotStorage==='segmented');result.push([snapshotStorage,data]);
 }
 return result;
}
function config(series,orientation,barLayout,theme){
 return {width:192,height:192,insets:{top:32,right:32,bottom:32,left:32},orientation,barLayout,theme,
  xAxis:{domain:[0,16],viewport:[0,16]},yAxis:{domain:[-8,8],viewport:[-8,8]},hitTesting:true,series};
}
function expected(orientation,slots){
 const marks=[],hits=[];
 for(const {id,width,offset,color} of slots){
  const coords=[];
  for(const [pointIndex,center,top] of [[0,64,64],[2,128,96]]){
   const left=center+offset-width/2;
   const tuple=orientation==='horizontal'?[192-top-32,left,32,width]:[left,top,width,32];
   const [x,y,w,h]=tuple;coords.push(...tuple);
   hits.push({source:{kind:'cartesian',seriesId:id,pointIndex,point:rows[pointIndex]},geometry:{kind:'rect',x,y,width:w,height:h}});
  }
  marks.push({type:'rects',color,coordinates:Float64Array.from(coords)});
 }
 return {marks,hits};
}
function recorder(spec){
 let scene,renders=0,updates=0,disposed=0;
 const chart=createChartEngine(spec,{render(s){scene=s;renders++;},destroy(){disposed++;}});
 chart.on('update',()=>updates++);
 return {chart,get scene(){return scene;},counts:()=>[renders,updates,disposed]};
}
function verify(scene,index,orientation,slots,queries){
 const wanted=expected(orientation,slots);
 assert.deepEqual(scene.plot,{x:32,y:32,width:128,height:128});
 assert.deepEqual(scene.navigation.x,{kind:'linear',fullDomain:[0,16],domain:[0,16],range:[32,160]});
 assert.deepEqual(scene.marks.map(({type,color,coordinates})=>({type,color,coordinates})),wanted.marks);
 assert.deepEqual(scene.hitTargets,wanted.hits);
 for(const q of queries){
  const [along,value]=q,[x,y]=orientation==='horizontal'?[192-value,along]:[along,value];
  const winner=wanted.hits.findLast(({geometry:g})=>x>=g.x&&x<=g.x+g.width&&y>=g.y&&y<=g.y+g.height);
  assert.deepEqual(index.hitTest(x,y,0),winner?{...winner,distance:0}:undefined);
 }
 return wanted;
}
function verifyCurrent(r,orientation,slots,queries){
 const {chart}=r,wanted=verify(chart.getScene(),chart,orientation,slots,queries);
 assert.equal(chart.getHitTargetCount(),wanted.hits.length);
 for(const [i,t] of wanted.hits.entries())assert.deepEqual(chart.getHitTargetAt(i),t);
}

test('changing only effective bar width updates rectangles and hit admission under fixed viewports',()=>{
 let checked=0;
 const queries=[...Array.from({length:17},(_,i)=>[56+i,80]),...Array.from({length:17},(_,i)=>[120+i,112])];
 for(const [storage,data] of sources())for(const orientation of ['vertical','horizontal'])for(const barLayout of ['overlay','grouped']){
  const theme={barWidth:4},series={id:'a',kind:'bar',data,style:{fill:'red'}},spec=config([series],orientation,barLayout,theme),r=recorder(spec);
  const slots=width=>[{id:'a',width,offset:0,color:'red'}];
  try{
   verifyCurrent(r,orientation,slots(4),queries);
   const old=r.chart.getScene(),oldIndex=createHitIndex(old),first=r.scene.marks[0];
   series.style.barWidth=4;r.chart.update(spec);assert.equal(r.scene.marks[0],first,'equivalent explicit style should reuse');
   theme.barWidth=12;r.chart.update(spec);assert.equal(r.scene.marks[0],first,'explicit width overrides theme');
   delete series.style.barWidth;r.chart.update(spec);
   verifyCurrent(r,orientation,slots(12),queries);assert.notEqual(r.scene.marks[0],first,storage);
   const wide=r.chart.getScene(),wideIndex=createHitIndex(wide);
   theme.barWidth=4;r.chart.update(spec);verifyCurrent(r,orientation,slots(4),queries);
   verify(old,oldIndex,orientation,slots(4),queries);verify(wide,wideIndex,orientation,slots(12),queries);
   assert.deepEqual(r.counts(),[5,4,0]);checked++;
  }finally{r.chart.destroy();}
  assert.equal(r.counts()[2],1);
 }
 assert.equal(checked,12);
});

test('changing only the gap between equal grouped slots moves outer bars and preserves the unchanged central geometry',()=>{
 let checked=0;
 const queries=[...Array.from({length:41},(_,i)=>[44+i,80]),...Array.from({length:41},(_,i)=>[108+i,112])];
 for(const [storage,data] of sources())for(const orientation of ['vertical','horizontal']){
  const colors=['red','green','blue'],series=colors.map((color,i)=>({id:String(i),kind:'bar',data,style:{fill:color,barWidth:4}}));
  const theme={barGap:4},spec=config(series,orientation,'grouped',theme),r=recorder(spec);
  // 4px widths and 4px gap: centers -8,0,+8. 12px gap:
  // centers -16,0,+16. No chart-space or source coordinate changes.
  const slots=offsets=>offsets.map((offset,i)=>({id:String(i),width:4,offset,color:colors[i]}));
  const before=slots([-8,0,8]),after=slots([-16,0,16]);
  try{
   verifyCurrent(r,orientation,before,queries);
   const old=r.chart.getScene(),oldIndex=createHitIndex(old),prior=r.scene.marks.slice();
   theme.barGap=12;r.chart.update(spec);verifyCurrent(r,orientation,after,queries);
   assert.notEqual(r.scene.marks[0],prior[0],storage);assert.equal(r.scene.marks[1],prior[1]);assert.notEqual(r.scene.marks[2],prior[2]);
   const changed=r.chart.getScene(),changedIndex=createHitIndex(changed);
   theme.barGap=4;r.chart.update(spec);verifyCurrent(r,orientation,before,queries);assert.equal(r.scene.marks[1],prior[1]);
   verify(old,oldIndex,orientation,before,queries);verify(changed,changedIndex,orientation,after,queries);
   assert.deepEqual(r.counts(),[3,2,0]);checked++;
  }finally{r.chart.destroy();}
  assert.equal(r.counts()[2],1);
 }
 assert.equal(checked,6);
});
