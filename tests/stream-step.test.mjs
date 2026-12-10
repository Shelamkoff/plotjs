import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,LinearScale,buildScene,createChartEngine,createHitIndex,createRegistry,SeriesRegistry} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {carryStreamGrids,createCachedHitIndex} from '../dist/hit.js';

const row=i=>({x:(i*17%997)/10,y:i%101===100?null:(i*37%991)/10,size:i});
const config=(data,mode='middle',extra={},series={})=>({width:800,height:450,xAxis:{domain:[0,100]},yAxis:{domain:[0,100]},hitTesting:true,series:[{id:'a',kind:'step-line',data,step:mode,...series}],...extra});
const recorder=()=>({scene:undefined,fail:false,render(scene){if(this.fail)throw Error('device');this.scene=scene;},destroy(){}});
function countMaps(fn){let count=0;const original=LinearScale.prototype.map;LinearScale.prototype.map=function(value){count++;return original.call(this,value);};try{fn();return count;}finally{LinearScale.prototype.map=original;}}
function queries(scene){
 const p=scene.plot;
 return [[p.x,p.y,0],[p.x+p.width/2,p.y+p.height/2,6],[p.x+p.width,p.y+p.height,Number.MAX_VALUE],[p.x-1,p.y,100],...(scene.hitTargets??[]).slice(-5).map(t=>[t.geometry.x,t.geometry.y,0])];
}
function compare(index,scene,qs=queries(scene)){const fresh=createHitIndex(scene);for(const q of qs)assert.deepEqual(index.hitTest(...q),fresh.hitTest(...q));}
function equivalent(chart,cfg){const expected=buildScene(cfg);assert.deepEqual(chart.getScene(),expected);if(cfg.hitTesting)compare(chart,expected);return expected;}
function fixture(spec){
 const registry=createRegistry(),cache=new WeakMap();let built=buildCachedScene(spec,registry);
 return {get built(){return built;},get grid(){return cache.get(built.geometry.get('a')?.key)?.stream;},index(){return createCachedHitIndex(built,cache);},update(next){const candidate=buildCachedScene(next,registry,built);carryStreamGrids(built,candidate,cache);built=candidate;}};
}

