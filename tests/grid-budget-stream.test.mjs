import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RingBuffer,ColumnarData,createRegistry,buildScene,createHitIndex} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {indexStream,carryStreamGrids,createCachedHitIndex} from '../dist/hit.js';
import {arrayHits} from '../dist/hit-storage.js';
const config=(data,kind='scatter',radius=3)=>({width:320,height:240,xAxis:{domain:[0,100]},yAxis:{domain:[0,100]},hitTesting:true,series:[{id:'a',kind,data,...(kind==='bubble'?{sizeDomainMax:30}:{}),style:{radius,barWidth:3}}]});
const countMemberships=g=>g.spill.length+g.bins.reduce((sum,b)=>sum+(b?.length??0),0);
function compare(index,scene){
 const oracle=createHitIndex(scene),p=scene.plot;
 for(let i=0;i<40;i++){
  const q=[p.x+(i*17%100)/100*p.width,p.y+(i*31%100)/100*p.height,[0,1,6,100,Number.MAX_VALUE][i%5]];
  assert.deepEqual(index.hitTest(...q),oracle.hitTest(...q));
 }
}
test('coarsened native FIFO grids respect exact membership budgets and continue reuse without mutating earlier grids',()=>{
 for(const kind of ['scatter','bubble','line','bar']){
  const n=5000,ring=new RingBuffer(n),registry=createRegistry();
  const row=i=>({x:(i*17%1000)/10,y:kind==='line'&&i%3===0?null:(i*31%1000)/10,size:i%30+1});
  ring.appendMany(Array.from({length:n},(_,i)=>row(i)));
  const make=()=>config(ring.snapshot(),kind,kind==='line'?10:8);
  let cfg=make(),built=buildCachedScene(cfg,registry),source=cfg.series[0].data,limit=n*2;
  let previous=indexStream(kind==='line'?'line':'scatter',source,built.hits,built.scene.plot,undefined,limit);
  assert.ok(previous.stream);assert.ok(previous.stream.n<=18);
  for(let t=0;t<6;t++){
   const old=previous.stream,oldCount=countMemberships(old),savedBins=old.bins.slice(),savedSpill=old.spill;
   assert.equal(old.memberships,oldCount);assert.ok(oldCount<=limit);
   ring.appendMany(Array.from({length:37},(_,i)=>row(n+t*37+i)));
   cfg=make();source=cfg.series[0].data;built=buildCachedScene(cfg,registry,built);
   previous=indexStream(kind==='line'?'line':'scatter',source,built.hits,built.scene.plot,old,limit);
   assert.ok(previous.stream);assert.equal(previous.stream.memberships,countMemberships(previous.stream));
   assert.ok(previous.stream.memberships<=limit);assert.equal(old.memberships,oldCount);
   assert.deepEqual(old.bins,savedBins);assert.equal(old.spill,savedSpill);
   compare(previous.index,buildScene(cfg));
  }
  assert.ok(previous.stream.base>0,'coarsened grid should still reuse FIFO memberships');
 }
});
test('stream budget expansion falls back to a coarser cold grid before materializing an oversized tail',()=>{
 const n=1024,ring=new RingBuffer(1400),registry=createRegistry();
 // First points have tiny radii. Appended points occupy many cells.
 const row=(i,size)=>({x:(i*17%1000)/10,y:(i*31%1000)/10,size});
 ring.appendMany(Array.from({length:n},(_,i)=>row(i,1e-8)));
 // Keep padding fixed by explicit viewports, and the bubble domain fixed.
 const make=()=>({...config(ring.snapshot(),'bubble',20),xAxis:{domain:[0,100],viewport:[0,100]},yAxis:{domain:[0,100],viewport:[0,100]}});
 let cfg=make(),first=buildCachedScene(cfg,registry),limit=1400;
 const old=indexStream('scatter',cfg.series[0].data,first.hits,first.scene.plot,undefined,limit);
 assert.equal(old.stream.n,8);assert.ok(old.stream.memberships<=limit);
 ring.appendMany(Array.from({length:150},(_,i)=>row(n+i,30)));
 cfg=make();const next=buildCachedScene(cfg,registry,first);
 const changed=indexStream('scatter',cfg.series[0].data,next.hits,next.scene.plot,old.stream,limit);
 assert.ok(changed.stream.n<old.stream.n);assert.equal(changed.stream.base,0);
 assert.equal(changed.stream.memberships,countMemberships(changed.stream));
 assert.ok(changed.stream.memberships<=limit);
 compare(changed.index,buildScene(cfg));compare(old.index,first.scene);
 // Insufficient even for one membership per input: exact reverse scan,
 // without publishing a streaming seed or touching the previous grid.
 const fallback=indexStream('scatter',cfg.series[0].data,next.hits,next.scene.plot,changed.stream,100);
 assert.equal(fallback.stream,undefined);compare(fallback.index,buildScene(cfg));
});

