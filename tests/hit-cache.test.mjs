import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildScene,createChartEngine,createRegistry,ColumnarData,createHitIndex} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {createCachedHitIndex,advanceHitGridCache} from '../dist/hit.js';

const data=(n=256,offset=0)=>new ColumnarData({x:Float64Array.from({length:n},(_,i)=>i/(n-1)*10),y:Float64Array.from({length:n},(_,i)=>5+Math.sin(i/15)+offset)});
const line=(id,source,extra={})=>({id,kind:'line',data:source,style:{stroke:'blue',fill:'blue'},...extra});
const config=(series,extra={})=>({width:640,height:360,xAxis:{domain:[0,10]},yAxis:{domain:[0,10]},hitTesting:true,series,...extra});
const row=(id,y)=>line(id,[{x:5,y}],{kind:'scatter'});
const noRender=()=>({render(){},destroy(){}});
function same(index,scene,queries){const full=createHitIndex(scene);for(const q of queries)assert.deepEqual(index.hitTest(...q),full.hitTest(...q));}

test('index reuse follows committed geometry keys and ignores uncached row changes',()=>{
 const registry=createRegistry(),cache=new WeakMap(),a=line('a',data()),first=buildCachedScene(config([a,row('b',4)]),registry);
 const key=first.geometry.get('a').key,index=createCachedHitIndex(first,cache),saved=cache.get(key);
 assert.ok(saved);assert.ok(index.hitTest(first.scene.xScale.map(5),first.scene.yScale.map(4),0));
 const second=buildCachedScene(config([a,row('b',8)]),registry,first);
 assert.equal(second.geometry.get('a').key,key);const updated=createCachedHitIndex(second,cache);assert.equal(cache.get(key),saved);
 const x=second.scene.xScale.map(5),oldY=second.scene.yScale.map(4),newY=second.scene.yScale.map(8);
 assert.equal(updated.hitTest(x,oldY,0),undefined);assert.equal(updated.hitTest(x,newY,0).source.seriesId,'b');
 const third=buildCachedScene(config([{...a,data:data(256,1)},row('b',8)]),registry,second);const changed=third.geometry.get('a').key;
 assert.notEqual(changed,key);createCachedHitIndex(third,cache);assert.notEqual(cache.get(changed),saved);
});
test('cache reuse is invalidated when the clipping rectangle changes even with the same geometry key',()=>{
 const registry=createRegistry(),cache=new WeakMap(),built=buildCachedScene(config([line('a',data())]),registry);
 const key=built.geometry.get('a').key;createCachedHitIndex(built,cache);const before=cache.get(key);
 const p=built.scene.plot,scene={...built.scene,plot:{...p,x:p.x+10,width:p.width-10}},next={...built,scene};
 const index=createCachedHitIndex(next,cache);assert.notEqual(cache.get(key),before);
 same(index,scene,[[p.x,p.y,500],[p.x+50,p.y+100,500],[p.x+50,p.y+100,0]]);
});
test('a later drawn target wins equal-distance ties across cached and uncached ranges',()=>{
 const registry=createRegistry(),cache=new WeakMap(),values=new ColumnarData({x:new Float64Array(256).fill(5),y:new Float64Array(256).fill(5)}),a=line('a',values),b=line('b',values),c=row('c',5);
 const initial=buildCachedScene(config([a,c,b]),registry),x=initial.scene.xScale.map(5),y=initial.scene.yScale.map(5);
 const first=createCachedHitIndex(initial,cache),keyA=initial.geometry.get('a').key,keyB=initial.geometry.get('b').key,oldA=cache.get(keyA),oldB=cache.get(keyB);
 assert.equal(first.hitTest(x,y,0).source.seriesId,'b');assert.equal(first.hitTest(x,y,0).source.pointIndex,255);
 for(const series of [[b,a,c],[b,c,a],[a,b,c],[c,a,b]]){
  const next=buildCachedScene(config(series),registry,initial),index=createCachedHitIndex(next,cache);
  assert.equal(cache.get(keyA),oldA);assert.equal(cache.get(keyB),oldB);
  same(index,next.scene,[[x,y,0],[x+10,y,100],[x,y+20,50]]);assert.equal(index.hitTest(x,y,0).source.seriesId,series.at(-1).id);
 }
});
test('small series and excessive partition counts use the ordinary index; empty queries retain validation',()=>{
 const registry=createRegistry(),cache=new WeakMap();
 for(const series of [[line('small',data(4))],Array.from({length:17},(_,i)=>line('s'+i,data(128))),[]]){
  const built=buildCachedScene(config(series),registry),index=createCachedHitIndex(built,cache);
  for(const entry of built.geometry.values())assert.equal(cache.has(entry.key),false);
  same(index,built.scene,[[100,100,100],[0,0,500]]);assert.throws(()=>index.hitTest(NaN,1),/Invalid hit query/);assert.throws(()=>index.hitTest(1,1,-1),/Invalid hit query/);
 }
 const noHits=buildCachedScene(config([],{hitTesting:false}),registry);assert.throws(()=>createCachedHitIndex(noHits,cache),/disabled/);
});
test('chart queries remain committed after failed renders and discard changed or hidden data',()=>{
 const renderer={fail:false,render(){if(this.fail)throw Error('render failed');},destroy(){}},a=line('a',data()),initial=config([a,row('b',4)]),chart=createChartEngine(initial,renderer),scene=chart.getScene();
 const x=scene.xScale.map(5),y=scene.yScale.map(4);assert.equal(chart.hitTest(x,y,0).source.seriesId,'b');
 renderer.fail=true;assert.throws(()=>chart.update(config([a,row('b',8)])),/render failed/);assert.equal(chart.hitTest(x,y,0).source.seriesId,'b');renderer.fail=false;
 chart.update(config([a,row('b',8)],{hiddenIds:['b']}));assert.equal(chart.hitTest(x,y,0),undefined);
 chart.update(config([a,row('b',4)]));assert.equal(chart.hitTest(x,y,0).source.seriesId,'b');chart.destroy();assert.throws(()=>chart.hitTest(x,y),/destroyed/);
});
test('seeded mixed updates agree with a single fresh grid across geometry types and draw order',()=>{
 let seed=0x9eb7;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
 const values=new ColumnarData({x:Float64Array.from({length:240},(_,i)=>i/24),y:Float64Array.from({length:240},()=>1+rand()*7),size:Float64Array.from({length:240},()=>1+rand()*5)});
 const base=[line('a',values),line('b',values,{kind:'bubble',style:{radius:5,fill:'red'}}),line('c',values,{kind:'bar',style:{barWidth:3,fill:'green'}}),row('d',3)];
 const registry=createRegistry(),cache=new WeakMap();let prev,chart;
 try{
  for(let trial=0;trial<100;trial++){
   const series=base.slice();series[3]=row('d',1+rand()*8);if(rand()<.5)series.reverse();
   const next=config(series,{orientation:rand()<.5?'vertical':'horizontal',hiddenIds:rand()<.25?[series[0].id]:[],xAxis:{domain:[0,10],...(rand()<.5?{viewport:[2,8]}:{})},barLayout:rand()<.5?'overlay':'grouped'});
   const build=buildCachedScene(next,registry,prev),index=createCachedHitIndex(build,cache),fresh=buildScene(next,registry),p=fresh.plot;
   if(!chart)chart=createChartEngine(next,noRender(),registry);else chart.update(next);
   const queries=Array.from({length:20},()=>[p.x+rand()*p.width,p.y+rand()*p.height,rand()*30]);
   same(index,fresh,queries);const full=createHitIndex(fresh);for(const q of queries)assert.deepEqual(chart.hitTest(...q),full.hitTest(...q));
   prev=build;
  }
 }finally{chart?.destroy();}
});
test('index identity persists across multiple unqueried commits, but hiding or disabling hits discards it',()=>{
 const registry=createRegistry(),cache=new WeakMap(),a=line('a',data()),initial=buildCachedScene(config([a,row('b',2)]),registry);
 const key=initial.geometry.get('a').key;createCachedHitIndex(initial,cache);const saved=cache.get(key);
 let previous=initial;
 for(let i=3;i<7;i++)previous=buildCachedScene(config([a,row('b',i)]),registry,previous);
 assert.equal(previous.geometry.get('a').key,key);createCachedHitIndex(previous,cache);assert.equal(cache.get(key),saved);
 for(const extra of [{hiddenIds:['a']},{hitTesting:false}]){
  const excluded=buildCachedScene(config([a,row('b',3)],extra),registry,previous);
  const restored=buildCachedScene(config([a,row('b',3)]),registry,excluded);
  const newKey=restored.geometry.get('a').key;assert.notEqual(newKey,key);createCachedHitIndex(restored,cache);assert.notEqual(cache.get(newKey),saved);
 }
});
test('noncacheable spans before, between and after reusable groups retain full-grid tie order',()=>{
 const registry=createRegistry(),cache=new WeakMap(),v=new ColumnarData({x:new Float64Array(128).fill(5),y:new Float64Array(128).fill(5)}),series=[row('first',5),line('a',v),row('middle',5),line('b',v),row('last',5)];
 const built=buildCachedScene(config(series),registry),index=createCachedHitIndex(built,cache),x=built.scene.xScale.map(5),y=built.scene.yScale.map(5);
 same(index,built.scene,[[x,y,0],[x+10,y,10],[x,y+20,50],[0,0,500]]);
 assert.equal(index.hitTest(x,y,0).source.seriesId,'last');
 assert.throws(()=>index.hitTest(x,y,Infinity),/Invalid hit query/);
});

