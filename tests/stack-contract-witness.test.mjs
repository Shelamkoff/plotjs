import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RingBuffer,ColumnarData,buildScene,createChartEngine,createHitIndex} from '../dist/index.js';

// Exact small integer data, so BigInt addition is an independent
// reference for signed accumulation (no Kahan implementation or scale
// methods used to compute expected geometry). The same stack name on
// distinct value axes must remain independent.
const members=[
 {id:'a',stack:'shared',style:{barWidth:2,fill:'red'}},
 {id:'c',stack:'shared',yAxis:'alt',style:{barWidth:2,fill:'blue'}},
 {id:'b',stack:'shared',style:{barWidth:2,fill:'green'}},
 {id:'d',stack:'shared',yAxis:'alt',style:{barWidth:2,fill:'purple'}},
 {id:'e',stack:'other',style:{barWidth:2,fill:'orange'}}
];
const n=1024;
function row(i,j){
 // The first rows are particularly useful during FIFO expiration.
 const values=[4,-3,6,5,-2];
 const y=(i===n&&j===0)||(i+j)%11===0?null:(i+j)%7===0?-0:(i%3===0?-1:1)*values[j];
 return {x:i+10,y,size:i*5+j};
}
const axes={xAxis:{domain:[0,2048],viewport:[0,2048]},yAxis:{domain:[-64,64]},yAxes:[{id:'alt',domain:[-32,32]}]};
function spec(orientation,series,hiddenIds=[]){
 const horizontal=orientation==='horizontal';
 return {width:(horizontal?256:32768)+120,height:(horizontal?32768:256)+120,insets:{left:20,right:100,top:100,bottom:20},orientation,barLayout:'stacked',theme:{barGap:2},hitTesting:true,...axes,series,hiddenIds};
}
function expected(orientation,series,hiddenIds){
 const horizontal=orientation==='horizontal',visible=series.filter(s=>!hiddenIds.includes(s.id));
 const key=s=>JSON.stringify([s.yAxis??'primary',s.stack]);
 const slots=[...new Set(visible.map(key))],marks=[],hits=[];
 const byX=visible.map(s=>new Map(s.data.map(p=>[p.x,p.y])));
 for(const [j,s] of visible.entries()){
  const offset=slots.indexOf(key(s))*4-(slots.length*4-2)/2;
  const coordinates=[];
  for(const [pointIndex,point] of s.data.entries()){
   if(point.y===null)continue;
   const negative=point.y<0;
   // Sum only prior visible members of the same axis/stack/sign at X.
   let start=0n;
   for(let k=0;k<j;k++){
    const value=byX[k].get(point.x);
    if(key(visible[k])===key(s)&&value!=null&&(value<0)===negative)start+=BigInt(value);
   }
   const end=start+BigInt(point.y),factor=s.yAxis==='alt'?4:2;
   const category=(horizontal?100:20)+point.x*16+offset;
   const project=v=>horizontal?148+Number(v)*factor:228-Number(v)*factor;
   const from=project(start),to=project(end),lo=Math.min(from,to),extent=Math.abs(from-to);
   const rect=horizontal?[lo,category,extent,2]:[category,lo,2,extent];
   coordinates.push(...rect);
   const [x,y,width,height]=rect;
   hits.push({source:{kind:'cartesian',seriesId:s.id,pointIndex,point},geometry:{kind:'rect',x,y,width,height}});
  }
  if(coordinates.length)marks.push({color:s.style.fill,coordinates});
 }
 return {marks,hits};
}
function checkScene(scene,oracle){
 assert.equal(scene.marks.length,oracle.marks.length);
 for(const [i,mark] of scene.marks.entries()){
  assert.equal(mark.type,'rects');assert.equal(mark.color,oracle.marks[i].color);
  assert.deepEqual(mark.coordinates,Float64Array.from(oracle.marks[i].coordinates));
 }
 assert.deepEqual(scene.hitTargets,oracle.hits);
}
function center({geometry:g}){return [g.x+g.width/2,g.y+g.height/2];}
// Interiors of positive-area rectangles are disjoint at this category
// spacing. A zero-height segment must not affect these interior picks.
function pick(index,hit){assert.deepEqual(index.hitTest(...center(hit),0),{...hit,distance:0});}
for(const snapshotStorage of ['contiguous','segmented'])for(const orientation of ['vertical','horizontal'])test(`stacked FIFO geometry and provenance match independent signed sums (${snapshotStorage}, ${orientation})`,()=>{
 const rings=members.map(()=>new RingBuffer(n,{snapshotStorage}));
 let rows=members.map((_,j)=>Array.from({length:n},(_,i)=>row(i,j)));
 rings.forEach((r,j)=>r.appendMany(rows[j]));
 const sources=(order,storage)=>order.map(j=>({...members[j],kind:'bar',data:storage==='ring'?rings[j].snapshot():storage==='column'?new ColumnarData({x:Float64Array.from(rows[j],p=>p.x),y:Float64Array.from(rows[j],p=>p.y??NaN),size:Float64Array.from(rows[j],p=>p.size)}):rows[j]}));
 let order=[0,1,2,3,4],hidden=[];
 const cfg=()=>spec(orientation,sources(order,'ring'),hidden);
 const oracle=()=>expected(orientation,sources(order,'rows'),hidden);
 const failure=Error('renderer refused candidate');let fail=false,renders=0,updates=0;
 const chart=createChartEngine(cfg(),{render(){renders++;if(fail)throw failure;},destroy(){}});
 try{
  chart.on('update',()=>updates++);
  const old=oracle(),oldScene=chart.getScene(),oldIndex=createHitIndex(oldScene),oldFrame=chart.getFrame();
  checkScene(oldScene,old);
  const expired=old.hits.find(h=>h.source.pointIndex<3&&h.geometry.width*h.geometry.height>0);
  assert.ok(expired);pick(chart,expired);pick(oldIndex,expired);
  function advance(indices,start,count){
   for(const j of indices){const batch=Array.from({length:count},(_,i)=>row(start+i,j));rings[j].appendMany(batch);rows[j]=rows[j].concat(batch).slice(-n);}
  }
  function verify(){
   const e=oracle();checkScene(chart.getScene(),e);
   assert.equal(chart.getHitTargetCount(),e.hits.length);
   for(let i=0;i<e.hits.length;i++)assert.deepEqual(chart.getHitTargetAt(i),e.hits[i]);
   assert.equal(chart.getHitTargetAt(e.hits.length),undefined);
   for(const storage of ['rows','column','ring'])checkScene(buildScene(spec(orientation,sources(order,storage),hidden)),e);
   const targets=e.hits.filter(h=>h.geometry.width*h.geometry.height>0);
   for(const h of [targets[0],targets[Math.floor(targets.length/2)],targets.at(-1)])pick(chart,h);
  }
  advance(order,n,3);
  fail=true;assert.throws(()=>chart.update(cfg()),e=>e===failure);
  assert.equal(renders,2);assert.equal(updates,0);assert.equal(chart.getFrame(),oldFrame);checkScene(chart.getScene(),old);pick(chart,expired);
  fail=false;chart.update(cfg());verify();assert.equal(chart.hitTest(...center(expired),0),undefined);pick(oldIndex,expired);checkScene(oldScene,old);
  // One member advances on its own: a retained X can no longer be
  // accumulated by ordinal alone. Then change member and slot order,
  // and hide a prefix contributor without changing its source.
  advance([2],n+3,2);chart.update(cfg());verify();
  order=[3,2,4,0,1];chart.update(cfg());verify();
  hidden=['b'];chart.update(cfg());verify();
  hidden=[];chart.update(cfg());verify();
  assert.equal(renders,7);assert.equal(updates,5);
 }finally{chart.destroy();}
});

