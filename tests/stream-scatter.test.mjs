import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,LinearScale,buildScene,createChartEngine,createHitIndex,SeriesRegistry} from '../dist/index.js';
import {scatterHits} from '../dist/hit-storage.js';
import {countRunPrefix,countRunTail,tryExtendScatter} from '../dist/stream-geometry.js';
import {columnarSummary} from '../dist/data.js';
const row=i=>({x:i%100,y:i%19===18?null:(i*17)%100,size:i});
const config=(data,extra={},series={})=>({width:800,height:450,xAxis:{domain:[0,100]},yAxis:{domain:[0,100]},hitTesting:true,series:[{id:'a',kind:'scatter',data,...series}],...extra});
const recorder=()=>({scene:undefined,fail:false,render(scene){if(this.fail)throw Error('device');this.scene=scene;},destroy(){}});
function countMaps(fn){let count=0;const original=LinearScale.prototype.map;LinearScale.prototype.map=function(value){count++;return original.call(this,value);};try{fn();return count;}finally{LinearScale.prototype.map=original;}}
function traceUint(fn){const original=globalThis.Uint32Array;let count=0;globalThis.Uint32Array=new Proxy(original,{construct(target,args){count++;return Reflect.construct(target,args,target);}});try{fn();return count;}finally{globalThis.Uint32Array=original;}}
function equivalent(chart,cfg){
 const fresh=buildScene(cfg);assert.deepEqual(chart.getScene(),fresh);
 if(cfg.hitTesting){
  const expected=createHitIndex(fresh),p=fresh.plot;
  for(const q of [[p.x,p.y,0],[p.x+p.width*.3,p.y+p.height*.6,6],[p.x+p.width/2,p.y+p.height/2,Number.MAX_VALUE]])assert.deepEqual(chart.hitTest(...q),expected.hitTest(...q));
 }
}
test('ring scatter projects only new nonmissing rows and preserves one dense dot buffer in both orientations',()=>{
 for(const orientation of ['vertical','horizontal'])for(const hitTesting of [false,true]){
  const ring=new RingBuffer(3000);ring.appendMany(Array.from({length:3000},(_,i)=>({...row(i),y:i%97===96?null:(i*17)%100})));
  const cfg=config(ring.snapshot(),{orientation,hitTesting}),r=recorder();let chart;
  assert.equal(traceUint(()=>{chart=createChartEngine(cfg,r);}),0);
  const old=r.scene,coordinates=old.marks[0].coordinates.slice();
  ring.appendMany([row(3000),{x:1,y:null},row(3002),row(3003)]);
  const next=config(ring.snapshot(),{orientation,hitTesting});
  let incremental;assert.equal(traceUint(()=>{incremental=countMaps(()=>chart.update(next));}),0);
  const full=countMaps(()=>buildScene(next));assert.ok(incremental<full/20,incremental+' vs '+full);
  assert.notEqual(r.scene.marks[0].coordinates,old.marks[0].coordinates);
  assert.deepEqual(old.marks[0].coordinates,coordinates);equivalent(chart,next);
  if(hitTesting)assert.deepEqual(old.hitTargets,buildScene(cfg).hitTargets);
  chart.destroy();
 }
});
test('gap-only eviction/appending can reuse the mark but never stale source indices; all missing and fresh recovery',()=>{
 const points=[{x:1,y:null},{x:2,y:4,size:-0},{x:3,y:5},{x:4,y:null},{x:5,y:null},
  {x:6,y:null},{x:7,y:null},{x:8,y:null},{x:9,y:2},{x:10,y:2},{x:11,y:3},{x:12,y:null},{x:13,y:null},{x:14,y:6}];
 // Fixed, independently enumerated FIFO membership. The last update
 // expires a drawable row and appends a different one at equal count.
 const selected=[[1,2],[0,1],[0],[],[4],[3,4],[2,3,4],[1,2,3],[0,1,2],[0,1,4]];
 let checked=0;
 for(const snapshotStorage of ['contiguous','segmented'])for(const orientation of ['vertical','horizontal'])for(const hitTesting of [false,true]){
  const ring=new RingBuffer(5,{snapshotStorage});ring.appendMany(points.slice(0,5));
  const make=()=>config(ring.snapshot(),{
   width:192,height:192,insets:{left:32,right:32,top:32,bottom:32},orientation,hitTesting,
   xAxis:{domain:[0,16],viewport:[0,16]},yAxis:{domain:[0,16],viewport:[0,16]}
  },{style:{radius:2,fill:'red'}});
  const position=p=>orientation==='horizontal'?[32+8*p.y,32+8*p.x]:[32+8*p.x,160-8*p.y];
  function verify(scene,index,step){
   const wanted=selected[step].map(pointIndex=>{
    const point=points[step+pointIndex],[x,y]=position(point);
    return {source:{kind:'cartesian',seriesId:'a',pointIndex,point},geometry:{kind:'circle',x,y,radius:2}};
   });
   assert.deepEqual(scene.plot,{x:32,y:32,width:128,height:128});
   const marks=wanted.length?[{type:'dots',color:'red',radius:2,coordinates:Float64Array.from(wanted.flatMap(({geometry:g})=>[g.x,g.y]))}]:[];
   assert.deepEqual(scene.marks,marks);
   assert.deepEqual(scene.hitTargets,hitTesting?wanted:undefined);
   if(hitTesting){
    for(const point of points.filter(p=>p.y!==null)){
     const [x,y]=position(point),target=wanted.find(t=>t.source.point.x===point.x);
     assert.deepEqual(index.hitTest(x,y,0),target?{...target,distance:0}:undefined);
     assert.deepEqual(index.hitTest(x+2,y,0),target?{...target,distance:0}:undefined);
     assert.equal(index.hitTest(x+3,y,0),undefined);
    }
   }
   return wanted;
  }
  const r=recorder(),chart=createChartEngine(make(),r),history=[];
  try{
   const firstMark=r.scene.marks[0];
   for(let step=0;step<selected.length;step++){
    if(step){ring.append(points[step+4]);chart.update(make());}
    assert.deepEqual([...ring.snapshot()],points.slice(step,step+5));
    const scene=chart.getScene(),wanted=verify(scene,chart,step);
    if(step===1)assert.equal(r.scene.marks[0],firstMark,'gap-only update reuses the unchanged mark');
    if(hitTesting){
     assert.equal(chart.getHitTargetCount(),wanted.length);
     for(const [i,target] of wanted.entries())assert.deepEqual(chart.getHitTargetAt(i),target);
     assert.equal(chart.getHitTargetAt(wanted.length),undefined);
    }
    history.push([scene,hitTesting?createHitIndex(scene):undefined,step]);checked++;
   }
   for(const [scene,index,step] of history)verify(scene,index,step);
  }finally{chart.destroy();}
 }
 assert.equal(checked,80);
});
test('non-ring immutable scatter has compact mappings without changing standalone or custom builder semantics',()=>{
 const points=[{x:10,y:15},{x:20,y:null},{x:30,y:0,size:-0},{x:10,y:15}];
 const data=new ColumnarData({x:Float64Array.from(points,p=>p.x),y:Float64Array.from(points,p=>p.y??NaN),size:Float64Array.from(points,p=>p.size??NaN)});
 let chart;const cfg=config(data),r=recorder();
 assert.equal(traceUint(()=>{chart=createChartEngine(cfg,r);}),0);equivalent(chart,cfg);
 assert.deepEqual(r.scene.hitTargets.map(t=>t.source.pointIndex),[0,2,3]);
 const g=r.scene.hitTargets[0].geometry;assert.equal(chart.hitTest(g.x,g.y,0).source.pointIndex,3);
 assert.deepEqual(chart.getScene(),buildScene(config(points)));chart.destroy();
 const mapping=Uint32Array.of(3),registry=new SeriesRegistry().register('scatter',{build(){return [{type:'dots',coordinates:Float64Array.of(120,180),color:'red',radius:2,pointIndices:mapping}];}});
 const c=createChartEngine(cfg,recorder(),registry);mapping[0]=0;assert.equal(c.getScene().hitTargets[0].source.pointIndex,3);c.update(cfg);assert.equal(c.getScene().hitTargets[0].source.pointIndex,0);c.destroy();
});
test('stream scatter matches fresh time/log and named-axis projections and invalidates on key changes or failed renders',()=>{
 const ring=new RingBuffer(200);ring.appendMany(Array.from({length:200},(_,i)=>({x:i%100,y:i%17===0?null:1+i%90})));
 const axes={xAxis:{scale:'time',domain:[0,100],viewport:[10,90]},yAxis:{domain:[0,100]},yAxes:[{id:'secondary',scale:'log',domain:[1,100]}],orientation:'horizontal'};
 const r=recorder(),initial=config(ring.snapshot(),axes,{yAxis:'secondary'}),chart=createChartEngine(initial,r),old=chart.getScene(),q=[300,200,100],hit=chart.hitTest(...q);
 ring.append({x:50,y:4});r.fail=true;assert.throws(()=>chart.update(config(ring.snapshot(),axes,{yAxis:'secondary'})),/device/);assert.deepEqual(chart.getScene(),old);assert.deepEqual(chart.hitTest(...q),hit);
 r.fail=false;ring.append({x:5,y:80});
 for(const options of [axes,{...axes,width:900},{...axes,orientation:'vertical'},{...axes,yAxes:[{id:'secondary',scale:'log',domain:[1,200]}]}]){
  const next=config(ring.snapshot(),options,{yAxis:'secondary',style:{radius:5}});chart.update(next);equivalent(chart,next);ring.append({x:9,y:2});
 }
 ring.append({x:101,y:2});assert.throws(()=>chart.update(config(ring.snapshot(),axes,{yAxis:'secondary'})),/outside fixed domain/);chart.destroy();
});
test('seeded scatter updates preserve full parity through reverse/foreign snapshots, wraps, clears and configuration changes',()=>{
 let seed=0x5ca771;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
 for(const capacity of [1,2,7,32,150]){
  const ring=new RingBuffer(capacity),foreign=new RingBuffer(capacity);foreign.append(row(42));let saved=ring.snapshot();
  const r=recorder(),chart=createChartEngine(config(saved),r);
  for(let i=0;i<100;i++){
   if(random()<.05)ring.clear();else ring.appendMany(Array.from({length:Math.floor(random()*capacity*2)},()=>({x:Math.floor(random()*100),y:random()<.2?null:Math.floor(random()*100),size:random()})));
   const data=random()<.05?foreign.snapshot():random()<.1?saved:ring.snapshot();
   const cfg=config(data,{orientation:random()<.4?'horizontal':'vertical',hitTesting:random()<.8,width:random()<.1?900:800},{style:{radius:random()<.15?4:3}});
   chart.update(cfg);equivalent(chart,cfg);if(random()<.1)saved=ring.snapshot();
  }
  chart.destroy();
 }
});
test('fragmented stream uses explicit mapping, then safely returns to compact rows',()=>{
 const n=4096,ring=new RingBuffer(n);
 ring.appendMany(Array.from({length:n},(_,i)=>({x:i%100,y:i%2?null:i%100})));
 const r=recorder();let chart;
 assert.ok(traceUint(()=>{chart=createChartEngine(config(ring.snapshot()),r);})>0);
 let cfg=config(ring.snapshot());equivalent(chart,cfg);
 ring.appendMany(Array.from({length:n},(_,i)=>({x:i%100,y:i%100})));cfg=config(ring.snapshot());
 assert.equal(traceUint(()=>chart.update(cfg)),0);equivalent(chart,cfg);
 ring.append(row(n));cfg=config(ring.snapshot());assert.equal(traceUint(()=>chart.update(cfg)),0);equivalent(chart,cfg);chart.destroy();
 const data=new ColumnarData({x:Float64Array.of(1),y:Float64Array.of(2)});
 assert.throws(()=>scatterHits(data,'a',[{start:0,end:1}],[]),/Invalid native scatter geometry/);
 assert.throws(()=>scatterHits(data,'a',[],[{type:'dots',coordinates:Float64Array.of(1,2),radius:2,color:'red'}]),/Invalid native scatter run count/);
});