test('committed partitions preserve independently known positive-distance ties across reordered and hidden ranges',()=>{
 const registry=createRegistry(),values=new ColumnarData({x:new Float64Array(128).fill(4),y:new Float64Array(128).fill(4)});
 const a=line('a',values),b=line('b',values),c=line('c',[{x:5.375,y:4}],{kind:'scatter',style:{stroke:'blue',fill:'blue',radius:3}});
 const cfg=(series,hiddenIds=[])=>config(series,{width:192,height:192,insets:{left:32,right:32,top:32,bottom:32},
  xAxis:{domain:[0,16],viewport:[0,16]},yAxis:{domain:[0,16],viewport:[0,16]},hiddenIds});
 // Category centers are exactly 64 and 75 pixels. At x=68
 // the contour point and radius-three disk both have distance four.
 const q=[68,128],expected=id=>id==='c'?
  {source:{kind:'cartesian',seriesId:'c',pointIndex:0,point:{x:5.375,y:4}},geometry:{kind:'circle',x:75,y:128,radius:3},distance:4}:
  {source:{kind:'cartesian',seriesId:id,pointIndex:127,point:{x:4,y:4}},geometry:{kind:'point',x:64,y:128},distance:4};
 let built=buildCachedScene(cfg([a,c,b]),registry),cache=new WeakMap(),index=createCachedHitIndex(built,cache);
 const oldIndex=index,oldCache=cache,oldKeys=[built.geometry.get('a').key,built.geometry.get('b').key],oldEntries=oldKeys.map(key=>cache.get(key));
 assert.ok(oldEntries.every(entry=>entry?.index));
 assert.deepEqual(index.hitTest(...q,4),expected('b'));
 for(const [series,hidden,id] of [[[b,a,c],[],'c'],[[b,c,a],[],'a'],[[a,b,c],['c'],'b'],
  [[a,b,c],['a','b'],'c'],[[a,b,c],[],'c']]){
  const next=buildCachedScene(cfg(series,hidden),registry,built);
  cache=advanceHitGridCache(built,next,cache);built=next;index=createCachedHitIndex(built,cache);
  assert.deepEqual(built.scene.plot,{x:32,y:32,width:128,height:128});
  for(const t of [0,3.9999999999999996,4,6,Number.MAX_VALUE]){
   const wanted=t<4?undefined:expected(id);
   assert.deepEqual(index.hitTest(...q,t),wanted);
   assert.deepEqual(createHitIndex(built.scene).hitTest(...q,t),wanted);
  }
  assert.deepEqual(oldIndex.hitTest(...q,4),expected('b'));
 }
 for(let i=0;i<oldKeys.length;i++){
  assert.equal(cache.has(oldKeys[i]),false,'discarded keys must not survive the current commit');
  assert.equal(oldCache.get(oldKeys[i]),oldEntries[i]);
 }
});
