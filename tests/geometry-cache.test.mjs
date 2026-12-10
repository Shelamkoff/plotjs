import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildScene,createChartEngine,createHitIndex,createRegistry,ColumnarData,ChartEventError} from '../dist/index.js';

const columns=(ys=[1,2,3],xs=[1,2,3],sizes)=>new ColumnarData({x:Float64Array.from(xs),y:Float64Array.from(ys),...(sizes?{size:Float64Array.from(sizes)}:{})});
const line=(id,data,extra={})=>({id,kind:'line',data,...extra});
const spec=(series,extra={})=>({width:640,height:360,xAxis:{domain:[0,10]},yAxis:{domain:[0,10]},hitTesting:true,series,...extra});
function recorder(){return {scene:undefined,fail:false,failure:Error('render failed'),render(scene){this.scene=scene;if(this.fail)throw this.failure;},destroy(){}};}
function equivalent(chart,next,registry){assert.deepEqual(chart.getScene(),buildScene(next,registry));}

test('unchanged independent series reuse committed marks and hit values',()=>{
 const a=line('a',columns()),b=line('b',columns([4,5,6])),initial=spec([a,b]);
 const renderer=recorder(),chart=createChartEngine(initial,renderer),old=renderer.scene;
 const next=spec([a,{...b,data:columns([5,6,7])}]);
 chart.update(next);const fresh=renderer.scene;
 assert.equal(fresh.marks[0],old.marks[0]);assert.notEqual(fresh.marks[1],old.marks[1]);
 assert.deepEqual(fresh.hitTargets[0],old.hitTargets[0]);assert.notDeepEqual(fresh.hitTargets[3],old.hitTargets[3]);equivalent(chart,next);
 const snapshot=chart.getScene();snapshot.marks[0].coordinates.fill(0);chart.update(next);
 assert.equal(renderer.scene.marks[0],fresh.marks[0]);equivalent(chart,next);chart.destroy();
});
test('all six independent built-ins can reuse geometry; changes to relevant options invalidate',()=>{
 const data=columns([2,4,6],[1,2,3],[1,2,3]);
 for(const [kind,changes] of [['line',[{viewportCulling:true},{sampling:{algorithm:'lttb',maxPointsPerSegment:3}}]],['area',[{baseline:1}]],['step-line',[{step:'before'}]],['scatter',[{style:{radius:7}}]],['bar',[{baseline:2}]],['bubble',[{sizeDomainMax:6}]]]){
  const r=recorder(),s=line('a',data,{kind}),c=createChartEngine(spec([s]),r);let old=r.scene;
  c.update(spec([{...s,label:'new label'}]));assert.equal(r.scene.marks[0],old.marks[0]);
  for(const change of changes){old=r.scene;const next=spec([{...s,...change}]);c.update(next);assert.notEqual(r.scene.marks[0],old.marks[0]);equivalent(c,next);}
  c.destroy();
 }
});
test('geometry keys account for current axis projections, orientation, style and picking mode',()=>{
 const a=line('a',columns([2,4,6])),r=recorder(),c=createChartEngine(spec([a]),r);
 const changes=[{xAxis:{domain:[0,20]}},{xAxis:{domain:[0,20],viewport:[1,4]}},{xAxis:{domain:[0,30],viewport:[1,4]}},{xAxis:{domain:[1,30],viewport:[1,4],scale:'log'}},{orientation:'horizontal'},{width:800},{height:400},{theme:{palette:['red']}},{theme:{lineWidth:5}},{hitTesting:false}];
 let current=spec([a]);
 for(const extra of changes){const old=r.scene;current={...current,...extra};c.update(current);assert.notEqual(r.scene.marks[0],old.marks[0]);equivalent(c,current);}
 c.destroy();
});
test('palette order, visibility and named axes follow the current scene; tie order is current draw order',()=>{
 const data=columns([2,4,6]),a=line('a',data,{style:{stroke:'red',fill:'red'}}),b=line('b',data,{style:{stroke:'blue',fill:'blue'},yAxis:'secondary'});
 const base={yAxes:[{id:'secondary',domain:[0,10]}]},r=recorder(),c=createChartEngine(spec([a,b],base),r),old=r.scene;
 const next=spec([b,a],base);c.update(next);assert.equal(r.scene.marks[0],old.marks[1]);assert.equal(r.scene.marks[1],old.marks[0]);equivalent(c,next);
 const p=r.scene.hitTargets[0].geometry;assert.equal(c.hitTest(p.x,p.y,0).source.seriesId,'a');
 const hidden=spec([b,a],{...base,hiddenIds:['b']});c.update(hidden);equivalent(c,hidden);assert.equal(r.scene.marks[0],old.marks[0]);
 c.update(next);assert.notEqual(r.scene.marks[0],old.marks[1]);assert.equal(r.scene.marks[1],old.marks[0]);
 const changed=spec([b,a],{yAxes:[{id:'secondary',domain:[0,20]}]});const before=r.scene;c.update(changed);assert.notEqual(r.scene.marks[0],before.marks[0]);assert.equal(r.scene.marks[1],before.marks[1]);equivalent(c,changed);c.destroy();
});
test('rows, custom definitions and stacked bars rebuild; unchanged grouped columns can reuse geometry',()=>{
 const registry=createRegistry();let customBuilds=0;
 registry.register('custom',{build(s,ctx){customBuilds++;return [{type:'dots',coordinates:new Float64Array([ctx.x.map(1),ctx.y.map(customBuilds)]),radius:3,color:'red'}];}});
 const rows=[{x:1,y:2}],data=columns(),a=line('a',Object.freeze(rows)),b=line('b',data,{kind:'custom'}),bar=line('bar',data,{kind:'bar'}),initial=spec([a,b,bar],{barLayout:'grouped'}),r=recorder(),c=createChartEngine(initial,r,registry),old=r.scene;
 rows[0].y=5;c.update(initial);assert.equal(customBuilds,2);assert.notEqual(r.scene.marks[0],old.marks[0]);assert.notEqual(r.scene.marks[1],old.marks[1]);assert.equal(r.scene.marks[2],old.marks[2]);assert.equal(r.scene.hitTargets[0].source.point.y,5);c.destroy();
 const bars=[line('a',columns([1,2,3]),{kind:'bar'}),line('b',columns([2,3,4]),{kind:'bar'})],stacked=spec(bars,{barLayout:'stacked'}),rs=recorder(),cs=createChartEngine(stacked,rs),previous=rs.scene;
 const next=spec([{...bars[0],data:columns([2,3,4])},bars[1]],{barLayout:'stacked'});cs.update(next);assert.notEqual(rs.scene.marks[1],previous.marks[1]);equivalent(cs,next);cs.destroy();
});
test('failed render or build cannot replace the last committed cache; observer failure can',()=>{
 const a=line('a',columns()),initial=spec([a]),r=recorder(),c=createChartEngine(initial,r),first=r.scene;
 const changed=spec([line('a',columns([4,5,6]))]),old=c.getScene(),oldIndex=createHitIndex(old);
 const {x,y}=old.hitTargets[0].geometry,oldHit={...old.hitTargets[0],distance:0};
 let updates=0;c.on('update',()=>updates++);
 try{
  assert.deepEqual(c.hitTest(x,y,0),oldHit);
  const frame=c.getFrame();r.fail=true;
  assert.throws(()=>c.update(changed),e=>e===r.failure);
  assert.notEqual(r.scene,first,'the renderer observed a rejected candidate');
  assert.equal(c.getFrame(),frame);assert.deepEqual(c.getScene(),old);
  assert.deepEqual(c.hitTest(x,y,0),oldHit);assert.equal(updates,0);
  r.fail=false;c.update(initial);assert.equal(r.scene.marks[0],first.marks[0]);
  const recovered=c.getFrame();
  assert.throws(()=>c.update(spec([a,line('bad',columns([2,3,4],[3,2,1]),{kind:'area'})])),{name:'RangeError',message:'Area requires nondecreasing X order within a segment'});
  assert.equal(c.getFrame(),recovered);assert.deepEqual(c.getScene(),old);
  assert.deepEqual(c.hitTest(x,y,0),oldHit);assert.equal(updates,1);
  c.update(initial);assert.equal(r.scene.marks[0],first.marks[0]);
  const observer=Error('observer'),off=c.on('update',()=>{throw observer;});
  assert.throws(()=>c.update(changed),error=>{
   assert.ok(error instanceof ChartEventError);assert.equal(error.eventType,'update');
   assert.deepEqual(error.errors,[observer]);assert.equal(error.errors[0],observer);return true;
  });
  const committed=r.scene;assert.notEqual(c.getFrame(),recovered);assert.equal(updates,3);
  assert.equal(c.hitTest(x,y,0),undefined);assert.deepEqual(oldIndex.hitTest(x,y,0),oldHit);
  equivalent(c,changed);off();c.update(changed);
  assert.equal(r.scene.marks[0],committed.marks[0]);assert.equal(updates,4);equivalent(c,changed);
 }finally{c.destroy();}
});
test('standalone scenes stay independent, including buffers',()=>{
 const s=spec([line('a',columns())]),a=buildScene(s),b=buildScene(s);assert.notEqual(a.marks[0],b.marks[0]);a.marks[0].coordinates.fill(0);assert.notDeepEqual(a.marks,b.marks);
});

