import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,createRegistry,createChartEngine,buildScene,createHitIndex,SeriesRegistry,LinearScale} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {BubbleHitRange} from '../dist/hit-storage.js';
import {RowMask,collectRowSelection,compactRowSelection} from '../dist/row-mask.js';
const columns=rows=>new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN),size:Float64Array.from(rows,p=>p.size??NaN)});
const cfg=(data,extra={},series={})=>({width:800,height:450,xAxis:{domain:[0,100]},yAxis:{domain:[0,100]},hitTesting:true,series:[{id:'a',kind:'bubble',data,sizeDomainMax:30,...series}],...extra});
const renderer=()=>({scene:undefined,fail:false,render(scene){if(this.fail)throw Error('device');this.scene=scene;},destroy(){}});
function trace(fn){
 const original=globalThis.Uint32Array,allocations=[];
 globalThis.Uint32Array=new Proxy(original,{construct(target,args){const result=Reflect.construct(target,args,target);allocations.push(result.length);return result;}});
 try{return {value:fn(),allocations};}finally{globalThis.Uint32Array=original;}
}
function check(selection,rows,length){
 assert.equal(selection.sourceLength,length);assert.equal(selection.count,rows.length);
 const words=Math.ceil(length/32),bitmapBytes=4*(words+Math.ceil(words/8)+1);
 assert.equal(selection.byteLength,Math.min(rows.length*4,bitmapBytes));
 for(let i=0;i<rows.length;i++)assert.equal(selection.rowAt(i),rows[i]);
 for(let i=rows.length-1;i>=0;i--)assert.equal(selection.rowAt(i),rows[i]);
 let count=0;for(let i=0;i<=length;i++){assert.equal(selection.rank(i),count);if(rows[count]===i)count++;}
}
function rangeOf(build){const range=build.hits.slice(0,build.hits.length);assert.ok(range instanceof BubbleHitRange);return range;}
test('dense native cached Bubble builds selection directly without a full per-point uint32 allocation',()=>{
 const n=100000,rows=Array.from({length:n},(_,i)=>({x:i%100,y:i%97===96?null:i%100,size:i%31})),data=columns(rows);
 const registry=createRegistry();
 for(const orientation of ['vertical','horizontal']){
  const spec=cfg(data,{orientation}),{value:build,allocations}=trace(()=>buildCachedScene(spec,registry));
  assert.ok(allocations.length>0&&allocations.every(size=>size<=Math.ceil(n/32)+1),JSON.stringify(allocations));
  const range=rangeOf(build),expected=rows.flatMap((p,i)=>p.y===null||p.size===0?[]:[i]);
  assert.ok(range.mask instanceof RowMask);check(range.mask,expected,n);
  assert.deepEqual(build.scene,buildScene(spec));assert.deepEqual(build.scene,buildScene(cfg(rows,{orientation})));
  assert.ok(build.scene.marks.every(mark=>!('pointIndices' in mark)));
  const resized=trace(()=>buildCachedScene({...spec,width:900},registry,build));
  assert.ok(resized.allocations.every(size=>size<=Math.ceil(n/32)+1));assert.deepEqual(resized.value.scene,buildScene({...spec,width:900}));
 }
});
test('sparse and underflow selections choose minimum storage and preserve original rows',()=>{
 const n=100000;
 for(const underflow of [false,true]){
  const rows=Array.from({length:n},(_,i)=>({x:i%100,y:i%97===96?null:i%100,size:i%10000===0?Number.MAX_VALUE:underflow?Number.MIN_VALUE:0})),data=columns(rows);
  const spec=cfg(data,{}, {sizeDomainMax:Number.MAX_VALUE,style:{radius:1e-100}}),result=trace(()=>buildCachedScene(spec,createRegistry()));
  const range=rangeOf(result.value),expected=rows.flatMap((p,i)=>p.y!==null&&p.size===Number.MAX_VALUE?[i]:[]);
  assert.ok(!(range.mask instanceof RowMask));check(range.mask,expected,n);
  assert.ok(result.allocations.every(size=>size<=expected.length),JSON.stringify(result.allocations));
  assert.deepEqual(result.value.scene,buildScene(spec));
 }
 for(const rows of [[],[{x:1,y:null,size:-1}],[{x:1,y:1,size:-0}],[{x:1,y:1,size:Number.MIN_VALUE}]]){
  const spec=cfg(columns(rows),{}, {sizeDomainMax:Number.MAX_VALUE,style:{radius:Number.MIN_VALUE}}),b=buildCachedScene(spec,createRegistry());
  assert.equal(b.hits.length,0);assert.deepEqual(b.scene,buildScene(spec));
 }
});
test('adaptive ordered selection preserves rank/select across sparse and dense FIFO transitions',()=>{
 let seed=0x5ca138;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
 for(let trial=0;trial<150;trial++){
  const n=1+Math.floor(rand()*4000),rows=Array.from({length:n},(_,i)=>i).filter(()=>rand()<(trial%2?.005:.7));
  const original=collectRowSelection(n,rows.length,add=>rows.forEach(add));check(original,rows,n);
  const offset=Math.floor(rand()*(n+1)),retained=n-offset,length=retained+Math.floor(rand()*1000),tail=Array.from({length:length-retained},()=>rand()<(trial%2?.8:.005));
  const next=compactRowSelection(original.advance(offset,retained,length,i=>tail[i-retained]));
  const expected=rows.filter(i=>i>=offset).map(i=>i-offset).concat(tail.flatMap((v,i)=>v?[retained+i]:[]));
  check(next,expected,length);check(original,rows,n);
 }
 for(const upper of [2,100]){
  let add;const result=collectRowSelection(1000,upper,sink=>{add=sink;sink(3);});assert.throws(()=>add(4),/closed/);check(result,[3],1000);
  assert.throws(()=>collectRowSelection(1000,upper,sink=>{sink(4);sink(4);}),/ordered/);
  assert.throws(()=>collectRowSelection(1000,upper,sink=>sink(NaN)),/ordered/);
 }
 assert.throws(()=>collectRowSelection(100,0,add=>add(0)),/capacity/);
 assert.throws(()=>collectRowSelection(100,101,()=>{}),/capacity/);
});
test('ring Bubble changes storage density without stale source indices or geometry',()=>{
 const n=4096,ring=new RingBuffer(n);
 ring.appendMany(Array.from({length:n},(_,i)=>({x:i%100,y:i%100,size:i===2000?30:0})));
 const registry=createRegistry();let b=buildCachedScene(cfg(ring.snapshot()),registry);
 const first=rangeOf(b);assert.ok(!(first.mask instanceof RowMask));
 for(let i=0;i<3;i++){
  ring.appendMany(Array.from({length:200},(_,j)=>({x:j%100,y:j%100,size:30})));
  const spec=cfg(ring.snapshot());b=buildCachedScene(spec,registry,b);assert.deepEqual(b.scene,buildScene(spec));
 }
 assert.ok(rangeOf(b).mask instanceof RowMask);
 for(let i=0;i<9;i++){
  ring.appendMany(Array.from({length:500},(_,j)=>({x:j%100,y:j%100,size:j===499?30:0})));
  const spec=cfg(ring.snapshot());b=buildCachedScene(spec,registry,b);assert.deepEqual(b.scene,buildScene(spec));
 }
 assert.ok(!(rangeOf(b).mask instanceof RowMask));assert.equal(first.rowAt(0),2000);
});
test('public registry and custom Bubble wrappers retain explicit mapping and defensive ownership',()=>{
 const rows=[{x:2,y:4,size:16},{x:4,y:null,size:-1},{x:6,y:8,size:0},{x:8,y:10,size:4}],data=columns(rows);
 for(const orientation of ['vertical','horizontal']){
  const native=createRegistry().get('bubble');let raw;
  const registry=new SeriesRegistry().register('bubble',{measure:native.measure,build(s,c){raw=native.build(s,c);return raw;}});
  const spec=cfg(data,{width:192,height:192,insets:{left:32,right:32,top:32,bottom:32},
   xAxis:{domain:[0,16],viewport:[0,16]},yAxis:{domain:[0,16],viewport:[0,16]},orientation},
   {sizeDomainMax:16,style:{radius:4,fill:'red'}});
  // sqrt(16/16)=1, sqrt(4/16)=1/2. Neither missing Y nor
  // zero size produces a disk. Projection is an exact 8 px/unit.
  const positions=orientation==='horizontal'?[[64,48],[112,96]]:[[48,128],[96,80]];
  const targets=[0,3].map((pointIndex,i)=>{
   const [x,y]=positions[i];
   return {source:{kind:'cartesian',seriesId:'a',pointIndex,point:rows[pointIndex]},geometry:{kind:'circle',x,y,radius:i===0?4:2}};
  });
  const marks=[{type:'circles',color:'red',coordinates:Float64Array.from(targets.flatMap(({geometry:g})=>[g.x,g.y,g.radius]))}];
  const verify=scene=>{assert.deepEqual(scene.plot,{x:32,y:32,width:128,height:128});assert.deepEqual(scene.marks,marks);assert.deepEqual(scene.hitTargets,targets);};
  const r=renderer(),chart=createChartEngine(spec,r,registry);
  try{
   assert.ok(raw[0].pointIndices instanceof Uint32Array);assert.deepEqual([...raw[0].pointIndices],[0,3]);
   const saved=chart.getScene(),oldIndex=createHitIndex(saved);
   verify(saved);
   // Mutating borrowed extension output must not affect the committed
   // renderer geometry, indexed inspection or a subsequently built index.
   raw[0].coordinates.fill(0);raw[0].pointIndices.fill(0);
   verify(chart.getScene());verify(r.scene);verify(saved);
   assert.equal(chart.getHitTargetCount(),2);
   for(const [i,target] of targets.entries()){
    const {x,y,radius}=target.geometry;
    assert.deepEqual(chart.getHitTargetAt(i),target);
    for(const index of [chart,oldIndex]){
     assert.deepEqual(index.hitTest(x,y,0),{...target,distance:0});
     assert.deepEqual(index.hitTest(x+radius,y,0),{...target,distance:0});
     assert.equal(index.hitTest(x+radius+1,y,0),undefined);
    }
   }
   assert.equal(chart.getHitTargetAt(2),undefined);
  }finally{chart.destroy();}
  const explicit=trace(()=>buildScene(spec));assert.ok(explicit.allocations.some(n=>n===2));
  verify(explicit.value);
  verify(buildScene({...spec,series:[{...spec.series[0],data:rows}]}));
 }
});
test('direct selection is transactional for validation, renderer and projection failure',()=>{
 const ring=new RingBuffer(3000);ring.appendMany(Array.from({length:3000},(_,i)=>({x:i%100,y:i%100,size:i%31})));
 const r=renderer(),chart=createChartEngine(cfg(ring.snapshot()),r),saved=chart.getScene(),q=[300,200,100],hit=chart.hitTest(...q);
 ring.append({x:20,y:30,size:31});assert.throws(()=>chart.update(cfg(ring.snapshot())),/exceeds/);
 const changed=cfg(ring.snapshot(),{width:900},{sizeDomainMax:40});r.fail=true;assert.throws(()=>chart.update(changed),/device/);
 assert.deepEqual(chart.getScene(),saved);assert.deepEqual(chart.hitTest(...q),hit);r.fail=false;chart.update(changed);assert.deepEqual(chart.getScene(),buildScene(changed));
 const extreme=columns([{x:0,y:1,size:1},{x:Number.MAX_VALUE,y:2,size:1}]),bad=cfg(extreme,{xAxis:{domain:[0,Number.MAX_VALUE],viewport:[0,1e-300]}},{sizeDomainMax:1});
 assert.throws(()=>chart.update(bad),/Unrepresentable viewport projection/);assert.deepEqual(chart.getScene(),buildScene(changed));chart.destroy();
});


