import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildScene,createChartEngine,createRegistry,ColumnarData,ChartEventError} from '../dist/index.js';

const columns=(ys=[1,2,3],xs=[1,2,3],sizes)=>new ColumnarData({x:Float64Array.from(xs),y:Float64Array.from(ys),...(sizes?{size:Float64Array.from(sizes)}:{})});
const line=(id,data,extra={})=>({id,kind:'line',data,...extra});
const spec=(series,extra={})=>({width:640,height:360,xAxis:{domain:[0,10]},yAxis:{domain:[0,10]},hitTesting:true,series,...extra});
function recorder(){return {scene:undefined,fail:false,render(scene){this.scene=scene;if(this.fail)throw Error('render failed');},destroy(){}};}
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
 const changed=spec([line('a',columns([4,5,6]))]);r.fail=true;assert.throws(()=>c.update(changed),/render failed/);r.fail=false;
 c.update(initial);assert.equal(r.scene.marks[0],first.marks[0]);
 assert.throws(()=>c.update(spec([a,line('bad',columns([2,3,4],[3,2,1]),{kind:'area'})])),/nondecreasing/);
 c.update(initial);assert.equal(r.scene.marks[0],first.marks[0]);
 const off=c.on('update',()=>{throw Error('observer')});assert.throws(()=>c.update(changed),ChartEventError);const committed=r.scene;off();c.update(changed);assert.equal(r.scene.marks[0],committed.marks[0]);equivalent(c,changed);c.destroy();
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
