import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,LinearScale,buildScene,createChartEngine,createRegistry,createHitIndex,SeriesRegistry} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {createCachedHitIndex,carryStreamGrids} from '../dist/hit.js';
import {prepareBars} from '../dist/bar-layout.js';
import {StackTotals} from '../dist/stack-totals.js';
import {resolveStyle,resolveTheme} from '../dist/theme.js';

const rows=(n,offset=0)=>Array.from({length:n},(_,i)=>({x:i+offset,y:i%97===96?null:i%21-10,size:i}));
const columns=rows=>new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN),size:Float64Array.from(rows,p=>p.size??NaN)});
const series=(id,data,extra={})=>({id,kind:'bar',data,style:{barWidth:4,fill:'red'},...extra});
const spec=(series,extra={})=>({width:800,height:450,xAxis:{domain:[0,10000]},yAxis:{domain:[-100,100]},barLayout:'stacked',hitTesting:true,series,...extra});
const recorder=()=>({scene:undefined,fail:false,render(scene){if(this.fail)throw Error('device');this.scene=scene;},destroy(){}});
const rowSpec=cfg=>({...cfg,series:cfg.series.map(s=>({...s,data:Array.from(s.data)}))});
function calls(fn){let n=0;const original=StackTotals.prototype.append;StackTotals.prototype.append=function(...args){n++;return original.apply(this,args);};try{fn();return n;}finally{StackTotals.prototype.append=original;}}
function maps(fn){let n=0;const original=LinearScale.prototype.map;LinearScale.prototype.map=function(value){n++;return original.call(this,value);};try{fn();return n;}finally{LinearScale.prototype.map=original;}}
function trace(name,fn){const original=globalThis[name],sizes=[];globalThis[name]=new Proxy(original,{construct(target,args){const a=Reflect.construct(target,args,target);sizes.push(a.length);return a;}});try{return {value:fn(),sizes};}finally{globalThis[name]=original;}}
function plan(input,previous){const registry=createRegistry(),theme=resolveTheme();return prepareBars(input.map((s,i)=>({series:s,definition:registry.get('bar'),style:resolveStyle(theme,i,s.style)})),'stacked',theme.barGap,()=> 'linear',previous);}
function equivalent(chart,cfg){const expected=buildScene(rowSpec(cfg));assert.deepEqual(chart.getScene(),expected);assert.deepEqual(buildScene(cfg),expected);if(cfg.hitTesting){const p=expected.plot,index=createHitIndex(expected);for(const q of [[p.x,p.y,0],[p.x+p.width*.42,p.y+p.height*.64,6],[p.x+p.width/2,p.y+p.height/2,Number.MAX_VALUE]])assert.deepEqual(chart.hitTest(...q),index.hitTest(...q));}}
function fixture(cfg){const registry=createRegistry(),cache=new WeakMap();let built=buildCachedScene(cfg,registry);return {get built(){return built;},grid(id){return cache.get(built.geometry.get(id)?.key);},index(){return createCachedHitIndex(built,cache);},update(next){const candidate=buildCachedScene(next,registry,built);carryStreamGrids(built,candidate,cache);built=candidate;}};}