test('immutable underflow-heavy Bubble allocates coordinates and selection for drawable rows only',()=>{
 const n=100000,rows=Array.from({length:n},(_,i)=>({x:i%100,y:i%99===0?null:i%100,size:i%10000===1?Number.MAX_VALUE:Number.MIN_VALUE})),data=columns(rows);
 const spec=cfg(data,{}, {sizeDomainMax:Number.MAX_VALUE,style:{radius:1e-100}}),expected=rows.flatMap((p,i)=>p.y!==null&&p.size===Number.MAX_VALUE?[i]:[]);
 for(const cached of [false,true])for(const hitTesting of [false,true]){
  const original=globalThis.Float64Array,allocations=[];
  globalThis.Float64Array=new Proxy(original,{construct(target,args){const result=Reflect.construct(target,args,target);allocations.push(result.length);return result;}});
  let scene;
  try{const next={...spec,hitTesting};scene=cached?buildCachedScene(next,createRegistry()).scene:buildScene(next);}finally{globalThis.Float64Array=original;}
  assert.equal(scene.marks[0].coordinates.length,expected.length*3);
  assert.ok(allocations.includes(expected.length*3));
  assert.ok(allocations.every(size=>size<=expected.length*3),JSON.stringify(allocations));
  assert.deepEqual(scene,buildScene({...spec,hitTesting,series:[{...spec.series[0],data:rows}]}));
 }
});
test('all positive sizes with zero computed radii require no coordinate or selection buffers',()=>{
 const n=20000,data=new ColumnarData({x:new Float64Array(n).fill(1),y:new Float64Array(n).fill(1),size:new Float64Array(n).fill(Number.MIN_VALUE)});
 const spec=cfg(data,{}, {sizeDomainMax:Number.MAX_VALUE,style:{radius:Number.MIN_VALUE}});
 const f64=globalThis.Float64Array,u32=globalThis.Uint32Array;
 const allocations=[];
 for(const name of ['Float64Array','Uint32Array'])globalThis[name]=new Proxy(globalThis[name],{construct(target,args){const result=Reflect.construct(target,args,target);allocations.push([name,result.length]);return result;}});
 let build;
 try{build=buildCachedScene(spec,createRegistry());}finally{globalThis.Float64Array=f64;globalThis.Uint32Array=u32;}
 assert.equal(build.scene.marks.length,0);assert.equal(build.hits.length,0);
 assert.deepEqual(allocations,[]);
 assert.deepEqual(build.scene,buildScene(spec));
});
test('mixed subnormal visibility counts match independent radius oracle through changed style, domain and ring overlap',async()=>{
 const {columnarVisibleBubbleCount,columnarBubbleSizes,columnarBubbleVisibility}=await import('../dist/bubble-size.js');
 const sizes=[0,-0,Number.MIN_VALUE,1e-310,1e-200,1e-100,1,1e100,1e200,Number.MAX_VALUE];
 const ring=new RingBuffer(3300);
 const row=i=>({x:i%100,y:i%17===0?null:i%100,size:i<1024?Number.MIN_VALUE:i<2048?Number.MAX_VALUE:sizes[i%sizes.length]});
 ring.appendMany(Array.from({length:3300},(_,i)=>row(i)));
 let data=ring.snapshot();
 columnarBubbleSizes(data);
 for(let t=0;t<6;t++){
  for(const domain of [Number.MAX_VALUE])for(const radius of [Number.MIN_VALUE,1e-200,1e-100,1,4]){
   const root=Math.sqrt(domain);
   let count=0;
   for(let i=0;i<data.length;i++)if(data.yAt(i)!==null&&radius*(Math.sqrt(data.sizeAt(i))/root)>0)count++;
   assert.equal(columnarVisibleBubbleCount(data,root,radius),count);
   assert.equal(columnarVisibleBubbleCount(data,root,radius),count);
   const plan=columnarBubbleVisibility(data,root,radius);assert.equal(plan.count,count);
   for(let i=0;i<data.length;i++)if(data.yAt(i)!==null&&data.sizeAt(i)>0){
    assert.equal(data.sizeAt(i)>plan.skipThrough,radius*(Math.sqrt(data.sizeAt(i))/root)>0);
   }
  }
  const prior=data;ring.appendMany(Array.from({length:37},(_,i)=>row(3300+t*37+i)));
  data=ring.snapshot();columnarBubbleSizes(data,prior);
  const c=columnarVisibleBubbleCount(data,Math.sqrt(Number.MAX_VALUE),1e-100);
  const scene=buildScene(cfg(data,{}, {sizeDomainMax:Number.MAX_VALUE,style:{radius:1e-100}}));
  assert.equal((scene.marks[0]?.coordinates.length??0)/3,c);
 }
});


test('mixed immutable Bubble classifies repetitive underflow sizes without per-row square roots',()=>{
 const n=100000,data=new ColumnarData({x:new Float64Array(n).fill(1),y:new Float64Array(n).fill(1),size:Float64Array.from({length:n},(_,i)=>i%10000===0?Number.MAX_VALUE:Number.MIN_VALUE)});
 const spec=cfg(data,{}, {sizeDomainMax:Number.MAX_VALUE,style:{radius:1e-100}}),sqrt=Math.sqrt;
 let calls=0,built;
 Math.sqrt=function(v){calls++;return sqrt(v);};
 try{built=buildCachedScene(spec,createRegistry());}finally{Math.sqrt=sqrt;}
 assert.equal(built.scene.marks[0].coordinates.length,30);
 assert.ok(calls<100,'unnecessary square roots: '+calls);
 assert.deepEqual(built.scene,buildScene(spec));
});