test('seeded mixed updates agree with fresh builds, including auto ranges and pick order',()=>{
 let seed=0x5ca1e;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
 const choose=values=>values[Math.floor(random()*values.length)];
 const kinds=['line','area','step-line','scatter','bar','bubble'];
 const data=()=>columns([2,NaN,4,6,8].map(y=>Number.isNaN(y)?NaN:y*random()+1),[1,2,3,4,5],[1,2,3,4,5]);
 const r=recorder();let current=spec(kinds.map(kind=>line(kind,data(),{kind}))),c=createChartEngine(current,r),reuses=0;
 for(let trial=0;trial<300;trial++){
  const previous=r.scene,action=Math.floor(random()*13),series=current.series.slice(),i=Math.floor(random()*series.length),s=series[i];
  switch(action){
   case 0:series[i]={...s,data:data()};break;
   case 1:series[i]={...s,style:{stroke:choose(['red','blue']),radius:choose([2,4,8]),barWidth:choose([4,8])}};break;
   case 2:series.reverse();break;
   case 3:current={...current,hiddenIds:random()<.3?[]:[s.id]};break;
   case 4:current={...current,orientation:choose(['vertical','horizontal'])};break;
   case 5:current={...current,hitTesting:!current.hitTesting};break;
   case 6:current={...current,xAxis:choose([{domain:[0,10]},{domain:[1,10],scale:'log'},{domain:[0,10],viewport:[1,5]},{}])};break;
   case 7:current={...current,yAxis:choose([{domain:[0,20]},{domain:[0,20],viewport:[1,10]},{}])};break;
   case 8:current={...current,width:choose([640,800]),height:choose([360,480])};break;
   case 9:current={...current,theme:{palette:choose([['red','blue'],['orange','green']]),lineWidth:choose([1,3])}};break;
   case 10:current={...current,barLayout:choose(['overlay','grouped','stacked'])};break;
   case 11:series[i]={...s,label:`name ${trial}`};break;
   case 12:current={...current,yAxis:{...current.yAxis,ticks:choose([3,5,7]),format:String}};break;
  }
  current={...current,series};c.update(current);equivalent(c,current);
  reuses+=r.scene.marks.filter(m=>previous.marks.includes(m)).length;
  if(current.hitTesting&&r.scene.hitTargets.length){
   const fresh=createChartEngine(current,{render(){},destroy(){}});const p=r.scene.plot;
   for(let j=0;j<3;j++){const x=p.x+random()*p.width,y=p.y+random()*p.height;assert.deepEqual(c.hitTest(x,y,10),fresh.hitTest(x,y,10));}
   fresh.destroy();
  }
 }
 assert.ok(reuses>0);c.destroy();
});
test('scalar option snapshots invalidate in-place mutations; signed-zero changes remain distinguishable',()=>{
 const s=line('a',columns([2,4,6]),{kind:'area',baseline:0,style:{lineWidth:2},sampling:{algorithm:'min-max',maxPointsPerSegment:4}}),cfg=spec([s]),r=recorder(),c=createChartEngine(cfg,r);
 for(const mutate of [()=>{s.baseline=-0;},()=>{s.style.lineWidth=4;},()=>{s.sampling.maxPointsPerSegment=6;},()=>{cfg.xAxis.domain[1]=20;}]){
  const previous=r.scene;mutate();c.update(cfg);assert.notEqual(r.scene.marks[0],previous.marks[0]);equivalent(c,cfg);
 }
 c.destroy();
});

