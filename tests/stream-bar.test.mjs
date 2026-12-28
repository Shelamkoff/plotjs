import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,LinearScale,buildScene,createChartEngine,createHitIndex,createRegistry,SeriesRegistry} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {createCachedHitIndex,carryStreamGrids,buildPackedGrid} from '../dist/hit.js';
import {barHits} from '../dist/hit-storage.js';
const row=i=>({x:(i*17%997)/10,y:i%97===96?null:i%13===0?-3:(i*37%991)/50-10,size:i});
const columns=rows=>new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN),size:Float64Array.from(rows,p=>p.size??NaN)});
const config=(data,extra={},series={})=>({width:800,height:450,xAxis:{domain:[0,100]},yAxis:{domain:[-10,15]},hitTesting:true,series:[{id:'a',kind:'bar',data,baseline:-3,style:{barWidth:4},...series}],...extra});
const recorder=()=>({scene:undefined,fail:false,render(scene){if(this.fail)throw Error('device');this.scene=scene;},destroy(){}});
function countMaps(fn){let count=0;const original=LinearScale.prototype.map;LinearScale.prototype.map=function(value){count++;return original.call(this,value);};try{fn();return count;}finally{LinearScale.prototype.map=original;}}
function traceUint(fn){const original=globalThis.Uint32Array;let count=0;globalThis.Uint32Array=new Proxy(original,{construct(target,args){count++;return Reflect.construct(target,args,target);}});try{fn();return count;}finally{globalThis.Uint32Array=original;}}
function fixture(spec){
 const registry=createRegistry(),cache=new WeakMap();let built=buildCachedScene(spec,registry);
 return {get built(){return built;},get grid(){return cache.get(built.geometry.get('a')?.key)?.stream;},index(){return createCachedHitIndex(built,cache);},update(next){const candidate=buildCachedScene(next,registry,built);carryStreamGrids(built,candidate,cache);built=candidate;}};
}
function queries(scene){
 const p=scene.plot;
 return [[p.x,p.y,0],[p.x+p.width/2,p.y+p.height/2,6],[p.x+p.width,p.y+p.height,Number.MAX_VALUE],[p.x-1,p.y,100],...(scene.hitTargets??[]).slice(-5).map(t=>[t.geometry.x,t.geometry.y,0])];
}
// Independent exact integer lattice reference for the exceptional far
// edge. A finite binary64 value is an integer multiple of 2^-1074.
// Do not use the implementation's TwoSum or dyadic quotient helper.
const latticeBits=new DataView(new ArrayBuffer(8));
function lattice(n){
 latticeBits.setFloat64(0,n);const bits=latticeBits.getBigUint64(0),exp=Number((bits>>52n)&2047n),mantissa=bits&((1n<<52n)-1n);
 const integer=exp===0?mantissa:((1n<<52n)|mantissa)<<BigInt(exp-1);
 return (bits>>63n)===0n?integer:-integer;
}
function roundedLattice(n){
 if(n<=0n)return 0;
 const shift=Math.max(0,n.toString(2).length-53),s=BigInt(shift);
 let hi=n>>s;
 if(shift>0){
  const remainder=n-(hi<<s),half=1n<<(s-1n);
  if(remainder>half||remainder===half&&(hi&1n)!==0n)hi++;
 }
 return Number(hi)*2**(shift-1074);
}
function axisGap(position,origin,extent){
 const end=origin+extent,ordinary=position-end;
 if(position<origin)return origin-position;
 if(ordinary<0)return 0;
 if(ordinary===0||!Number.isFinite(ordinary)||ordinary<=Math.abs(end)*2**-26)
  return roundedLattice(lattice(position)-lattice(origin)-lattice(extent));
 return ordinary;
}
function clipped(origin,extent,edge){
 const end=origin+extent;
 return end<edge||end===edge&&lattice(origin)+lattice(extent)<lattice(edge);
}
function oracle(scene,x,y,tolerance){
 const p=scene.plot;if(x<p.x||x>p.x+p.width||y<p.y||y>p.y+p.height)return undefined;
 let best,nearest=tolerance;
 for(const hit of scene.hitTargets){
  const g=hit.geometry;assert.equal(g.kind,'rect');
  if(clipped(g.x,g.width,p.x)||g.x>p.x+p.width||clipped(g.y,g.height,p.y)||g.y>p.y+p.height)continue;
  const d=Math.hypot(axisGap(x,g.x,g.width),axisGap(y,g.y,g.height));
  if(d<=nearest){nearest=d;best=hit;}
 }
 return best?{...best,distance:nearest}:undefined;
}
function compare(index,scene,qs=queries(scene)){const fresh=createHitIndex(scene);for(const q of qs){const expected=oracle(scene,...q);assert.deepEqual(index.hitTest(...q),expected);assert.deepEqual(fresh.hitTest(...q),expected);}}
function equivalent(chart,cfg){const expected=buildScene(cfg);assert.deepEqual(chart.getScene(),expected);if(cfg.hitTesting)compare(chart,expected);return expected;}
function inspect(grid,plot){
 const expected=buildPackedGrid(grid.targets,plot,grid.n),cells=grid.n**2;
 assert.equal(grid.bins.length,cells);
 for(let i=0;i<=cells;i++){
  const bucket=i===cells?grid.spill:grid.bins[i];
  if(bucket){assert.ok(bucket instanceof Uint32Array);assert.equal(bucket.byteOffset,0);assert.equal(bucket.byteLength,bucket.buffer.byteLength);}
  assert.deepEqual(bucket??new Uint32Array(),Uint32Array.from(expected.ids.subarray(expected.offsets[i],expected.offsets[i+1]),v=>v+grid.base));
 }
}

