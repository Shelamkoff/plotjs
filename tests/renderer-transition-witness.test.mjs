import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,createChartEngine} from '../dist/index.js';
import {pathReuse,pathToken,pathTransition} from '../dist/path-transition.js';
import {rectToken,rectTransition} from '../dist/rect-transition.js';

const gaps=new Set([0,5,6,9,255,256,511,777,780,801,1020,1025,1026,1200,1536,2050]);
const row=id=>({x:id,y:gaps.has(id)?null:16+id*13%200});
const rows=(start,end)=>Array.from({length:end-start},(_,i)=>row(start+i));
const variants=[['line'],['step-line','before'],['step-line','after'],['step-line','middle'],['area'],['scatter'],['bar']];
const paints={stroke:'red',fill:'blue',radius:3,lineWidth:2,barWidth:4};
function config(data,orientation,kind,step,extra={}){
 const horizontal=orientation==='horizontal';
 return {width:horizontal?384:640,height:horizontal?640:384,orientation,
  insets:{left:64,right:64,top:64,bottom:64},
  xAxis:{domain:[0,4096],viewport:[0,4096]},yAxis:{domain:[0,256],viewport:[0,256]},hitTesting:true,
  series:[{id:'p',kind,data,...(step===undefined?{}:{step}),
   ...(kind==='area'||kind==='bar'?{baseline:0}:{}),style:{...paints}}],...extra};
}
function oracle(source,orientation,kind,step,style=paints,baseline=0){
 const horizontal=orientation==='horizontal',point=(x,y)=>horizontal?[64+y,64+x/8]:[64+x/8,320-y];
 const valid=source.filter(p=>p.y!==null);
 const result=[];
 function emit(type,points,coordinates,color,options={}){
  result.push({ids:points.map(p=>p.x),type,coordinates:Float64Array.from(coordinates),color,...options});
 }
 if(kind==='scatter'){
  if(valid.length)emit('dots',valid,valid.flatMap(p=>point(p.x,p.y)),style.fill,{radius:style.radius});
  return result;
 }
 if(kind==='bar'){
  const width=style.barWidth;
  if(valid.length)emit('rects',valid,valid.flatMap(p=>{
   const [x,y]=point(p.x,p.y),[bx,by]=point(p.x,baseline);
   return horizontal?[Math.min(x,bx),y-width/2,Math.abs(x-bx),width]:[x-width/2,Math.min(y,by),width,Math.abs(y-by)];
  }),style.fill);
  return result;
 }
 const runs=[];let run=[];
 for(const p of source){if(p.y===null){if(run.length)runs.push(run);run=[];}else run.push(p);}
 if(run.length)runs.push(run);
 for(const points of runs){
  const vertices=points.map(p=>point(p.x,p.y));
  if(points.length===1){emit('dots',points,vertices.flat(),style.fill,{radius:style.radius});continue;}
  if(kind==='area')emit('polygon',points,[point(points[0].x,baseline),...vertices,point(points.at(-1).x,baseline)].flat(),style.fill);
  let expanded=vertices;
  if(kind==='step-line'){
   expanded=[vertices[0]];
   for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i];
    if(step==='before')expanded.push(point(a.x,b.y));
    else if(step==='after')expanded.push(point(b.x,a.y));
    else{
     const mid=(a.x+b.x)/2;
     expanded.push(point(mid,a.y),point(mid,b.y));
    }
    expanded.push(vertices[i]);
   }
  }
  emit('polyline',points,expanded.flat(),style.stroke,{lineWidth:style.lineWidth});
 }
 return result;
}
const proofOf=mark=>mark.type==='rects'?rectTransition(mark):pathTransition(mark);
const tokenOf=mark=>mark.type==='rects'?rectToken(mark):pathToken(mark);
function verifyMarks(scene,expected){
 assert.equal(scene.marks.length,expected.length);
 for(const [i,wanted] of expected.entries()){
  const m=scene.marks[i];
  assert.equal(m.type,wanted.type);assert.equal(m.color,wanted.color);
  assert.deepEqual(m.coordinates,wanted.coordinates);
  if(wanted.radius!==undefined)assert.equal(m.radius,wanted.radius);
  if(wanted.lineWidth!==undefined)assert.equal(m.lineWidth,wanted.lineWidth);
 }
}
function verifyHits(chart,source){
 const valid=source.flatMap((p,i)=>p.y===null?[]:[{p,i}]);
 assert.equal(chart.getHitTargetCount(),valid.length);
 for(const i of [0,Math.floor(valid.length/2),valid.length-1]){
  const hit=chart.getHitTargetAt(i),{p,i:pointIndex}=valid[i];
  assert.deepEqual(hit.source,{kind:'cartesian',seriesId:'p',pointIndex,point:p});
 }
}
function recorder(spec){
 let scene,updates=0;
 const chart=createChartEngine(spec,{render(s){scene=s;},destroy(){}});
 chart.on('update',()=>updates++);
 return {chart,get scene(){return scene;},get updates(){return updates;}};
}

