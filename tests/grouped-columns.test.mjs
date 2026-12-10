import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,LinearScale,buildScene,createChartEngine,createRegistry,createHitIndex,SeriesRegistry} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {carryStreamGrids,createCachedHitIndex} from '../dist/hit.js';
import {prepareBars} from '../dist/bar-layout.js';
import {resolveStyle,resolveTheme} from '../dist/theme.js';

const columns=rows=>new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN),size:Float64Array.from(rows,p=>p.size??NaN)});
const series=(id,data,extra={})=>({id,kind:'bar',data,style:{barWidth:4},...extra});
const spec=(series,extra={})=>({width:800,height:450,xAxis:{domain:[0,10000]},yAxis:{domain:[-10,15]},barLayout:'grouped',hitTesting:true,series,...extra});
const recorder=()=>({scene:undefined,fail:false,render(scene){if(this.fail)throw Error('device');this.scene=scene;},destroy(){}});
const rows=(n,offset=0)=>Array.from({length:n},(_,i)=>({x:i+offset,y:i%97===96?null:i%21-10,size:i}));
function trace(name,fn){const original=globalThis[name],sizes=[];globalThis[name]=new Proxy(original,{construct(target,args){const a=Reflect.construct(target,args,target);sizes.push(a.length);return a;}});try{return {value:fn(),sizes};}finally{globalThis[name]=original;}}
function reads(fn){const original=ColumnarData.prototype.xAt;let n=0;ColumnarData.prototype.xAt=function(i){n++;return original.call(this,i);};try{fn();return n;}finally{ColumnarData.prototype.xAt=original;}}
function maps(fn){const original=LinearScale.prototype.map;let n=0;LinearScale.prototype.map=function(x){n++;return original.call(this,x);};try{fn();return n;}finally{LinearScale.prototype.map=original;}}
const rowSpec=cfg=>({...cfg,series:cfg.series.map(s=>({...s,data:Array.from(s.data)}))});
function equivalent(chart,cfg){const expected=buildScene(rowSpec(cfg));assert.deepEqual(chart.getScene(),expected);assert.deepEqual(buildScene(cfg),expected);if(cfg.hitTesting){const p=expected.plot,index=createHitIndex(expected);for(const q of [[p.x,p.y,0],[p.x+p.width*.42,p.y+p.height*.64,6],[p.x+p.width/2,p.y+p.height/2,Number.MAX_VALUE]])assert.deepEqual(chart.hitTest(...q),index.hitTest(...q));}}
function fixture(cfg){const registry=createRegistry(),cache=new WeakMap();let built=buildCachedScene(cfg,registry);return {get built(){return built;},grid(id){return cache.get(built.geometry.get(id)?.key)?.stream;},index(){return createCachedHitIndex(built,cache);},update(next){const candidate=buildCachedScene(next,registry,built);carryStreamGrids(built,candidate,cache);built=candidate;}};}