test('unchanged immutable stack composition, mark buffers and hit grids are reused across label updates',()=>{
 const n=3000,data=columns(rows(n)),input=[series('a',data),series('b',data),series('c',data,{stack:'other'})],cfg=spec(input);
 const f=fixture(cfg),prior=f.built,first=f.index(),grids=input.map(s=>f.grid(s.id));
 const next=spec(input.map(s=>({...s,label:s.id+' changed'})));
 const update=trace('Float64Array',()=>assert.equal(calls(()=>f.update(next)),0));
 assert.ok(!update.sizes.some(n=>n>=data.length));
 for(let i=0;i<input.length;i++){
  const id=input[i].id;assert.equal(f.built.scene.marks[i],prior.scene.marks[i]);assert.equal(f.built.geometry.get(id).key,prior.geometry.get(id).key);
 }
 f.index();for(let i=0;i<input.length;i++)assert.equal(f.grid(input[i].id),grids[i]);
 assert.equal(f.built.stacks.get('a').members[0],prior.stacks.get('a').members[0]);
 assert.equal(f.built.stacks.get('c').members[0],prior.stacks.get('c').members[0]);
 assert.deepEqual(f.built.scene,buildScene(rowSpec(next)));
 assert.deepEqual(first.hitTest(300,200,100),createHitIndex(prior.scene).hitTest(300,200,100));
});
test('stack logical endpoints survive resize, style and hit-mode changes without stale geometry',()=>{
 const data=columns(rows(500)),input=[series('a',data),series('b',data)],initial=spec(input),r=recorder(),chart=createChartEngine(initial,r);
 for(const next of [spec(input,{width:900}),spec(input,{orientation:'horizontal'}),spec(input,{hitTesting:false}),spec(input.map(s=>({...s,style:{barWidth:8,fill:'blue'}}))),spec(input,{xAxis:{domain:[0,10000],viewport:[0,500]}})]){
  const old=r.scene;assert.equal(calls(()=>chart.update(next)),0);assert.notEqual(r.scene.marks[0],old.marks[0]);equivalent(chart,next);
 }
 chart.destroy();
});
test('interleaved independent stacks reuse only unchanged ordered members and respect slot placement',()=>{
 const data=columns(rows(512)),changed=columns(rows(512,1));
 const a=series('a',data,{stack:'left'}),b=series('b',data,{stack:'right'}),c=series('c',data,{stack:'left'}),d=series('d',data,{stack:'right'});
 const f=fixture(spec([a,b,c,d])),prior=f.built;f.index();const oldGrid=f.grid('b');
 const next=spec([{...a,data:changed},b,c,d]);
 const visible=Array.from(data).filter(p=>p.y!==null).length;
 assert.equal(calls(()=>f.update(next)),visible*2);assert.notEqual(f.built.scene.marks[0],prior.scene.marks[0]);assert.notEqual(f.built.scene.marks[2],prior.scene.marks[2]);
 assert.equal(f.built.scene.marks[1],prior.scene.marks[1]);assert.equal(f.built.scene.marks[3],prior.scene.marks[3]);
 f.index();assert.equal(f.grid('b'),oldGrid);
 const old=f.built;assert.equal(calls(()=>f.update(spec([b,{...a,data:changed},d,c]))),0);
 assert.notEqual(f.built.scene.marks[0],old.scene.marks[1]); // slots moved
 const current=f.built;assert.equal(calls(()=>f.update(spec([d,{...a,data:changed},b,c]))),visible*2);
 assert.equal(f.built.scene.marks[1],current.scene.marks[1]);
 assert.deepEqual(f.built.scene,buildScene(rowSpec(spec([d,{...a,data:changed},b,c]))));
});
test('mixed mutable stacks never reuse cached endpoints while independent immutable groups do',()=>{
 const data=columns(rows(300)),mutable=rows(300),a=series('a',data),b=series('b',mutable),c=series('c',data,{stack:'other'});
 const cfg=spec([a,b,c]),f=fixture(cfg),prior=f.built;
 assert.equal(f.built.stacks.size,1);assert.equal(f.built.geometry.has('a'),false);assert.equal(f.built.geometry.has('b'),false);assert.ok(f.built.geometry.has('c'));
 mutable[0].y=5;const count=Array.from(data).filter(p=>p.y!==null).length;
 assert.equal(calls(()=>f.update(cfg)),2*count);
 assert.notEqual(f.built.scene.marks[0],prior.scene.marks[0]);assert.equal(f.built.scene.marks[2],prior.scene.marks[2]);
 assert.deepEqual(f.built.scene,buildScene(rowSpec(cfg)));
 const immutable=spec([a,{...b,data:columns(mutable)},c]);f.update(immutable);
 assert.equal(f.built.stacks.size,2);assert.equal(calls(()=>f.update(immutable)),0);
 f.update(cfg);assert.equal(f.built.stacks.size,1);assert.equal(f.built.geometry.has('a'),false);
});
test('stack cache budget is conservative and later smaller groups may still fit',()=>{
 // Large all-missing sources avoid a large geometry allocation, yet the
 // source-row upper bound still prevents retaining over-budget compositions.
 const n=4*1024*1024+1,x=Float64Array.from({length:n},(_,i)=>i),y=new Float64Array(n);y.fill(NaN);
 const large=new ColumnarData({x,y}),small=columns([{x:1,y:2}]);
 const p=plan([series('large',large,{stack:'large'}),series('small',small,{stack:'small'})],new Map());
 assert.ok(!p.bars.get('large').cacheable);assert.ok(p.bars.get('small').cacheable);
 assert.deepEqual([...p.stacks.keys()],['small']);assert.equal(p.bars.get('large').endpoints.length,0);
 const next=plan([series('large',large,{stack:'large'}),series('small',small,{stack:'small'})],p.stacks);
 assert.equal(next.bars.get('small').endpoints,p.bars.get('small').endpoints);
 assert.notEqual(next.bars.get('large').endpoints,p.bars.get('large').endpoints);
});
test('live stack validation and error precedence remain authoritative on cache hits and misses',()=>{
 const data=columns([{x:1,y:2}]),a=series('a',data),b=series('b',data),p=plan([a,b],new Map());
 assert.throws(()=>plan([a,{...b,style:{barWidth:8}}],p.stacks),/same width/);
 assert.throws(()=>plan([a,{...b,baseline:1}],p.stacks),/zero baseline/);
 const huge=columns([{x:1,y:Number.MAX_VALUE}]),bad=columns([{x:0,y:null},{x:-0,y:1}]);
 assert.throws(()=>plan([series('first',huge),series('second',huge),series('later',bad,{stack:'bad'})],p.stacks),/overflow/);
 assert.throws(()=>plan([series('earlier',bad,{stack:'bad'}),series('first',huge),series('second',huge)],p.stacks),/Duplicate X in composed bar series earlier/);
 const r=recorder(),cfg=spec([a,b]),chart=createChartEngine(cfg,r),old=r.scene;
 assert.throws(()=>chart.update(spec([a,b],{yAxis:{domain:[0,3]}})),/outside fixed domain/);assert.equal(r.scene,old);
 assert.throws(()=>chart.update(spec([a,b],{yAxis:{scale:'log'}})),/linear value scale/);assert.equal(r.scene,old);
 r.fail=true;assert.throws(()=>chart.update(spec([{...a,data:columns([{x:1,y:3}])},b])),/device/);assert.equal(r.scene,old);
 r.fail=false;assert.equal(calls(()=>chart.update(cfg)),0);assert.equal(r.scene.marks[0],old.marks[0]);equivalent(chart,cfg);chart.destroy();
});
test('stack member order, visibility, axis/name changes and FIFO source changes invalidate affected compositions',()=>{
 const data=columns(rows(300)),ring=new RingBuffer(300);ring.appendMany(rows(300));
 const a=series('a',ring.snapshot()),b=series('b',data),c=series('c',data,{stack:'other'}),cfg=spec([a,b,c]);
 const r=recorder(),chart=createChartEngine(cfg,r),count=Array.from(data).filter(p=>p.y!==null).length;
 for(const next of [spec([b,a,c]),spec([b,a,c],{hiddenIds:['b']}),spec([a,b,c]),spec([a,b,{...c,yAxis:'secondary'}],{yAxes:[{id:'secondary',domain:[-100,100]}]}),spec([a,b,{...c,stack:undefined}])]){
  assert.ok(calls(()=>chart.update(next))>0);equivalent(chart,next);
 }
 chart.update(cfg);ring.append({x:300,y:2});const next=spec([{...a,data:ring.snapshot()},b,c]);
 assert.ok(calls(()=>chart.update(next))>=count*2-1);equivalent(chart,next);
 const built=buildCachedScene(next,createRegistry());assert.equal(built.geometry.get('a').streamSource,next.series[0].data);assert.equal(built.geometry.get('b').streamSource,undefined);
 chart.destroy();
});
test('seeded stack cache transitions match uncached mutable-row geometry and hits',()=>{
 let seed=0xa844;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
 const sources=Array.from({length:6},(_,i)=>columns(rows(30,i)));
 let input=sources.slice(0,4).map((d,i)=>series(String(i),d,{stack:i%2?'right':undefined}));
 const r=recorder(),chart=createChartEngine(spec(input),r);
 for(let t=0;t<150;t++){
  const i=Math.floor(rand()*input.length),s=input[i];
  switch(t%5){case 0:input=input.map((v,j)=>j===i?{...s,data:sources[Math.floor(rand()*sources.length)]}:v);break;
   case 1:input=[...input].reverse();break;
   case 2:input=input.map((v,j)=>j===i?{...s,stack:rand()<.5?'right':undefined}:v);break;
   case 3:input=input.map((v,j)=>j===i?{...s,label:String(t)}:v);break;
   default:break;}
  const cfg=spec(input,{orientation:t%20<10?'vertical':'horizontal',width:t%17===0?900:800,hitTesting:t%11!==0,hiddenIds:t%13===0?[input[0].id]:[]});
  chart.update(cfg);equivalent(chart,cfg);
 }
 chart.destroy();
});