test('radius and picking changes invalidate committed geometry while current paint order and detached indexes stay exact',()=>{
 const rows=[{x:4,y:4},{x:12,y:12}],data=columns([4,12],[4,12]);
 // Pin both resolved colors so reordering alone cannot change the cache key.
 const a=line('a',data,{kind:'scatter',style:{radius:2,fill:'red',stroke:'red'}}),
  b=line('b',data,{kind:'scatter',style:{radius:4,fill:'blue',stroke:'blue'}});
 for(const orientation of ['vertical','horizontal']){
  // Fixed 128px plot, both axes explicitly [0,16]. Changing radius
  // cannot affect these projections, so a stale cache is observable.
  a.style.radius=2;a.style.fill='red';
  const horizontal=orientation==='horizontal',insets={left:32,right:32,top:32,bottom:32};
  const cfg=(series,hitTesting=true)=>({width:192,height:192,insets,orientation,hitTesting,
   xAxis:{domain:[0,16],viewport:[0,16]},yAxis:{domain:[0,16],viewport:[0,16]},series});
  const center=point=>horizontal?[32+8*point.y,32+8*point.x]:[32+8*point.x,160-8*point.y];
  const initial=cfg([a,b]),r=recorder(),chart=createChartEngine(initial,r);
  function wanted(series){
   return series.flatMap(s=>rows.map((point,pointIndex)=>{
    const [x,y]=center(point);
    return {source:{kind:'cartesian',seriesId:s.id,pointIndex,point},geometry:{kind:'circle',x,y,radius:s.style.radius}};
   }));
  }
  function verify(series,hitTesting=true){
   const scene=chart.getScene(),hits=wanted(series);
   assert.deepEqual(scene.plot,{x:32,y:32,width:128,height:128});
   assert.deepEqual(scene.marks,series.map(s=>({type:'dots',color:s.style.fill,radius:s.style.radius,coordinates:Float64Array.from(rows.flatMap(center))})));
   assert.deepEqual(scene.hitTargets,hitTesting?hits:undefined);
   assert.equal(chart.getFrame().hitTesting,hitTesting);
   if(hitTesting){
    assert.equal(chart.getHitTargetCount(),hits.length);
    for(const [i,t] of hits.entries())assert.deepEqual(chart.getHitTargetAt(i),t);
    for(const [i,point] of rows.entries()){
     const [x,y]=center(point);
     for(const d of [0,2,3,4,5,8,9]){
      const winner=hits.filter(h=>h.source.pointIndex===i).findLast(h=>h.geometry.radius>=d);
      assert.deepEqual(chart.hitTest(x+d,y,0),winner?{...winner,distance:0}:undefined);
     }
    }
   }else{
    for(const fn of [()=>chart.getHitTargetCount(),()=>chart.getHitTargetAt(0),()=>chart.hitTest(...center(rows[0]),0)])
     assert.throws(fn,{name:'Error',message:'Hit testing is disabled'});
   }
   return hits;
  }
  try{
   const first=verify([a,b]),oldScene=chart.getScene(),oldIndex=createHitIndex(oldScene),marks=r.scene.marks;
   chart.update(cfg([b,a]));verify([b,a]);
   assert.equal(r.scene.marks[0],marks[1]);assert.equal(r.scene.marks[1],marks[0]);
   // In-place option mutation must not mutate the cached key.
   a.style.radius=8;chart.update(cfg([b,a]));verify([b,a]);
   assert.equal(r.scene.marks[0],marks[1]);assert.notEqual(r.scene.marks[1],marks[0]);
   const [x,y]=center(rows[0]);
   assert.deepEqual(oldIndex.hitTest(x+3,y,0),{...first[2],distance:0});
   assert.equal(oldIndex.hitTest(x+5,y,0),undefined);
   assert.deepEqual(oldScene.hitTargets,first);
   a.style.fill='green';chart.update(cfg([b,a]));verify([b,a]);
   chart.update(cfg([b,a],false));verify([b,a],false);
   chart.update(cfg([b,a]));verify([b,a]);
   chart.update(cfg([a]));verify([a]);
   assert.deepEqual(oldIndex.hitTest(x,y,0),{...first[2],distance:0});
  }finally{chart.destroy();}
 }
});