test('immutable grouped preparation eliminates logical segment buffers and caches uniqueness',()=>{
 const n=3000,data=columns(rows(n)),cfg=spec([series('a',data),series('b',data,{baseline:1,style:{barWidth:8}})]);
 let chart;const r=recorder(),built=trace('Float64Array',()=>{chart=createChartEngine(cfg,r);});
 assert.ok(!built.sizes.includes(n*3));const count=rows(n).filter(p=>p.y!==null).length;
 assert.ok(!built.sizes.includes(count*3),JSON.stringify(built.sizes));assert.equal(built.sizes.filter(n=>n===count*4).length,2);
 const old=r.scene;assert.equal(reads(()=>chart.update({...cfg,series:cfg.series.map(s=>({...s,label:s.id+' new'}))})),0);
 assert.equal(r.scene.marks[0],old.marks[0]);assert.equal(r.scene.marks[1],old.marks[1]);
 const updated={...cfg,width:900};
 assert.equal(reads(()=>chart.update(updated)),count*2);
 equivalent(chart,updated);chart.destroy();
});
test('grouped columns preserve exact row-path extents and geometry for all axis kinds and signed zeros',()=>{
 const cases=[
  {data:[{x:0,y:-0,size:-0},{x:1,y:0},{x:2,y:null}],base:-0,extra:{}},
  {data:[{x:0,y:1},{x:1,y:10},{x:2,y:null}],base:2,extra:{yAxis:{scale:'log'}}},
  {data:[{x:0,y:10},{x:1,y:20},{x:2,y:30}],base:0,extra:{xAxis:{scale:'category',categories:['A','B','C']},yAxis:{scale:'time',domain:[0,100]}}},
  {data:[{x:1000,y:-1},{x:1001,y:2},{x:1002,y:null}],base:1,extra:{xAxis:{scale:'time',domain:[900,1100]}}},
  {data:[{x:2,y:-10},{x:1,y:3},{x:0,y:null}],base:3,extra:{}},
  {data:[{x:2,y:5},{x:0,y:1},{x:1,y:null}],base:-2,extra:{}},
  {data:[],base:10,extra:{}}
 ];
 for(const {data,base,extra} of cases)for(const orientation of ['vertical','horizontal'])for(const hitTesting of [true,false]){
  const a=columns(data),cfg={width:800,height:450,barLayout:'grouped',hitTesting,orientation,series:[series('a',a,{baseline:base}),series('b',columns([]),{style:{barWidth:8}})],...extra};
  const chart=createChartEngine(cfg,recorder());equivalent(chart,cfg);chart.destroy();
 }
 // Direct extents distinguish -0/+0 exactly, including baseline.
 const registry=createRegistry(),theme=resolveTheme(),def=registry.get('bar');
 const data=columns([{x:1,y:-0},{x:2,y:0}]),s=series('a',data,{baseline:0});
 const plan=prepareBars([{series:s,definition:def,style:resolveStyle(theme,0,s.style)}],'grouped',0,()=> 'linear');
 assert.ok(Object.is(plan.yValues.get('primary')[0],-0));assert.ok(Object.is(plan.yValues.get('primary')[1],0));
});
test('duplicate validation includes missing rows and both zero signs, keeps current series error and never caches mutable rows',()=>{
 for(const data of [[{x:0,y:1},{x:-0,y:null}],[{x:1,y:1},{x:3,y:null},{x:1,y:null}],[{x:3,y:1},{x:1,y:2},{x:3,y:2}]]){
  const source=columns(data);
  assert.throws(()=>buildScene(spec([series('first',source)])),/Duplicate X in composed bar series first/);
  assert.equal(reads(()=>assert.throws(()=>buildScene(spec([series('second',source)])),/Duplicate X in composed bar series second/)),0);
  assert.doesNotThrow(()=>buildScene(spec([series('a',source)],{barLayout:'overlay'})));
  assert.doesNotThrow(()=>buildScene(spec([series('a',source)],{hiddenIds:['a']})));
 }
 const data=[{x:1,y:1},{x:2,y:null}],chart=createChartEngine(spec([series('a',data)]),recorder()),old=chart.getScene();
 data[1].x=1;assert.throws(()=>chart.update(spec([series('a',data)])),/Duplicate X/);assert.deepEqual(chart.getScene(),old);chart.destroy();
 const extension=new SeriesRegistry().register('bar',{build(){return [];}});
 assert.throws(()=>buildScene(spec([series('a',columns(rows(3)))]),extension),/built-in/);
});
test('grouped slot and projection keys invalidate only affected immutable ranges, never confuse overlay or stacks',()=>{
 const a=series('a',columns(rows(200)),{style:{barWidth:4,fill:'red'}}),b=series('b',columns(rows(200)),{style:{barWidth:8,fill:'blue'}}),c=series('c',columns(rows(200)),{style:{barWidth:4,fill:'green'}});
 const initial=spec([a,b,c]),r=recorder(),chart=createChartEngine(initial,r),old=r.scene;
 const next=spec([{...a,data:columns(rows(200,20))},b,c]);chart.update(next);assert.notEqual(r.scene.marks[0],old.marks[0]);assert.equal(r.scene.marks[1],old.marks[1]);assert.equal(r.scene.marks[2],old.marks[2]);equivalent(chart,next);
 for(const cfg of [spec([c,b,a]),spec([a,b,c],{hiddenIds:['b']}),spec([a,{...b,style:{...b.style,barWidth:12}},c]),spec([a,b,c],{theme:{barGap:1}}),spec([a,b,c],{orientation:'horizontal'}),spec([a,b,c],{barLayout:'overlay'}),spec([a,b,c],{barLayout:'grouped'}),spec([{...a,stack:'outer'},{...b,stack:'inner'},{...c,stack:'outer'}],{barLayout:'stacked',yAxis:{domain:[-30,30]}})]){
  chart.update(cfg);equivalent(chart,cfg);
 }
 const cfg=spec([a]);chart.update(cfg);const grouped=r.scene;chart.update({...cfg,barLayout:'overlay'});assert.notEqual(r.scene.marks[0],grouped.marks[0]);equivalent(chart,{...cfg,barLayout:'overlay'});chart.destroy();
});
test('grouped FIFO projects only new rectangles, rebases hits and carries compatible grid seeds',()=>{
 const n=3000,ring=new RingBuffer(n);ring.appendMany(rows(n));const b=series('b',columns(rows(n)),{style:{barWidth:8}});
 for(const orientation of ['vertical','horizontal']){
  const cfg=()=>spec([series('a',ring.snapshot()),b],{orientation}),r=recorder(),chart=createChartEngine(cfg(),r),f=fixture(cfg());
  const first=f.index(),old=f.grid('a'),prior=f.built.scene,oldMark=r.scene.marks[1];
  const offset=orientation==='vertical'?n:n+3;ring.appendMany(rows(3,offset));
  const next=cfg();let projected;
  assert.equal(trace('Uint32Array',()=>{projected=maps(()=>chart.update(next));}).sizes.length,0);
  assert.ok(projected<maps(()=>buildScene(next))/20,projected);assert.equal(r.scene.marks[1],oldMark);equivalent(chart,next);
  f.update(next);assert.equal(f.grid('a'),old);const index=f.index(),grid=f.grid('a');assert.ok(grid.base>0);assert.ok(grid.bins.some((bin,i)=>bin&&bin===old.bins[i]));
  const q=[400,200,100];assert.deepEqual(index.hitTest(...q),createHitIndex(buildScene(next)).hitTest(...q));assert.deepEqual(first.hitTest(...q),createHitIndex(prior).hitTest(...q));chart.destroy();
 }
});
test('new grouped duplicates, changed slots, invalid width and renderer failures cannot replace committed cache',()=>{
 const ring=new RingBuffer(1000);ring.appendMany(rows(1000));
 const b=series('b',columns(rows(1000)),{style:{barWidth:8}}),cfg=()=>spec([series('a',ring.snapshot()),b]);
 const r=recorder(),chart=createChartEngine(cfg(),r),saved=chart.getScene(),q=[300,200,100],hit=chart.hitTest(...q);
 ring.append({x:500,y:null});assert.throws(()=>chart.update(cfg()),/Duplicate X/);assert.deepEqual(chart.getScene(),saved);assert.deepEqual(chart.hitTest(...q),hit);
 ring.clear();ring.appendMany(rows(1000,1000));const next=cfg();r.fail=true;assert.throws(()=>chart.update(next),/device/);assert.deepEqual(chart.getScene(),saved);
 r.fail=false;chart.update(next);equivalent(chart,next);
 const huge=columns([{x:0,y:1},{x:1,y:2},{x:1e300,y:2}]),bad=spec([series('a',huge)],{xAxis:{domain:[0,1e300],viewport:[0,1]}});
 assert.throws(()=>buildScene(rowSpec(bad)),/Unrepresentable bar width/);assert.throws(()=>chart.update(bad),/Unrepresentable bar width/);assert.deepEqual(chart.getScene(),buildScene(next));chart.destroy();
});
test('seeded grouped immutable, mutable and FIFO combinations agree with fresh row scenes',()=>{
 let seed=0x9ba42;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
 const ring=new RingBuffer(120);let x=0;const r=recorder(),chart=createChartEngine(spec([series('a',ring.snapshot())]),r);
 for(let t=0;t<150;t++){
  if(rand()<.04){ring.clear();x=0;}else ring.appendMany(Array.from({length:1+Math.floor(rand()*20)},()=>({x:x++,y:rand()<.25?null:Math.floor(rand()*21)-10})));
  const others=rows(24,Math.floor(rand()*50));
  const a=series('a',ring.snapshot(),{style:{barWidth:4,fill:'red'}}),b=series('b',t%3===0?others:columns(others),{baseline:2,style:{barWidth:8,fill:'blue'}});
  const cfg=spec(t%9<4?[a,b]:[b,a],{orientation:t%20<10?'vertical':'horizontal',hitTesting:t%11!==0,hiddenIds:t%13===0?['b']:[],width:t%17===0?900:800});
  chart.update(cfg);equivalent(chart,cfg);
 }
 chart.destroy();
});