test('overlay FIFO projects only new rectangles and retains exact physical suffixes without point-index allocation',()=>{
 for(const orientation of ['vertical','horizontal'])for(const hitTesting of [false,true]){
  const n=3000,ring=new RingBuffer(n),rows=Array.from({length:n},(_,i)=>row(i));ring.appendMany(rows);
  const extra={orientation,hitTesting},initial=config(ring.snapshot(),extra),r=recorder();let chart;
  assert.equal(traceUint(()=>{chart=createChartEngine(initial,r);}),0);
  const old=r.scene,coordinates=old.marks[0].coordinates.slice();
  const tail=[row(n),{x:1,y:null},{x:2,y:-3,size:-0},row(n+3)];
  const expired=rows.slice(0,tail.length).filter(p=>p.y!==null).length;
  ring.appendMany(tail);
  const next=config(ring.snapshot(),extra);let incremental;
  assert.equal(traceUint(()=>{incremental=countMaps(()=>chart.update(next));}),0);
  const full=countMaps(()=>buildScene(next));assert.ok(incremental<full/20,incremental+' vs '+full);
  assert.notEqual(r.scene.marks[0].coordinates,old.marks[0].coordinates);
  const retained=coordinates.slice(expired*4);
  assert.deepEqual(r.scene.marks[0].coordinates.slice(0,retained.length),retained);
  assert.equal(r.scene.marks[0].coordinates.length,retained.length+tail.filter(p=>p.y!==null).length*4);
  assert.deepEqual(old.marks[0].coordinates,coordinates);equivalent(chart,next);assert.deepEqual(old,buildScene(initial));chart.destroy();
 }
});
test('native immutable overlay bar run hits preserve signed zero, duplicate X and zero-height geometry',()=>{
 const rows=[{x:10,y:-3,size:-0},{x:20,y:null},{x:30,y:-5},{x:10,y:-3},{x:40,y:8}];
 const data=columns(rows);
 for(const orientation of ['vertical','horizontal']){
  const cfg=config(data,{orientation}),r=recorder();let chart;
  assert.equal(traceUint(()=>{chart=createChartEngine(cfg,r);}),0);
  const scene=equivalent(chart,cfg);assert.deepEqual(scene,buildScene(config(rows,{orientation})));
  assert.deepEqual(scene.hitTargets.map(t=>t.source.pointIndex),[0,2,3,4]);assert.ok(Object.is(scene.hitTargets[0].source.point.size,-0));
  const g=scene.hitTargets[0].geometry;assert.equal(g[orientation==='horizontal'?'width':'height'],0);
  assert.equal(chart.hitTest(g.x+g.width/2,g.y+g.height/2,0).source.pointIndex,3);
  const range=barHits(data,'a',[{start:0,end:1},{start:2,end:5}],scene.marks);
  assert.deepEqual(Array.from({length:range.length},(_,i)=>range.at(i)),scene.hitTargets);
  assert.throws(()=>barHits(data,'a',[{start:0,end:1}],[]),/Invalid native bar geometry/);
  assert.throws(()=>barHits(data,'a',[],scene.marks),/Invalid native bar run count/);chart.destroy();
 }
});
test('bar gap-only updates rebase hits without copying marks, then handle empty and recovered windows',()=>{
 for(const orientation of ['vertical','horizontal']){
  const ring=new RingBuffer(5);ring.appendMany([{x:1,y:null},{x:2,y:-3,size:-0},{x:3,y:4},{x:4,y:null},{x:5,y:null}]);
  const spec=()=>config(ring.snapshot(),{orientation}),r=recorder(),chart=createChartEngine(spec(),r),old=r.scene;
  ring.append({x:6,y:null});chart.update(spec());assert.equal(r.scene.marks[0],old.marks[0]);
  assert.equal(old.hitTargets[0].source.pointIndex,1);assert.equal(r.scene.hitTargets[0].source.pointIndex,0);
  equivalent(chart,spec());
  for(const p of [{x:7,y:null},{x:8,y:null},{x:9,y:2},{x:10,y:-3}]){
   const old=r.scene,prior=chart.getScene();ring.append(p);chart.update(spec());equivalent(chart,spec());assert.deepEqual(old,prior);
  }
  chart.destroy();
 }
});
test('overlay rectangle streaming grids preserve memberships, spill, gap rebasing and lazy seeds',()=>{
 const n=4096,ring=new RingBuffer(n);ring.appendMany(Array.from({length:n},(_,i)=>row(i)));
 const spec=()=>config(ring.snapshot()),f=fixture(spec()),before=f.index(),old=f.grid,previous=f.built.scene;
 inspect(old,previous.plot);
 for(let j=0;j<3;j++){ring.append(row(n+j));f.update(spec());assert.equal(f.grid,old);}
 const next=f.index(),grid=f.grid;
 assert.ok(grid.base>0);assert.ok(grid.bins.some((bin,i)=>bin&&bin===old.bins[i]));inspect(grid,f.built.scene.plot);compare(before,previous);compare(next,f.built.scene);
 const clipped=new RingBuffer(4096);
 clipped.appendMany(Array.from({length:4096},(_,i)=>({x:i%2?25:75,y:15,size:i})));
 const cfg=()=>config(clipped.snapshot(),{xAxis:{domain:[0,100],viewport:[30,70]}},{style:{barWidth:1200}});
 const g=fixture(cfg()),first=g.index(),prior=g.built.scene;assert.ok(g.grid.spill.length>0);
 clipped.append({x:50,y:-10,size:4096});g.update(cfg());const idx=g.index();inspect(g.grid,g.built.scene.plot);compare(first,prior);compare(idx,g.built.scene);
});
test('fragmented overlay sources retain compact ordered selections and stream grids; return to bounded runs safely',()=>{
 const n=4096,ring=new RingBuffer(n);ring.appendMany(Array.from({length:n},(_,i)=>({x:i%100,y:i%2?null:i%10})));
 const spec=()=>config(ring.snapshot()),f=fixture(spec());f.index();const old=f.grid;
 ring.appendMany([{x:10,y:2},{x:20,y:null}]);f.update(spec());assert.equal(f.grid,old);
 const index=f.index();inspect(f.grid,f.built.scene.plot);compare(index,f.built.scene);
 const r=recorder();let chart;assert.ok(traceUint(()=>{chart=createChartEngine(spec(),r);})>0);
 ring.appendMany(Array.from({length:n},(_,i)=>({x:i%100,y:i%10})));
 assert.equal(traceUint(()=>chart.update(spec())),0);equivalent(chart,spec());
 ring.append({x:25,y:-3});assert.equal(traceUint(()=>chart.update(spec())),0);equivalent(chart,spec());chart.destroy();
});
test('bar projection and caches remain correct on time/log, category and named axes, and candidate failures',()=>{
 const ring=new RingBuffer(20);ring.appendMany([{x:20,y:10},{x:40,y:20},{x:70,y:null},{x:30,y:10}]);
 const axes={orientation:'horizontal',xAxis:{scale:'time',domain:[0,100],viewport:[15,80]},yAxis:{domain:[0,100]},yAxes:[{id:'secondary',scale:'log',domain:[1,1000]}]},series={yAxis:'secondary',baseline:1};
 const r=recorder(),spec=()=>config(ring.snapshot(),axes,series),chart=createChartEngine(spec(),r),saved=chart.getScene(),q=[300,200,100],hit=chart.hitTest(...q);
 ring.append({x:25,y:50});r.fail=true;assert.throws(()=>chart.update(spec()),/device/);assert.deepEqual(chart.getScene(),saved);assert.deepEqual(chart.hitTest(...q),hit);
 r.fail=false;chart.update(spec());equivalent(chart,spec());
 ring.append({x:10,y:2});const changed=config(ring.snapshot(),{...axes,width:900},{...series,baseline:2,style:{barWidth:8}});chart.update(changed);equivalent(chart,changed);
 const category=new RingBuffer(8);category.appendMany([{x:0,y:-4},{x:1,y:0},{x:2,y:8}]);
 const c=()=>config(category.snapshot(),{xAxis:{scale:'category',categories:['A','B','C']}},{baseline:0});
 chart.update(c());category.append({x:1,y:4});chart.update(c());equivalent(chart,c());chart.destroy();
 const extreme=new RingBuffer(5);extreme.appendMany([{x:0,y:1},{x:1e-300,y:2}]);
 const e=()=>config(extreme.snapshot(),{xAxis:{domain:[0,Number.MAX_VALUE],viewport:[0,1e-300]}});
 const ec=createChartEngine(e(),recorder()),old=ec.getScene();extreme.append({x:Number.MAX_VALUE,y:3});
 assert.throws(()=>buildScene(e()),/Unrepresentable viewport projection/);assert.throws(()=>ec.update(e()),/Unrepresentable viewport projection/);assert.deepEqual(ec.getScene(),old);ec.destroy();
});
test('overlay, grouped and stacked cache keys are distinct; extension mappings stay defensive',()=>{
 const ring=new RingBuffer(16);ring.appendMany(Array.from({length:16},(_,i)=>({x:i,y:i%10})));
 const data=ring.snapshot(),spec=layout=>config(data,{barLayout:layout},{baseline:0}),f=fixture(spec('overlay'));
 assert.ok(f.built.geometry.has('a'));
 for(const layout of ['grouped','stacked','overlay']){
  const before=f.built.scene.marks[0];f.update(spec(layout));assert.ok(f.built.geometry.has('a'));if(layout==='stacked')assert.equal(f.built.geometry.get('a').streamSource,data);assert.notEqual(f.built.scene.marks[0],before);assert.deepEqual(f.built.scene,buildScene(spec(layout)));compare(f.index(),f.built.scene);
 }
 const native=createRegistry().get('bar');let raw;
 const registry=new SeriesRegistry().register('bar',{measure:native.measure,build(s,c){raw=native.build(s,c);return raw;}});
 const chart=createChartEngine(spec('overlay'),recorder(),registry),old=chart.getScene();
 raw[0].coordinates.fill(0);raw[0].pointIndices.fill(0);assert.deepEqual(chart.getScene(),old);chart.destroy();
});
test('seeded overlay Bar FIFO sequences preserve full geometry and exact rectangular distance',()=>{
 let seed=0xba441;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
 for(const n of [1,2,7,32,180]){
  const ring=new RingBuffer(n),foreign=new RingBuffer(n);foreign.append(row(42));let saved=ring.snapshot();
  const r=recorder(),chart=createChartEngine(config(saved),r);
  for(let i=0;i<100;i++){
   if(rand()<.04)ring.clear();else ring.appendMany(Array.from({length:Math.floor(rand()*Math.min(n*2,15))},()=>({x:Math.floor(rand()*100),y:rand()<.25?null:Math.floor(rand()*20)-10,size:rand()})));
   const data=rand()<.05?foreign.snapshot():rand()<.08?saved:ring.snapshot();
   const cfg=config(data,{orientation:i%20<10?'vertical':'horizontal',hitTesting:i%13!==0,width:i%31===0?900:800},{baseline:i%19===0?3:-3,style:{barWidth:i%17===0?8:4}});
   chart.update(cfg);equivalent(chart,cfg);if(rand()<.1)saved=ring.snapshot();
  }
  chart.destroy();
 }
});