test('FIFO path and rectangle proofs identify the actual predecessor and exact retained command suffix',()=>{
 let cases=0,transitions=0,identity=0,fresh=0,stepTransitions=0,polygonTransitions=0,rectTransitions=0;
 const capacity=1024,initialCount=800,batches=[1,223,1,6,249,256,512,1024,16];
 for(const snapshotStorage of ['contiguous','segmented'])for(const orientation of ['vertical','horizontal'])for(const [kind,step] of variants){
  const ring=new RingBuffer(capacity,{snapshotStorage});let end=initialCount;
  ring.appendMany(rows(0,end));
  const make=()=>config(ring.snapshot(),orientation,kind,step),r=recorder(make()),{chart}=r;
  let previous=oracle(rows(0,end),orientation,kind,step);
  verifyMarks(r.scene,previous);verifyHits(chart,rows(0,end));
  previous=previous.map((p,i)=>({...p,mark:r.scene.marks[i]}));
  try{
   for(const batch of batches){
    const saved=previous.map(p=>[p.mark,p.mark.coordinates.slice(),proofOf(p.mark)]);
    ring.appendMany(rows(end,end+batch));end+=batch;
    const source=rows(Math.max(0,end-capacity),end),wanted=oracle(source,orientation,kind,step);
    chart.update(make());verifyMarks(r.scene,wanted);verifyHits(chart,source);
    const usedTokens=new Set();
    for(const [i,next] of wanted.entries()){
     const mark=r.scene.marks[i],ids=new Set(next.ids);
     const prior=previous.find(p=>p.type===next.type&&p.ids.some(id=>ids.has(id)));
     const proof=proofOf(mark);
     const same=prior&&prior.ids.length===next.ids.length&&prior.ids.every((id,i)=>id===next.ids[i]);
     if(same){
      assert.equal(mark,prior.mark,'an unchanged run must retain its mark');identity++;
     }else if(prior&&(kind==='scatter'||kind==='bar'||next.type==='polyline'||next.type==='polygon')){
      assert.notEqual(mark,prior.mark);
      const common=prior.ids.filter(id=>ids.has(id));
      assert.ok(common.length>0);
      assert.deepEqual(common,prior.ids.slice(-common.length));
      assert.deepEqual(common,next.ids.slice(0,common.length));
      // Step edges insert one or two artificial vertices; polygon
      // baseline closure vertices are outside the reusable core.
      const stride=kind==='step-line'?(step==='middle'?3:2):1;
      const expired=(prior.ids.length-common.length)*stride;
      const retained=1+(common.length-1)*stride;
      assert.ok(proof,JSON.stringify({snapshotStorage,orientation,kind,step,batch,i}));
      assert.equal(proof.expired,expired);assert.equal(proof.retained,retained);
      assert.ok(Object.isFrozen(proof));const token=tokenOf(prior.mark);
      assert.ok(token&&Object.isFrozen(token));assert.equal(proof.previous,token);
      assert.ok(!usedTokens.has(token),'independent predecessors cannot share a transition token');usedTokens.add(token);
      transitions++;if(kind==='step-line')stepTransitions++;
      if(next.type==='polygon')polygonTransitions++;if(next.type==='rects')rectTransitions++;
     }else{
      assert.equal(proof,undefined,'new run or disjoint source cannot borrow prior geometry');
      assert.ok(!previous.some(p=>p.mark===mark));fresh++;
     }
     if(mark.type!=='rects')assert.equal(pathReuse(mark),mark.coordinates.length>=64?'fifo':undefined);
    }
    for(const [mark,coordinates,proof] of saved){
     assert.deepEqual(mark.coordinates,coordinates);
     assert.equal(proofOf(mark),proof,'publishing a transition must not replace the predecessor proof');
    }
    for(const mark of chart.getScene().marks){
     assert.equal(proofOf(mark),undefined);assert.equal(tokenOf(mark),undefined);assert.equal(pathReuse(mark),undefined);
    }
    previous=wanted.map((p,i)=>({...p,mark:r.scene.marks[i]}));cases++;
   }
   assert.equal(r.updates,batches.length);
  }finally{chart.destroy();}
 }
 assert.equal(cases,252);assert.ok(transitions>0&&identity>0&&fresh>0&&stepTransitions>0&&polygonTransitions>0&&rectTransitions>0);
});