test('step FIFO projects only new vertices, reuses complete runs and starts retained slices at real vertices',()=>{
 for(const mode of ['before','after','middle'])for(const orientation of ['vertical','horizontal'])for(const hitTesting of [false,true]){
  const n=3000,ring=new RingBuffer(n);
  ring.appendMany(Array.from({length:n},(_,i)=>row(i)));
  const extra={orientation,hitTesting},initial=config(ring.snapshot(),mode,extra),r=recorder(),chart=createChartEngine(initial,r),old=r.scene;
  const buffers=old.marks.map(m=>m.coordinates.slice());
  ring.appendMany([row(n),{x:20,y:null},row(n+2),row(n+3)]);
  const next=config(ring.snapshot(),mode,extra);
  const incremental=countMaps(()=>chart.update(next)),full=countMaps(()=>buildScene(next));
  assert.ok(incremental<full/20,mode+' '+incremental+' vs '+full);
  assert.equal(r.scene.marks[1],old.marks[1]);assert.notEqual(r.scene.marks[0],old.marks[0]);
  // Four real observations expired, not four synthetic vertices.
  const stride=mode==='middle'?6:4;
  assert.deepEqual(r.scene.marks[0].coordinates,buffers[0].slice(4*stride));
  for(let i=0;i<buffers.length;i++)assert.deepEqual(old.marks[i].coordinates,buffers[i]);
  equivalent(chart,next);assert.deepEqual(old,buildScene(initial));chart.destroy();
 }
});
test('all step modes preserve exact singleton transitions, gap-only mark reuse and empty frames',()=>{
 for(const mode of ['before','after','middle',undefined])for(const orientation of ['vertical','horizontal']){
  const ring=new RingBuffer(5);
  ring.appendMany([{x:1,y:null},{x:2,y:-0,size:-0},{x:3,y:4},{x:4,y:null},{x:5,y:null}]);
  const extra={orientation},spec=()=>config(ring.snapshot(),mode,extra,{step:mode}),r=recorder(),chart=createChartEngine(spec(),r),old=r.scene;
  ring.append({x:6,y:null});chart.update(spec());assert.equal(r.scene.marks[0],old.marks[0]);
  assert.equal(old.hitTargets[0].source.pointIndex,1);assert.equal(r.scene.hitTargets[0].source.pointIndex,0);
  assert.ok(Object.is(r.scene.hitTargets[0].source.point.size,-0));
  for(const p of [{x:7,y:null},{x:8,y:8},{x:9,y:8},{x:10,y:null},{x:11,y:null},{x:12,y:null},{x:13,y:null},{x:14,y:null},{x:15,y:1},{x:16,y:2}]){
   const old=r.scene,previous=chart.getScene();ring.append(p);chart.update(spec());equivalent(chart,spec());assert.deepEqual(old,previous);
  }
  chart.destroy();
 }
});
test('step streaming grid carries lazy seeds and repairs both singleton boundaries without exposing corners',()=>{
 const n=1024,ring=new RingBuffer(n),rows=Array.from({length:n},(_,i)=>i===2||i===n-2?{x:i%100,y:null}:row(i));
 ring.appendMany(rows);const initial=config(ring.snapshot(),'middle'),f=fixture(initial),first=f.index(),old=f.grid,previous=f.built.scene;
 assert.equal(old.kind,'line');ring.append({x:25,y:50,size:999});f.update(config(ring.snapshot(),'middle'));assert.equal(f.grid,old);
 const index=f.index(),next=f.grid;
 assert.equal(next.base,1);assert.equal(f.built.scene.hitTargets[0].geometry.kind,'circle');assert.equal(f.built.scene.hitTargets.at(-2).geometry.kind,'point');
 assert.ok(next.bins.some((bin,i)=>bin&&bin===old.bins[i]));compare(first,previous);compare(index,f.built.scene);
 for(let j=0;j<3;j++){ring.append(row(n+1+j));f.update(config(ring.snapshot(),'middle'));assert.equal(f.grid,next);}
 compare(f.index(),f.built.scene);assert.ok(f.grid.base>next.base);
 f.update(config(ring.snapshot(),'before'));assert.equal(f.grid,undefined);compare(f.index(),f.built.scene);
});
test('step projections preserve horizontal time/log axes, nonlinear midpoint and atomic failure',()=>{
 const ring=new RingBuffer(16);ring.appendMany([{x:20,y:10},{x:40,y:20},{x:30,y:100},{x:70,y:null},{x:40,y:10}]);
 const extra={orientation:'horizontal',xAxis:{scale:'time',domain:[0,100],viewport:[15,80]},yAxis:{domain:[0,100]},yAxes:[{id:'secondary',scale:'log',domain:[1,1000]}]},series={yAxis:'secondary'};
 const r=recorder(),spec=()=>config(ring.snapshot(),'middle',extra,series),chart=createChartEngine(spec(),r);
 const before=chart.getScene(),q=[300,200,100],hit=chart.hitTest(...q);
 ring.append({x:25,y:50});r.fail=true;assert.throws(()=>chart.update(spec()),/device/);assert.deepEqual(chart.getScene(),before);assert.deepEqual(chart.hitTest(...q),hit);
 r.fail=false;ring.append({x:5,y:80});chart.update(spec());equivalent(chart,spec());
 const unsubscribe=chart.on('update',()=>{throw Error('observer');});ring.append({x:80,y:8});
 assert.throws(()=>chart.update(spec()),/committed/);equivalent(chart,spec());unsubscribe();
 ring.append({x:15,y:9});chart.update(spec());equivalent(chart,spec());chart.destroy();
});
test('step incremental midpoint handles finite extreme endpoints while genuine projection overflow remains atomic',()=>{
 // Finite projected endpoints at opposite extremes can still overflow x-x0.
 for(const orientation of ['vertical','horizontal']){
  const extra={orientation,width:400,height:400,yAxis:{domain:[0,100]}};
  const safe=new RingBuffer(4);safe.append({x:0,y:1});
  const opts={orientation,xAxis:{domain:[0,Number.MAX_VALUE],viewport:[0,1e-300]},yAxis:{domain:[0,100]}};
  const chart=createChartEngine(config(safe.snapshot(),'middle',opts),recorder()),before=chart.getScene();
  safe.append({x:Number.MAX_VALUE,y:2});const next=config(safe.snapshot(),'middle',opts);
  assert.throws(()=>buildScene(next),/Unrepresentable viewport projection/);assert.throws(()=>chart.update(next),/Unrepresentable viewport projection/);assert.deepEqual(chart.getScene(),before);chart.destroy();
  // The projected endpoints are finite but their difference exceeds MAX_VALUE.
  const extreme=new RingBuffer(4),m=7e304;
  extreme.append({x:-m,y:1});
  const domain={...extra,xAxis:{domain:[-m,m],viewport:[-.1,.1]}};
  const c=createChartEngine(config(extreme.snapshot(),'middle',domain),recorder()),saved=c.getScene();
  extreme.append({x:m,y:2});const nextExtreme=config(extreme.snapshot(),'middle',domain);
  c.update(nextExtreme);const actual=c.getScene(),expected=buildScene(nextExtreme);
  assert.deepEqual(actual,expected);
  const coords=actual.marks[0].coordinates,axis=orientation==='horizontal'?1:0;
  assert.ok(coords.every(Number.isFinite));assert.equal(coords[2+axis],coords[axis]/2+coords[6+axis]/2);
  assert.equal(coords[4+axis],coords[2+axis]);
  assert.equal(saved.marks[0].type,'dots');c.destroy();
 }
});
test('fragmented step reuse and culled, reverse and foreign fallback; custom names are not trusted',()=>{
 const n=2048,ring=new RingBuffer(n);ring.appendMany(Array.from({length:n},(_,i)=>({x:i%100,y:i%2?null:i%100})));
 const initial=ring.snapshot(),r=recorder(),chart=createChartEngine(config(initial),r);
 ring.appendMany([{x:1,y:2},{x:2,y:null}]);let next=config(ring.snapshot());
 assert.ok(countMaps(()=>chart.update(next))<countMaps(()=>buildScene(next))/10);equivalent(chart,next);
 const f=fixture(next);f.index();const old=f.grid;ring.appendMany([{x:3,y:4},{x:4,y:null}]);f.update(config(ring.snapshot()));assert.equal(f.grid,old);compare(f.index(),f.built.scene);
 const foreign=new RingBuffer(4);foreign.appendMany([row(1),row(2)]);
 for(const data of [initial,foreign.snapshot(),new ColumnarData({x:Float64Array.of(1,2),y:Float64Array.of(3,4)}),ring.snapshot()]){
  next=config(data);chart.update(next);equivalent(chart,next);
 }
 const culled=()=>config(ring.snapshot(),'after',{xAxis:{domain:[0,100],viewport:[30,70]}},{viewportCulling:true});
 chart.update(culled());ring.append(row(n));next=culled();
 assert.equal(countMaps(()=>chart.update(next)),countMaps(()=>buildScene(next)));equivalent(chart,next);
 const cached=buildCachedScene(next,createRegistry());assert.equal(cached.geometry.get('a').streamSource,undefined);
 assert.throws(()=>chart.update(config(ring.snapshot(),'invalid')),/Unknown step mode/);chart.destroy();
 const registry=new SeriesRegistry().register('step-line',{build(){return [];}});
 const built=buildCachedScene(config(ring.snapshot()),registry);assert.equal(built.geometry.has('a'),false);
});
test('seeded step FIFO geometry and hits match fresh scenes across mode changes, wraps, gaps and reordering',()=>{
 let seed=0x5e7a12;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
 for(const n of [1,2,7,32,180]){
  const ring=new RingBuffer(n),foreign=new RingBuffer(n);foreign.append(row(42));let saved=ring.snapshot();
  const r=recorder(),chart=createChartEngine(config(saved),r);
  for(let i=0;i<100;i++){
   if(random()<.04)ring.clear();else ring.appendMany(Array.from({length:Math.floor(random()*Math.min(n*2,15))},()=>({x:Math.floor(random()*100),y:random()<.25?null:Math.floor(random()*100),size:random()})));
   const data=random()<.05?foreign.snapshot():random()<.08?saved:ring.snapshot();
   const mode=['before','after','middle'][Math.floor(i/20)%3],cfg=config(data,mode,{orientation:i%20<10?'vertical':'horizontal',hitTesting:i%13!==0,width:i%31===0?900:800});
   chart.update(cfg);equivalent(chart,cfg);if(random()<.1)saved=ring.snapshot();
  }
  chart.destroy();
 }
});

