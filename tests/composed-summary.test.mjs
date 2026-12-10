import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,createRegistry,createChartEngine,buildScene,createHitIndex} from '../dist/index.js';
import {composedSummary} from '../dist/composed-summary.js';
import {buildCachedScene} from '../dist/scene.js';
import {prepareBars} from '../dist/bar-layout.js';
import {resolveTheme,resolveStyle} from '../dist/theme.js';

const row=(i,direction=1)=>({x:i*direction,y:i%97===96?null:i%21-10,size:i});
const columns=rows=>new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN),size:Float64Array.from(rows,p=>p.size??NaN)});
const series=(id,data,extra={})=>({id,kind:'bar',data,style:{barWidth:4},...extra});
const spec=(series,extra={})=>({width:800,height:450,xAxis:{domain:[-100000,100000]},yAxis:{domain:[-100,100]},barLayout:'grouped',hitTesting:true,series,...extra});
const recorder=()=>({scene:undefined,fail:false,render(scene){if(this.fail)throw Error('device');this.scene=scene;},destroy(){}});
function reads(fn){
 const px=ColumnarData.prototype.xAt,py=ColumnarData.prototype.yAt,counts={x:0,y:0};
 ColumnarData.prototype.xAt=function(i){counts.x++;return px.call(this,i);};
 ColumnarData.prototype.yAt=function(i){counts.y++;return py.call(this,i);};
 try{fn();return counts;}finally{ColumnarData.prototype.xAt=px;ColumnarData.prototype.yAt=py;}
}
function oracle(data){
 const rows=Array.from(data),seen=new Set();let count=0,increasing=true,decreasing=true;
 for(let i=0;i<rows.length;i++){
  const p=rows[i];if(seen.has(p.x))return {duplicate:true,count:0,order:'duplicate'};
  seen.add(p.x);if(p.y!==null)count++;
  if(i){increasing&&=p.x>rows[i-1].x;decreasing&&=p.x<rows[i-1].x;}
 }
 return {duplicate:false,count,order:rows.length<2?'trivial':increasing?'ascending':decreasing?'descending':'unordered'};
}
function plan(input,mode,previous){
 const registry=createRegistry(),theme=resolveTheme();
 return prepareBars(input.map((s,i)=>({series:s,definition:registry.get('bar'),style:resolveStyle(theme,i,s.style)})),mode,theme.barGap,()=> 'linear',new Map(),previous);
}
const rowSpec=cfg=>({...cfg,series:cfg.series.map(s=>({...s,data:Array.from(s.data)}))});
function equivalent(chart,cfg){
 const expected=buildScene(rowSpec(cfg));assert.deepEqual(chart.getScene(),expected);
 if(cfg.hitTesting){const p=expected.plot,index=createHitIndex(expected);for(const q of [[p.x,p.y,0],[p.x+p.width*.42,p.y+p.height*.64,6],[p.x+p.width/2,p.y+p.height/2,Number.MAX_VALUE]])assert.deepEqual(chart.hitTest(...q),index.hitTest(...q));}
}
test('strict ascending and descending FIFO sources validate only appended edges, including missing rows',()=>{
 for(const direction of [1,-1]){
  const n=100000,ring=new RingBuffer(n);
  ring.appendMany(Array.from({length:n},(_,i)=>row(i,direction)));
  let old=ring.snapshot();assert.deepEqual(composedSummary(old),oracle(old));
  for(const batch of [1,31,100,1025]){
   ring.appendMany(Array.from({length:batch},(_,i)=>row(n+i+(ring.at(ring.length-1).size-n+1),direction)));
   const next=ring.snapshot();let actual;
   // Snapshot construction occurs before instrumentation.
   const c=reads(()=>{actual=composedSummary(next,old);});
   assert.equal(c.x,batch+1);assert.equal(c.y,0);assert.deepEqual(actual,oracle(next));
   assert.deepEqual(composedSummary(old),oracle(old));
   assert.deepEqual(reads(()=>composedSummary(next,old)),{x:0,y:0});old=next;
  }
 }
});
test('direction reversal falls back to exact uniqueness and a single retained row may change direction',()=>{
 const ring=new RingBuffer(6);ring.appendMany(Array.from({length:6},(_,i)=>({x:i,y:1})));
 let old=ring.snapshot();composedSummary(old);
 ring.append({x:-10,y:null});let next=ring.snapshot();
 assert.deepEqual(composedSummary(next,old),oracle(next));assert.equal(composedSummary(next).order,'unordered');old=next;
 ring.append({x:4,y:null});next=ring.snapshot();assert.equal(composedSummary(next,old).duplicate,true);old=next;
 ring.appendMany(Array.from({length:6},(_,i)=>({x:20-i,y:i})));next=ring.snapshot();
 assert.deepEqual(composedSummary(next,old),oracle(next));assert.equal(composedSummary(next).order,'descending');
 const one=new RingBuffer(3);one.appendMany([{x:1,y:null},{x:2,y:2},{x:3,y:3}]);old=one.snapshot();composedSummary(old);
 one.appendMany([{x:2,y:null},{x:1,y:1}]);next=one.snapshot();
 assert.deepEqual(reads(()=>assert.equal(composedSummary(next,old).order,'descending')),{x:3,y:0});
 assert.deepEqual(composedSummary(next),oracle(next));
});
test('duplicates in gaps and signed-zero keys are rejected even across retained/new boundaries',()=>{
 for(const initial of [[-2,-1,-0],[2,1,0]]){
  const ring=new RingBuffer(4);ring.appendMany(initial.map(x=>({x,y:null})));
  const old=ring.snapshot();assert.equal(composedSummary(old).duplicate,false);
  ring.append({x:initial[2]===0?0:-0,y:null});const next=ring.snapshot();
  assert.equal(composedSummary(next,old).duplicate,true);
  for(const id of ['a','b'])assert.throws(()=>plan([series(id,next)],'grouped',new Map([[id,old]])),new RegExp('Duplicate X in composed bar series '+id));
 }
 const ring=new RingBuffer(10);ring.appendMany([{x:1,y:1},{x:2,y:null},{x:3,y:2}]);const old=ring.snapshot();composedSummary(old);
 ring.append({x:1,y:null});assert.equal(composedSummary(ring.snapshot(),old).duplicate,true);
});
test('fragmented overlapping windows reuse exact published counts without reading Y rows',()=>{
 const n=34000,ring=new RingBuffer(n),row=i=>({x:i,y:i%2?null:1});
 ring.appendMany(Array.from({length:n},(_,i)=>row(i)));
 let old=ring.snapshot();assert.deepEqual(composedSummary(old),oracle(old));
 for(let t=0;t<10;t++){
  const batch=t+1,start=ring.at(n-1).x+1;ring.appendMany(Array.from({length:batch},(_,i)=>row(start+i)));
  const next=ring.snapshot();let actual;const c=reads(()=>{actual=composedSummary(next,old);});
  assert.deepEqual(c,{x:batch+1,y:0});assert.deepEqual(actual,oracle(next));old=next;
 }
});
test('reverse, foreign, cleared and invalid predecessors cannot prove new uniqueness',()=>{
 const ring=new RingBuffer(100);ring.appendMany(Array.from({length:100},(_,i)=>row(i)));
 const older=ring.snapshot();ring.append(row(100));const newer=ring.snapshot();composedSummary(newer);
 assert.equal(reads(()=>assert.deepEqual(composedSummary(older,newer),{order:'ascending',duplicate:false,count:99})).x,100);
 const other=new RingBuffer(100);other.appendMany(Array.from({length:100},(_,i)=>row(i+1)));
 const foreign=other.snapshot();assert.equal(reads(()=>composedSummary(foreign,newer)).x,100);
 ring.clear();ring.appendMany(Array.from({length:100},(_,i)=>row(i+2)));
 const cleared=ring.snapshot();assert.equal(reads(()=>composedSummary(cleared,newer)).x,100);
 const bad=new RingBuffer(5);bad.appendMany([{x:1,y:null},{x:1,y:2},{x:2,y:3}]);const invalid=bad.snapshot();assert.equal(composedSummary(invalid).duplicate,true);
 bad.appendMany([{x:3,y:1},{x:4,y:1},{x:5,y:1},{x:6,y:1}]);const recovered=bad.snapshot();
 assert.equal(reads(()=>composedSummary(recovered,invalid)).x,5);assert.deepEqual(composedSummary(recovered),oracle(recovered));
});
test('actual grouped FIFO commits avoid retained X reads and preserve complete geometry and hits',()=>{
 const n=4000,ring=new RingBuffer(n);ring.appendMany(Array.from({length:n},(_,i)=>row(i)));
 const data=columns(Array.from({length:n},(_,i)=>row(i))),r=recorder(),make=()=>spec([series('a',ring.snapshot()),series('b',data)]),chart=createChartEngine(make(),r);
 const saved=r.scene;
 ring.appendMany(Array.from({length:100},(_,i)=>row(n+i)));
 const next=make(),c=reads(()=>chart.update(next));
 assert.ok(c.x<=202,'x reads '+c.x);assert.equal(r.scene.marks[1],saved.marks[1]);equivalent(chart,next);
 chart.destroy();
});
test('composed-source provenance is current-only and independent of stack endpoint eligibility',()=>{
 const ring=new RingBuffer(256);ring.appendMany(Array.from({length:256},(_,i)=>row(i)));
 const data=ring.snapshot(),mutable=[{x:1,y:1}],registry=createRegistry();
 let cfg=spec([series('a',data),series('b',mutable)],{barLayout:'stacked'}),b=buildCachedScene(cfg,registry);
 assert.ok(!b.geometry.has('a'));assert.equal(b.composedSources.get('a'),data);assert.equal(b.composedSources.has('b'),false);
 ring.append(row(256));const next=ring.snapshot();cfg=spec([series('a',next),series('b',mutable)],{barLayout:'stacked'});
 const old=b;b=buildCachedScene(cfg,registry,b);
 assert.equal(b.composedSources.get('a'),next);assert.equal(old.composedSources.get('a'),data);
 assert.deepEqual(b.scene,buildScene(rowSpec(cfg)));
 const p=plan([series('a',next)],'stacked',old.composedSources);
 assert.equal(p.composedSources.get('a'),next);
 for(const opts of [{hiddenIds:['a']},{barLayout:'overlay'}]){
  const changed=buildCachedScene({...cfg,...opts},registry,b);assert.equal(changed.composedSources,undefined);
 }
});
test('failed candidates never replace committed uniqueness provenance or geometry',()=>{
 const ring=new RingBuffer(1000);ring.appendMany(Array.from({length:1000},(_,i)=>row(i)));
 const r=recorder(),make=()=>spec([series('a',ring.snapshot())]),chart=createChartEngine(make(),r),saved=r.scene;
 ring.append({x:500,y:null});assert.throws(()=>chart.update(make()),/Duplicate X/);assert.equal(r.scene,saved);
 ring.clear();ring.appendMany(Array.from({length:1000},(_,i)=>row(i+1000)));r.fail=true;assert.throws(()=>chart.update(make()),/device/);assert.equal(r.scene,saved);
 r.fail=false;chart.update(make());equivalent(chart,make());chart.destroy();
});
test('seeded snapshot growth, wraps, gaps, nonmonotone order and skipped frames agree with Set oracle',()=>{
 let seed=0x451a;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
 for(const n of [1,2,7,32,1025]){
  const ring=new RingBuffer(n);let previous=ring.snapshot(),x=0;
  for(let t=0;t<100;t++){
   if(rand()<.05){ring.clear();x=0;}else ring.appendMany(Array.from({length:Math.floor(rand()*Math.min(n*2,30))+1},()=>({x:rand()<.85?++x:Math.floor(rand()*x),y:rand()<.25?null:1})));
   const next=ring.snapshot();assert.deepEqual(composedSummary(next,previous),oracle(next));
   if(t%4!==0)previous=next;
  }
 }
});