test('FIFO geometry is invalidated independently by changed style, baseline and step mode',()=>{
 const changes=[
  ['scatter',undefined,{style:{...paints,fill:'green'}}],
  ['scatter',undefined,{style:{...paints,radius:7}}],
  ['line',undefined,{style:{...paints,stroke:'orange'}}],
  ['line',undefined,{style:{...paints,lineWidth:5}}],
  ['area',undefined,{baseline:8}],
  ['bar',undefined,{baseline:8}],
  ['bar',undefined,{style:{...paints,barWidth:8}}],
  ['step-line','before',{step:'middle'}]
 ];
 let cases=0;
 for(const snapshotStorage of ['contiguous','segmented'])for(const orientation of ['vertical','horizontal'])for(const [kind,step,change] of changes){
  const ring=new RingBuffer(1024,{snapshotStorage});ring.appendMany(rows(0,1024));
  const initial=config(ring.snapshot(),orientation,kind,step),r=recorder(initial),{chart}=r;
  const old=r.scene.marks.slice(),oldCoordinates=old.map(m=>m.coordinates.slice());
  try{
   // A label change alone must not replace the committed geometry.
   chart.update({...initial,series:[{...initial.series[0],label:'renamed'}]});
   assert.equal(r.scene.marks.length,old.length);
   for(const [i,mark] of r.scene.marks.entries())assert.equal(mark,old[i]);
   ring.appendMany(rows(1024,1031));
   const series={...initial.series[0],data:ring.snapshot(),...change},next={...initial,series:[series]};
   chart.update(next);
   const source=rows(7,1031);
   verifyMarks(r.scene,oracle(source,orientation,kind,series.step,series.style,series.baseline??0));
   verifyHits(chart,source);
   for(const mark of r.scene.marks){assert.ok(!old.includes(mark));assert.equal(proofOf(mark),undefined);}
   for(const [i,mark] of old.entries())assert.deepEqual(mark.coordinates,oldCoordinates[i]);
   const current=r.scene.marks.slice();chart.update(next);
   for(const [i,mark] of r.scene.marks.entries())assert.equal(mark,current[i]);
   assert.equal(r.updates,3);cases++;
  }finally{chart.destroy();}
 }
 assert.equal(cases,32);
});

test('unrelated, reversed and cleared snapshots cannot publish a chronological renderer proof',()=>{
 for(const snapshotStorage of ['contiguous','segmented'])for(const kind of ['scatter','bar']){
  const ring=new RingBuffer(1024,{snapshotStorage});ring.appendMany(rows(0,1024));
  const initial=ring.snapshot(),make=data=>config(data,'vertical',kind),r=recorder(make(initial)),{chart}=r;
  ring.appendMany(rows(1024,1030));const later=ring.snapshot();
  const foreign=new RingBuffer(1024,{snapshotStorage});foreign.appendMany(rows(6,1030));
  const copied=new ColumnarData({x:Float64Array.from(rows(6,1030),p=>p.x),y:Float64Array.from(rows(6,1030),p=>p.y===null?NaN:p.y)});
  try{
   chart.update(make(later));assert.ok(proofOf(r.scene.marks[0]));
   const cases=[[initial,rows(0,1024)],[foreign.snapshot(),rows(6,1030)],[copied,rows(6,1030)]];
   ring.clear();ring.appendMany(rows(6,1030));cases.push([ring.snapshot(),rows(6,1030)]);
   for(const [data,source] of cases){
    const before=r.scene.marks[0];chart.update(make(data));
    verifyMarks(r.scene,oracle(source,'vertical',kind));verifyHits(chart,source);
    assert.notEqual(r.scene.marks[0],before);assert.equal(proofOf(r.scene.marks[0]),undefined);
   }
  }finally{chart.destroy();}
 }
});


test('step mode changes invalidate exact identity and equal-stride FIFO projections independently',()=>{
 for(const snapshotStorage of ['contiguous','segmented'])for(const orientation of ['vertical','horizontal']){
  const ring=new RingBuffer(1024,{snapshotStorage});ring.appendMany(rows(0,1024));
  const initial=config(ring.snapshot(),orientation,'step-line','before'),r=recorder(initial),{chart}=r;
  let cfg=initial,source=rows(0,1024);
  function verify(){verifyMarks(r.scene,oracle(source,orientation,'step-line',cfg.series[0].step));verifyHits(chart,source);}
  function change(step,data){
   const old=r.scene.marks.slice(),saved=old.map(m=>m.coordinates.slice());
   cfg={...cfg,series:[{...cfg.series[0],step,data}]};
   chart.update(cfg);verify();
   assert.ok(r.scene.marks.every(mark=>!old.includes(mark)&&proofOf(mark)===undefined));
   for(const [i,mark] of old.entries())assert.deepEqual(mark.coordinates,saved[i]);
  }
  try{
   verify();
   // Before and after have identical vertex counts, but different
   // corner locations. No source change is needed to invalidate.
   change('after',cfg.series[0].data);
   const current=r.scene.marks.slice();chart.update(cfg);
   for(const [i,mark] of r.scene.marks.entries())assert.equal(mark,current[i]);
   // A real chronological overlap cannot authorize copying corners
   // generated under a different mode, even at the same stride.
   ring.appendMany(rows(1024,1031));source=rows(7,1031);
   change('before',ring.snapshot());
   change('middle',cfg.series[0].data);
   change('after',cfg.series[0].data);
   assert.equal(r.updates,5);
  }finally{chart.destroy();}
 }
});