test('Step Line FIFO preserves exact independently expanded paths and excludes synthetic corners in every mode',()=>{
 const n=2051,insets={left:64,right:64,top:64,bottom:64},radius=1/32;
 const all=Array.from({length:n+1061},(_,id)=>({x:id,y:[2,4,5].includes(id%11)?null:1+id%7,size:id}));
 for(const snapshotStorage of ['contiguous','segmented'])for(const orientation of ['vertical','horizontal'])for(const mode of ['before','after','middle']){
  const horizontal=orientation==='horizontal';
  const cfg=(data,step)=>({width:1152,height:1152,insets,orientation,hitTesting:true,
   xAxis:{domain:[0,8192],viewport:[0,8192]},yAxis:{domain:[-32,32],viewport:[-32,32]},
   series:[{id:'a',kind:'step-line',data,step,style:{radius,fill:'red',stroke:'blue',lineWidth:1}}]});
  const physical=(c,v)=>horizontal?[v,c]:[c,v],value=y=>horizontal?576+16*y:576-16*y;
  function expected(rows,step){
   const marks=[],hits=[],corners=[];let run=[];
   function flush(){
    if(!run.length)return;
    const vertices=run.map(({point})=>[64+point.x/8,value(point.y)]);
    const path=[physical(...vertices[0])];
    for(let i=1;i<vertices.length;i++){
     const [c0,v0]=vertices[i-1],[c1,v1]=vertices[i];
     const edges=step==='before'?[[c0,v1]]:step==='after'?[[c1,v0]]:[[(c0+c1)/2,v0],[(c0+c1)/2,v1]];
     for(const edge of edges){const p=physical(...edge);path.push(p);corners.push(p);}
     path.push(physical(c1,v1));
    }
    marks.push(run.length===1?{type:'dots',color:'red',radius,coordinates:Float64Array.from(path.flat())}:
     {type:'polyline',color:'blue',lineWidth:1,coordinates:Float64Array.from(path.flat())});
    for(const [i,{point,pointIndex}] of run.entries()){
     const [x,y]=physical(...vertices[i]);
     hits.push({source:{kind:'cartesian',seriesId:'a',pointIndex,point},geometry:run.length===1?{kind:'circle',x,y,radius}:{kind:'point',x,y}});
    }
    run=[];
   }
   for(const [pointIndex,point] of rows.entries()){
    if(point.y===null)flush();else run.push({point,pointIndex});
   }
   flush();return {marks,hits,corners};
  }
  function verify(scene,index,rows,step){
   const wanted=expected(rows,step);
   assert.deepEqual(scene.plot,{x:64,y:64,width:1024,height:1024});
   assert.deepEqual(scene.marks,wanted.marks);
   assert.deepEqual(scene.hitTargets,wanted.hits);
   for(const hit of [wanted.hits[0],wanted.hits[Math.floor(wanted.hits.length/2)],wanted.hits.at(-1)]){
    const {x,y}=hit.geometry;assert.deepEqual(index.hitTest(x,y,0),{...hit,distance:0});
   }
   // The synthetic vertices have distinct positions from every real
   // vertex. Source X is unique, consecutive Y values differ and a
   // singleton disk cannot reach a neighboring category.
   for(const p of [wanted.corners[0],wanted.corners[Math.floor(wanted.corners.length/2)],wanted.corners.at(-1)]){
    assert.equal(index.hitTest(...p,0),undefined,'synthetic corner is not pickable');
   }
   return wanted;
  }
  const ring=new RingBuffer(n,{snapshotStorage});ring.appendMany(all.slice(0,n));
  let rows=all.slice(0,n),f=fixture(cfg(ring.snapshot(),mode)),index=f.index();
  verify(f.built.scene,index,rows,mode);
  for(const end of [n+31,n+1061]){
   const old=f.built.scene,oldIndex=index,oldRows=rows,start=rows.at(-1).x+1;
   ring.appendMany(all.slice(start,end));rows=all.slice(end-n,end);
   f.update(cfg(ring.snapshot(),mode));index=f.index();
   verify(f.built.scene,index,rows,mode);
   const historical=verify(old,oldIndex,oldRows,mode),expired=historical.hits[0],{x,y}=expired.geometry;
   assert.deepEqual(oldIndex.hitTest(x,y,0),{...expired,distance:0});
   assert.equal(index.hitTest(x,y,0),undefined);
  }
  const old=f.built.scene,oldIndex=index,changed=mode==='before'?'after':'before';
  f.update(cfg(ring.snapshot(),changed));assert.equal(f.grid,undefined);
  verify(f.built.scene,f.index(),rows,changed);verify(old,oldIndex,rows,mode);
 }
});