test('cached stack prefix changes preserve literal independent signed endpoints without recomputing unaffected stacks',()=>{
 const points=ys=>columns(ys.map((y,x)=>({x,y})));
 const a=series('a',points([2,-3,0,null])),
  b=series('b',points([4,-5,-2,7])),
  c=series('c',points([-6,2,-0,-4])),
  d=series('d',points([1,-1]),{stack:'other'});
 const input=[a,b,c,d],first=plan(input,new Map());
 function verify(p,expected,extent){
  for(const [id,values] of Object.entries(expected))assert.deepEqual(p.bars.get(id).endpoints,Float64Array.from(values),id);
  assert.deepEqual(p.yValues,new Map([['primary',extent]]));
 }
 const initial={a:[0,2,0,-3,0,0],b:[2,6,-3,-8,0,-2,0,7],c:[0,-6,0,2,0,0,0,-4],d:[0,1,0,-1]};
 verify(first,initial,[-8,7]);
 const changed={...b,data:points([-4,5,0,7])},next=plan([a,changed,c,d],first.stacks);
 const updated={...initial,b:[0,-4,0,5,0,0,0,7],c:[-4,-10,5,7,0,0,0,-4]};
 verify(next,updated,[-10,7]);
 assert.equal(next.bars.get('a').endpoints,first.bars.get('a').endpoints);
 assert.equal(next.bars.get('d').endpoints,first.bars.get('d').endpoints);
 assert.notEqual(next.bars.get('c').endpoints,first.bars.get('c').endpoints);
 const reordered=plan([a,c,changed,d],next.stacks);
 verify(reordered,{...initial,b:[-6,-10,2,7,0,0,0,7]},[-10,7]);
 assert.equal(reordered.bars.get('a').endpoints,first.bars.get('a').endpoints);
 assert.equal(reordered.bars.get('d').endpoints,first.bars.get('d').endpoints);
 verify(next,updated,[-10,7]);verify(first,initial,[-8,7]);
});
