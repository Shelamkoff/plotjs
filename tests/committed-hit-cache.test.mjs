import test from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,createRegistry,createChartEngine,buildScene,createHitIndex,ChartEventError} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {createCachedHitIndex,advanceHitGridCache} from '../dist/hit.js';

const config=(series,extra={})=>({width:800,height:450,xAxis:{domain:[0,100]},yAxis:{domain:[0,100]},hitTesting:true,series,...extra});
const rows=(n,offset=0)=>Array.from({length:n},(_,i)=>({x:(i+offset)%100,y:(i*17+offset)%100,size:i+offset}));
const cols=(offset=0)=>new ColumnarData({x:Float64Array.from(rows(256,offset),p=>p.x),y:Float64Array.from(rows(256,offset),p=>p.y)});
const series=(id,data,kind='line')=>({id,data,kind,style:{stroke:'red',fill:'red',radius:3,barWidth:3}});
function query(index,scene){
 const p=scene.plot;
 const q=[p.x+p.width*.42,p.y+p.height*.64,100];
 assert.deepEqual(index.hitTest(...q),createHitIndex(scene).hitTest(...q));
}
test('committed cache contains only unchanged entries and compatible FIFO seeds, even while old keys survive',()=>{
 const registry=createRegistry(),ring=new RingBuffer(1025,{snapshotStorage:'segmented'}),staticData=cols();
 ring.appendMany(rows(1025));
 const make=(extra={})=>config([series('a',ring.snapshot(),'scatter'),series('b',staticData),series('c',cols(7))],extra);
 const first=buildCachedScene(make(),registry),cache=new WeakMap(),firstIndex=createCachedHitIndex(first,cache);
 const a=first.geometry.get('a').key,b=first.geometry.get('b').key,c=first.geometry.get('c').key;
 const oldA=cache.get(a),oldB=cache.get(b);
 assert.ok(oldA.stream&&oldB.index&&cache.has(c));
 ring.append({x:7,y:8,size:1025});
 const next=buildCachedScene(make(),registry,first),nextCache=advanceHitGridCache(first,next,cache);
 const a2=next.geometry.get('a').key,b2=next.geometry.get('b').key,c2=next.geometry.get('c').key;
 assert.notEqual(nextCache,cache);assert.equal(b,b2);assert.notEqual(a,a2);assert.notEqual(c,c2);
 assert.equal(nextCache.get(a2),oldA);assert.equal(nextCache.get(b2),oldB);
 assert.equal(nextCache.has(a),false);assert.equal(nextCache.has(c),false);assert.equal(nextCache.has(c2),false);
 assert.equal(cache.get(a),oldA);assert.equal(cache.get(b),oldB);
 assert.equal(cache.has(a2),false);
 const nextIndex=createCachedHitIndex(next,nextCache);
 query(nextIndex,next.scene);query(firstIndex,first.scene);
 const hidden=buildCachedScene(make({hiddenIds:['a','c']}),registry,next),hiddenCache=advanceHitGridCache(next,hidden,nextCache);
 assert.equal(hiddenCache.has(a2),false);assert.equal(hiddenCache.has(c2),false);assert.equal(hiddenCache.get(b2),oldB);
 const disabled=buildCachedScene(make({hitTesting:false}),registry,next),disabledCache=advanceHitGridCache(next,disabled,nextCache);
 for(const entry of next.geometry.values())assert.equal(disabledCache.has(entry.key),false);
 const changedPlot={...next,scene:{...next.scene,plot:{...next.scene.plot,width:next.scene.plot.width-1}}};
 const changedCache=advanceHitGridCache(next,changedPlot,nextCache);
 for(const entry of next.geometry.values())assert.equal(changedCache.has(entry.key),false);
 query(nextIndex,next.scene);
});
test('engine publishes cache changes after render, never on a rejected candidate, and before observers',()=>{
 const ring=new RingBuffer(1025,{snapshotStorage:'segmented'});ring.appendMany(rows(1025));
 const make=()=>config([series('a',ring.snapshot(),'scatter')]);
 const events=[],native=WeakMap.prototype.set;
 let chart,rendering=false,fail=false,observe=false,rendererHit;
 WeakMap.prototype.set=function(key,value){
  if(Array.isArray(key)&&value?.plot&&(value.stream||value.seed||value.index))events.push({cache:this,key,value,rendering,observe});
  return native.call(this,key,value);
 };
 try{
  chart=createChartEngine(make(),{render(){
   rendering=true;
   try{if(chart)rendererHit=chart.hitTest(300,200,100);if(fail)throw Error('device');}
   finally{rendering=false;}
  },destroy(){}});
  const old=chart.hitTest(300,200,100),first=events.at(-1),oldCount=events.length;
  assert.ok(first?.value.stream);
  ring.append({x:10,y:15,size:1025});
  const candidate=make();
  fail=true;assert.throws(()=>chart.update(candidate),/device/);
  assert.equal(events.length,oldCount,'failed render must not write a candidate cache');
  assert.deepEqual(chart.hitTest(300,200,100),old);assert.deepEqual(rendererHit,old);
  fail=false;
  let committedHit;
  chart.on('update',()=>{observe=true;try{committedHit=chart.hitTest(300,200,100);throw Error('observer');}finally{observe=false;}});
  assert.throws(()=>chart.update(candidate),ChartEventError);
  const added=events.slice(oldCount);
  assert.equal(added.length,2,'one carried entry and one new indexed entry');
  assert.equal(added[0].rendering,false);assert.equal(added[0].observe,false);
  assert.equal(added[1].observe,true);assert.equal(added[0].cache,added[1].cache);
  assert.notEqual(added[0].cache,first.cache);
  assert.equal(added[0].cache.has(first.key),false);assert.equal(first.cache.has(added[0].key),false);
  assert.deepEqual(rendererHit,old);assert.deepEqual(committedHit,chart.hitTest(300,200,100));
  assert.deepEqual(committedHit,createHitIndex(buildScene(candidate)).hitTest(300,200,100));
  assert.deepEqual(first.value.index.hitTest(300,200,100),old);
 }finally{WeakMap.prototype.set=native;chart?.destroy();}
});
test('renderer can warm an unqueried previous frame without losing the reusable grid',()=>{
 const ring=new RingBuffer(1025);ring.appendMany(rows(1025));
 const make=()=>config([series('a',ring.snapshot(),'scatter')]);
 let chart,oldResult;
 const events=[],native=WeakMap.prototype.set;
 WeakMap.prototype.set=function(key,value){
  if(Array.isArray(key)&&value?.stream)events.push({cache:this,key,value});
  return native.call(this,key,value);
 };
 try{
  chart=createChartEngine(make(),{render(){if(chart)oldResult=chart.hitTest(300,200,100);},destroy(){}});
  assert.equal(events.length,0);
  const previous=make();ring.append({x:7,y:9,size:1025});const next=make();
  chart.update(next);
  assert.equal(events.length,2);
  assert.equal(events[0].value,events[1].value);
  assert.notEqual(events[0].cache,events[1].cache);
  assert.deepEqual(oldResult,createHitIndex(buildScene(previous)).hitTest(300,200,100));
  assert.deepEqual(chart.hitTest(300,200,100),createHitIndex(buildScene(next)).hitTest(300,200,100));
  assert.ok(events.at(-1).value.stream.base>0);
 }finally{WeakMap.prototype.set=native;chart?.destroy();}
});