test('native overlay FIFO bars retain independently calculated rectangles and closed distances through wrapped snapshots',()=>{
 const n=4096,insets={left:64,right:64,top:64,bottom:64};
 const row=id=>({x:id,y:id%7===0?null:id%5===0?-0:id%13-6,size:id});
 const all=Array.from({length:n+1061},(_,i)=>row(i));
 for(const snapshotStorage of ['contiguous','segmented'])for(const orientation of ['vertical','horizontal']){
  const horizontal=orientation==='horizontal';
  const cfg=data=>({width:1152,height:1152,insets,orientation,hitTesting:true,barLayout:'overlay',
   xAxis:{domain:[0,8192],viewport:[0,8192]},yAxis:{domain:[-32,32],viewport:[-32,32]},
   series:[{id:'a',kind:'bar',data,baseline:0,style:{barWidth:1/16,fill:'red'}}]});
  // Fixed binary-fraction projection: category slope 1/8, value slope
  // +/-16, and baseline at 576. No scale or mark from PlotJS is an oracle.
  function expected(rows){
   const hits=[];
   for(const [pointIndex,point] of rows.entries()){
    if(point.y===null)continue;
    const c=64+point.x/8,v=horizontal?576+16*point.y:576-16*point.y;
    const geometry=horizontal?{kind:'rect',x:Math.min(v,576),y:c-1/32,width:Math.abs(v-576),height:1/16}:
     {kind:'rect',x:c-1/32,y:Math.min(v,576),width:1/16,height:Math.abs(v-576)};
    hits.push({source:{kind:'cartesian',seriesId:'a',pointIndex,point},geometry});
   }
   return hits;
  }
  function verify(scene,index,rows){
   const hits=expected(rows);
   assert.deepEqual(scene.plot,{x:64,y:64,width:1024,height:1024});
   // A bad FIFO offset shifts thousands of bars. Diagnose the first one
   // before Node builds a multi-gigabyte diff of the full target array.
   assert.deepEqual(scene.hitTargets[0],hits[0]);
   assert.deepEqual(scene.hitTargets,hits);
   assert.deepEqual(scene.marks,[{type:'rects',color:'red',coordinates:Float64Array.from(hits.flatMap(({geometry:g})=>[g.x,g.y,g.width,g.height]))}]);
   for(const hit of [hits[0],hits[Math.floor(hits.length/2)],hits.at(-1)]){
    const g=hit.geometry,x=g.x+g.width/2,y=g.y+g.height/2;
    assert.deepEqual(index.hitTest(x,y,0),{...hit,distance:0});
    // Move 1/64px beyond the positive category edge. Neighboring
    // category centers are 1/8px apart, so cannot tie this distance.
    const q=horizontal?[x,y+3/64]:[x+3/64,y];
    assert.equal(index.hitTest(...q,1/128),undefined);
    assert.deepEqual(index.hitTest(...q,1/64),{...hit,distance:1/64});
   }
   const missing=rows.find(p=>p.y===null),c=64+missing.x/8;
   assert.equal(index.hitTest(horizontal?576:c,horizontal?c:576,0),undefined);
   return hits;
  }
  const ring=new RingBuffer(n,{snapshotStorage});
  ring.appendMany(all.slice(0,n));
  let rows=all.slice(0,n),f=fixture(cfg(ring.snapshot())),index=f.index();
  verify(f.built.scene,index,rows);
  for(const end of [n+31,n+1061]){
   const old=f.built.scene,oldIndex=index,oldRows=rows,start=rows.at(-1).x+1;
   ring.appendMany(all.slice(start,end));rows=all.slice(end-n,end);
   f.update(cfg(ring.snapshot()));index=f.index();
   verify(f.built.scene,index,rows);
   const historical=verify(old,oldIndex,oldRows),expired=historical[0],g=expired.geometry;
   const x=g.x+g.width/2,y=g.y+g.height/2;
   assert.deepEqual(oldIndex.hitTest(x,y,0),{...expired,distance:0});
   assert.equal(index.hitTest(x,y,0),undefined);
  }
 }
});