test('dense FIFO run deltas visit only affected boundaries and match scalar row counts',()=>{
 let seed=0x51920;const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
 function runsOf(rows){
  const runs=[];let i=0;
  while(i<rows.length){
   if(!rows[i]){i++;continue;}
   const start=i;while(i<rows.length&&rows[i])i++;
   runs.push({start,end:i,ascending:true});
  }
  return runs;
 }
 for(let t=0;t<1000;t++){
  const n=1+Math.floor(random()*512),old=Array.from({length:n},()=>random()>.35),expired=Math.floor(random()*n);
  const retained=old.slice(expired),tail=Array.from({length:Math.floor(random()*512)},()=>random()>.35),next=[...retained,...tail];
  const a=countRunPrefix(runsOf(old),expired),runs=runsOf(next),b=countRunTail(runs,retained.length);
  assert.equal(a,old.slice(0,expired).filter(Boolean).length);
  assert.equal(b.count,tail.filter(Boolean).length);
  const selected=[];
  for(let j=b.firstRun;j<runs.length;j++)for(let i=Math.max(runs[j].start,retained.length);i<runs[j].end;i++)selected.push(i);
  assert.deepEqual(selected,next.flatMap((v,i)=>v&&i>=retained.length?[i]:[]));
  assert.equal(old.filter(Boolean).length-a+b.count,next.filter(Boolean).length);
 }
 const runs=Array.from({length:10000},(_,i)=>({start:4*i,end:4*i+3,ascending:true}));
 let reads=0;
 const watched=new Proxy(runs,{get(target,key,receiver){if(typeof key==='string'&&/^\d+$/.test(key))reads++;return Reflect.get(target,key,receiver);}});
 assert.equal(countRunPrefix(watched,2),2);
 assert.deepEqual(countRunTail(watched,39998),{count:1,firstRun:9999});
 assert.equal(reads,4);
 assert.equal(countRunPrefix([],0),0);
 assert.deepEqual(countRunTail([],0),{count:0,firstRun:0});
 assert.deepEqual(countRunTail(runs,40000),{count:0,firstRun:10000});
 assert.deepEqual(countRunTail(runs,0),{count:30000,firstRun:0});
});
test('small-churn native scatter uses boundary run counts without full metadata traversal',()=>{
 const n=16000,ring=new RingBuffer(n);
 // Leave headroom under the 32-runs-per-block summary cap after append.
 const row=i=>({x:i%100,y:i%64===63?null:i%100});
 ring.appendMany(Array.from({length:n},(_,i)=>row(i)));
 const source=ring.snapshot(),oldRuns=columnarSummary(source).runs;
 assert.ok(oldRuns&&oldRuns.length>100);
 const coordinates=Float64Array.from(Array.from(source).flatMap(p=>p.y===null?[]:[p.x,p.y]));
 const originalCoordinates=coordinates.slice();
 const mark=Object.freeze({type:'dots',coordinates,color:'red',radius:2}),old={key:[source],markStart:0,markEnd:1,hitStart:0,hitEnd:0},previous={marks:[mark]};
 const context={x:{map:x=>x},y:{map:y=>y},style:{fill:'red',radius:2}};
 ring.appendMany([row(n),row(n+1),{x:3,y:null},row(n+3)]);
 const data=ring.snapshot(),runs=columnarSummary(data).runs;
 assert.ok(runs&&runs.length>100);
 const expected=Float64Array.from(Array.from(data).flatMap(p=>p.y===null?[]:[p.x,p.y]));
 // The full-count lane iterates both run arrays. Observe it directly,
 // outside unrelated scene preparation and hit range construction.
 const original=Array.prototype[Symbol.iterator];let iterations=0,extended;
 Array.prototype[Symbol.iterator]=function(){
  if(this===oldRuns||this===runs)iterations++;
  return original.call(this);
 };
 try{extended=tryExtendScatter(data,[data],old,previous,context,false);}
 finally{Array.prototype[Symbol.iterator]=original;}
 assert.equal(iterations,0);assert.ok(extended);
 assert.deepEqual(extended[0].coordinates,expected);
 assert.deepEqual(mark.coordinates,originalCoordinates);
});
test('bounded-run dense FIFO retains exact scatter and bar geometry across small and large updates',()=>{
 for(const kind of ['scatter','bar'])for(const orientation of ['vertical','horizontal'])for(const hitTesting of [false,true]){
  const n=1536,ring=new RingBuffer(n),row=i=>({x:i%100,y:i%32===31?null:i%100});
  ring.appendMany(Array.from({length:n},(_,i)=>row(i)));
  const make=()=>config(ring.snapshot(),{orientation,hitTesting},{kind}),r=recorder(),chart=createChartEngine(make(),r);
  for(const size of [1,3,7,1000,1]){
   const before=r.scene,old=chart.getScene();
   ring.appendMany(Array.from({length:size},(_,i)=>row(i+size)));
   const next=make();chart.update(next);assert.deepEqual(chart.getScene(),buildScene(next));assert.deepEqual(before,old);
   if(hitTesting){const p=old.plot,q=[p.x+p.width*.42,p.y+p.height*.64,6];assert.deepEqual(chart.hitTest(...q),createHitIndex(buildScene(next)).hitTest(...q));}
  }
  chart.destroy();
 }
});