test('composed FIFO revalidates nonadjacent duplicate X after direction changes and recovers without stale geometry',()=>{
 // Explicit row histories and expected order/count do not depend on
 // RingBuffer, production summaries or a fresh scene.
 const p=(x,y)=>({x,y});
 const first=[p(2,2),p(4,null),p(6,4),p(8,1)];
 const stages=[
  {append:[p(6,null)],rows:[p(4,null),p(6,4),p(8,1),p(6,null)],order:'duplicate',count:0},
  {append:[p(3,3)],rows:[p(6,4),p(8,1),p(6,null),p(3,3)],order:'duplicate',count:0},
  {append:[p(2,2)],rows:[p(8,1),p(6,null),p(3,3),p(2,2)],order:'descending',count:3},
  {append:[p(10,4)],rows:[p(6,null),p(3,3),p(2,2),p(10,4)],order:'unordered',count:3},
  {append:[p(3,null)],rows:[p(3,3),p(2,2),p(10,4),p(3,null)],order:'duplicate',count:0},
  {append:[p(12,2),p(10,null),p(8,4),p(6,1)],rows:[p(12,2),p(10,null),p(8,4),p(6,1)],order:'descending',count:3}
 ];
 let checked=0;
 for(const snapshotStorage of ['contiguous','segmented'])for(const barLayout of ['grouped','stacked'])for(const orientation of ['vertical','horizontal']){
  const ring=new RingBuffer(4,{snapshotStorage});ring.appendMany(first);
  const make=()=>spec([series('a',ring.snapshot(),{style:{barWidth:4,fill:'red'}})],{
   width:192,height:192,insets:{left:32,right:32,top:32,bottom:32},orientation,barLayout,
   xAxis:{domain:[0,16],viewport:[0,16]},yAxis:{domain:[0,16],viewport:[0,16]}});
  const horizontal=orientation==='horizontal';
  function verify(scene,index,rows){
   const hits=rows.flatMap((point,pointIndex)=>{
    if(point.y===null)return [];
    const category=32+8*point.x-2,extent=8*point.y;
    const geometry=horizontal?{kind:'rect',x:32,y:category,width:extent,height:4}:
      {kind:'rect',x:category,y:160-extent,width:4,height:extent};
    return [{source:{kind:'cartesian',seriesId:'a',pointIndex,point},geometry}];
   });
   assert.deepEqual(scene.plot,{x:32,y:32,width:128,height:128});
   assert.deepEqual(scene.marks,[{type:'rects',color:'red',coordinates:Float64Array.from(hits.flatMap(({geometry:g})=>[g.x,g.y,g.width,g.height]))}]);
   assert.deepEqual(scene.hitTargets,hits);
   // All visible values are at least one, so the half-unit probe
   // intersects exactly the bar at the independently known category.
   for(const x of [2,3,4,6,8,10,12]){
    const target=hits.find(t=>t.source.point.x===x),position=horizontal?[36,32+8*x]:[32+8*x,156];
    assert.deepEqual(index.hitTest(...position,0),target?{...target,distance:0}:undefined);
   }
   return hits;
  }
  let renders=0,updates=0;
  const chart=createChartEngine(make(),{render(){renders++;},destroy(){}});chart.on('update',()=>updates++);
  const oldScene=chart.getScene(),oldIndex=createHitIndex(oldScene);
  let committedRows=first,commits=0;
  const current=()=>{
   const hits=verify(chart.getScene(),chart,committedRows);
   assert.equal(chart.getHitTargetCount(),hits.length);
   for(const [i,t] of hits.entries())assert.deepEqual(chart.getHitTargetAt(i),t);
   assert.deepEqual([renders,updates],[commits+1,commits]);
  };
  try{
   current();
   for(const stage of stages){
    ring.appendMany(stage.append);const data=ring.snapshot(),frame=chart.getFrame();
    assert.deepEqual([...data],stage.rows);
    // Exercise the chart before the internal summary to avoid
    // accidentally warming a cache and bypassing incremental proof.
    if(stage.order==='duplicate'){
     assert.throws(()=>chart.update(make()),{name:'RangeError',message:'Duplicate X in composed bar series a'});
     assert.equal(chart.getFrame(),frame);
    }else{
     chart.update(make());committedRows=stage.rows;commits++;
     assert.notEqual(chart.getFrame(),frame);
    }
    assert.deepEqual(composedSummary(data),{order:stage.order,duplicate:stage.order==='duplicate',count:stage.count});
    current();verify(oldScene,oldIndex,first);checked++;
   }
  }finally{chart.destroy();}
 }
 assert.equal(checked,48);
});