test('broad streaming queries bound temporary deduplication even for more than 65536 distinct disks',()=>{
 const n=70000,ring=new RingBuffer(n),registry=createRegistry();
 // Every disk is far from the query; there is no zero-distance early exit.
 const row=i=>({x:50+(i%997)/20,y:50+Math.floor(i/997)/2,size:1});
 ring.appendMany(Array.from({length:n},(_,i)=>row(i)));
 // Keep replication below the direct-scan admission threshold, while
 // still crossing cell boundaries so the bounded seen-set path is tested.
 const cfg=config(ring.snapshot(),'scatter',.1),built=buildCachedScene(cfg,registry);
 const indexed=indexStream('scatter',cfg.series[0].data,built.hits,built.scene.plot);
 assert.ok(indexed.stream.hasMultiCell);
 assert.ok(indexed.stream.memberships<3*n);
 const p=built.scene.plot,q=[p.x,p.y+p.height,Number.MAX_VALUE],expected=createHitIndex(buildScene(cfg)).hitTest(...q);
 const add=Set.prototype.add;let max=0;
 Set.prototype.add=function(value){const result=add.call(this,value);max=Math.max(max,this.size);return result;};
 let actual;
 try{actual=indexed.index.hitTest(...q);}finally{Set.prototype.add=add;}
 assert.deepEqual(actual,expected);assert.equal(max,65536);
});

test('stream budget admits exact membership cost, coarsens one below it, and preserves FIFO winners',()=>{
 const count=256,plot={x:0,y:0,width:128,height:128};
 const rows=Array.from({length:count},(_,size)=>({x:size===255?32:16,y:size===255?32:16,size}));
 const ring=new RingBuffer(count);ring.appendMany(rows);
 const records=input=>input.map((point,pointIndex)=>({
  source:{kind:'cartesian',seriesId:'a',pointIndex,point},
  geometry:{kind:'circle',x:point.x,y:point.y,radius:1}
 }));
 function check(indexed,base,n,input){
  const grid=indexed.stream;
  assert.ok(grid);assert.equal(grid.base,base);assert.equal(grid.n,n);
  const all=Uint32Array.from({length:count},(_,i)=>base+i);
  assert.deepEqual(grid.bins[0],all);
  for(let i=1;i<n*n;i++){
   const wanted=n===4&&[1,4,5].includes(i)?Uint32Array.of(255):undefined;
   assert.deepEqual(grid.bins[i],wanted,'cell '+i);
  }
  assert.equal(grid.memberships,n===4?259:256);
  assert.equal(grid.hasMultiCell,n===4);
  assert.deepEqual(grid.spill,new Uint32Array());
  assert.equal(grid.targets.length,count);
  assert.deepEqual(grid.targets.at(0),records(input)[0]);
  assert.deepEqual(grid.targets.at(count-1),records(input).at(-1));
 }
 function query(index,input){
  const ordinal=input.length-1-(input.at(-1).x===32?1:0),point=input[ordinal];
  const wanted={source:{kind:'cartesian',seriesId:'a',pointIndex:ordinal,point},
   geometry:{kind:'circle',x:16,y:16,radius:1},distance:2};
  for(const tolerance of [0,1,1.9999999999999998,2,6,Number.MAX_VALUE])
   assert.deepEqual(index.hitTest(19,16,tolerance),tolerance<2?undefined:wanted);
  assert.equal(index.hitTest(-1,16,Number.MAX_VALUE),undefined);
 }
 const source=ring.snapshot(),targets=arrayHits(records(rows));
 const exact=indexStream('scatter',source,targets,plot,undefined,259);
 const coarser=indexStream('scatter',source,targets,plot,undefined,258);
 const fallback=indexStream('scatter',source,targets,plot,undefined,255);
 check(exact,0,4,rows);check(coarser,0,2,rows);
 assert.equal(fallback.stream,undefined);
 for(const indexed of [exact,coarser,fallback])query(indexed.index,rows);
 const appended={x:16,y:16,size:256};ring.append(appended);
 const nextRows=rows.slice(1).concat(appended),nextSource=ring.snapshot(),nextTargets=arrayHits(records(nextRows));
 const advanced=indexStream('scatter',nextSource,nextTargets,plot,exact.stream,259);
 const advancedCoarse=indexStream('scatter',nextSource,nextTargets,plot,coarser.stream,258);
 check(advanced,1,4,nextRows);check(advancedCoarse,1,2,nextRows);
 assert.deepEqual(advanced.stream.bins[1],Uint32Array.of(255));
 assert.equal(advanced.stream.bins[1],exact.stream.bins[1]);
 for(const indexed of [advanced,advancedCoarse])query(indexed.index,nextRows);
 check(exact,0,4,rows);query(exact.index,rows);query(fallback.index,rows);
});