test('grouped preparation certifies singleton extents and exact global slots independently of storage and prior metadata',()=>{
 const registry=createRegistry(),definition=registry.get('bar'),theme=resolveTheme();
 const input=[
  {id:'a',kind:'bar',baseline:-4,style:{barWidth:4},data:[{x:0,y:null},{x:1,y:3}]},
  {id:'empty',kind:'bar',baseline:999,style:{barWidth:6},data:[{x:0,y:null}]},
  {id:'b',kind:'bar',yAxis:'alt',baseline:8,style:{barWidth:2},data:[{x:0,y:2},{x:1,y:null}]}
 ];
 // Widths 4,6,2 and two gaps of 2 make a centered span of 16.
 // The invisible observation in the middle keeps its slot but
 // contributes neither its baseline nor any Y extent.
 for(const storage of ['rows','columns','contiguous','segmented']){
  const definitions=input.map((s,i)=>{
   let data=s.data;
   if(storage==='columns')data=columns(data);
   else if(storage!=='rows'){const ring=new RingBuffer(data.length,{snapshotStorage:storage});ring.appendMany(data);data=ring.snapshot();}
   const series={...s,data};
   return {series,definition,style:resolveStyle(theme,i,s.style)};
  });
  const first=prepareBars(definitions,'grouped',2,()=> 'linear',undefined,new Map());
  assert.equal(first.xPadding,8);
  assert.deepEqual([...first.yValues],[['primary',[-4,3]],['alt',[2,8]]]);
  assert.deepEqual([...first.bars].map(([id,bar])=>[id,bar.slot.width,bar.slot.offset]),
   [['a',4,-8],['empty',6,-2],['b',2,6]]);
  const row=storage==='rows';
  for(const [id,count,segments,baseline] of [['a',1,[1,-4,3],-4],['empty',0,[],999],['b',1,[0,8,2],8]]){
   const bar=first.bars.get(id);
   if(row){assert.equal(bar.kind,'segments');assert.deepEqual(bar.segments,Float64Array.from(segments));}
   else{assert.equal(bar.kind,'grouped-columns');assert.equal(bar.count,count);assert.equal(bar.baseline,baseline);}
  }
  const changed=prepareBars([definitions[2],definitions[0]],'grouped',2,()=> 'linear',undefined,first.composedSources);
  assert.equal(changed.xPadding,4);
  assert.deepEqual([...changed.yValues],[['alt',[2,8]],['primary',[-4,3]]]);
  assert.deepEqual([...changed.bars].map(([id,bar])=>[id,bar.slot.width,bar.slot.offset]),[['b',2,-4],['a',4,0]]);
  assert.deepEqual([...first.bars].map(([id,bar])=>[id,bar.slot.width,bar.slot.offset]),
   [['a',4,-8],['empty',6,-2],['b',2,6]]);
 }
});