for(const snapshotStorage of ['contiguous','segmented'])test(`evicted stacked extrema disappear from public auto domains independently on each axis (${snapshotStorage})`,()=>{
 const rings=members.slice(0,4).map(()=>new RingBuffer(n,{snapshotStorage}));
 for(const [j,ring] of rings.entries()){
  const peak=[100,20,50,10][j],trough=[-80,-12,-40,-8][j],ordinary=[2,4,3,3][j];
  ring.appendMany(Array.from({length:n},(_,i)=>({x:i,y:i===0?peak:i===1?trough:i%2?ordinary:-ordinary})));
 }
 const cfg=()=>({width:800,height:450,barLayout:'stacked',xAxis:{domain:[0,2048]},yAxes:[{id:'alt'}],series:rings.map((ring,j)=>({...members[j],kind:'bar',data:ring.snapshot()}))});
 const chart=createChartEngine(cfg(),{render(){},destroy(){}});
 try{
  const old=chart.getFrame(),domains=frame=>frame.navigation.yAxes.map(axis=>axis.fullDomain);
  assert.deepEqual(domains(old),[[-120,150],[-20,30]]);
  rings.forEach(ring=>ring.appendMany([{x:n,y:null},{x:n+1,y:null}]));
  chart.update(cfg());
  assert.deepEqual(domains(chart.getFrame()),[[-5,5],[-7,7]]);
  assert.deepEqual(domains(old),[[-120,150],[-20,30]]);
  assert.deepEqual(chart.getScene().valueAxes.map(axis=>axis.scale.domain),[[-5,5],[-7,7]]);
 }finally{chart.destroy();}
});
