import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RingBuffer,createRegistry,createChartEngine,buildScene,createHitIndex,LinearScale} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {columnarSummary} from '../dist/data.js';
import {MaskedScatterHitRange} from '../dist/hit-storage.js';
import {carryStreamGrids,createCachedHitIndex} from '../dist/hit.js';

const n=40000;
const row=i=>({x:(i*13%997)/10,y:i%2?null:(i*17%991)/10,size:i});
function ring(make=row){
 const r=new RingBuffer(n);r.appendMany(Array.from({length:n},(_,i)=>make(i)));return r;
}
function append(r,start,count,make=row){r.appendMany(Array.from({length:count},(_,i)=>make(start+i)));}
const spec=(r,extra={})=>({width:800,height:450,xAxis:{domain:[0,100]},yAxis:{domain:[0,100]},hitTesting:true,series:[{id:'a',kind:'scatter',data:r.snapshot(),style:{radius:3}}],...extra});
const fresh=cfg=>buildScene({...cfg,series:cfg.series.map(s=>({...s,data:Array.from(s.data)}))});
function fixture(cfg){
 const registry=createRegistry(),cache=new WeakMap();let built=buildCachedScene(cfg,registry);
 return {get built(){return built;},index(){return createCachedHitIndex(built,cache);},update(next){const candidate=buildCachedScene(next,registry,built);carryStreamGrids(built,candidate,cache);built=candidate;}};
}
function hits(b){const e=b.geometry.get('a');return b.hits.slice(e.hitStart,e.hitEnd);}
function compare(index,scene){
 const p=scene.plot,expected=createHitIndex(scene);
 for(const q of [[p.x,p.y,0],[p.x+p.width*.42,p.y+p.height*.64,6],[p.x+p.width/2,p.y+p.height/2,Number.MAX_VALUE],[p.x-1,p.y,100],...scene.hitTargets.slice(0,3).map(t=>[t.geometry.x,t.geometry.y,0])])assert.deepEqual(index.hitTest(...q),expected.hitTest(...q));
}
function maps(fn){let count=0;const original=LinearScale.prototype.map;LinearScale.prototype.map=function(value){count++;return original.call(this,value);};try{fn();return count;}finally{LinearScale.prototype.map=original;}}
test('fragmented scatter builds directly into compact row selection without a per-point array',()=>{
 const r=ring(),cfg=spec(r);assert.equal(columnarSummary(cfg.series[0].data).runs,undefined);
 const Original=globalThis.Uint32Array,sizes=[];
 globalThis.Uint32Array=new Proxy(Original,{construct(target,args){const a=Reflect.construct(target,args,target);sizes.push(a.length);return a;}});
 let b;
 try{b=buildCachedScene(cfg,createRegistry());}finally{globalThis.Uint32Array=Original;}
 const range=hits(b);assert.ok(range instanceof MaskedScatterHitRange);
 assert.equal(range.length,n/2);assert.ok(range.mask.byteLength<n/4);assert.ok(!sizes.includes(n/2));
 assert.equal(range.rowAt(0),0);assert.equal(range.rowAt(range.length-1),n-2);
 assert.deepEqual(b.scene,fresh(cfg));compare(createCachedHitIndex(b,new WeakMap()),b.scene);
});
test('fragmented scatter projects only the appended tail in both orientations and hit modes',()=>{
 for(const orientation of ['vertical','horizontal'])for(const hitTesting of [true,false]){
  const r=ring(),make=()=>spec(r,{orientation,hitTesting}),f=fixture(make()),initial=f.built;
  const first=hitTesting?f.index():undefined;
  for(let t=0;t<3;t++){
   const prior=f.built;append(r,n+t*100,100);const next=make();
   const calls=maps(()=>f.update(next));assert.ok(calls<400,'projection count '+calls);
   assert.deepEqual(f.built.scene.marks[0].coordinates.subarray(0,n-100),prior.scene.marks[0].coordinates.subarray(100));
   const expected=fresh(next);assert.deepEqual(f.built.scene,expected);
   if(hitTesting){assert.ok(hits(f.built) instanceof MaskedScatterHitRange);compare(f.index(),expected);}
  }
  if(first)compare(first,initial.scene);
 }
});
test('gap-only FIFO reuses the exact scatter mark but rebases hit rows',()=>{
 const makeRow=i=>({...row(i),y:i===0||i>=n||i%2===0?null:i%100}),r=ring(makeRow),make=()=>spec(r),f=fixture(make());
 const old=f.built,first=f.index();append(r,n,1,makeRow);const next=make();f.update(next);
 assert.equal(f.built.scene.marks[0],old.scene.marks[0]);
 assert.equal(hits(old).rowAt(0),1);assert.equal(hits(f.built).rowAt(0),0);
 assert.notEqual(hits(f.built).mask,hits(old).mask);
 assert.deepEqual(f.built.scene,fresh(next));compare(first,old.scene);compare(f.index(),f.built.scene);
});
test('scatter crosses bounded runs and fragmented masks in both directions',()=>{
 const full=i=>({...row(i),y:i%100}),r=ring(full),make=()=>spec(r),f=fixture(make());
 assert.ok(columnarSummary(make().series[0].data).runs);f.index();
 // A single physical block with 512 runs exceeds the ring's per-block
 // summary limit even though the total is below the global limit.
 append(r,n,1024);let next=make();f.update(next);
 assert.equal(columnarSummary(next.series[0].data).runs,undefined);assert.ok(hits(f.built) instanceof MaskedScatterHitRange);
 assert.deepEqual(f.built.scene,fresh(next));compare(f.index(),f.built.scene);
 // Leave 32 source rows from the fragmented tail: at most 16 runs,
 // plus the contiguous full tail. This retains real geometry across
 // the reverse transition instead of replacing the entire source.
 append(r,n+1024,n-32,full);next=make();f.update(next);
 assert.ok(columnarSummary(next.series[0].data).runs);assert.ok(!(hits(f.built) instanceof MaskedScatterHitRange));
 assert.deepEqual(f.built.scene,fresh(next));compare(f.index(),f.built.scene);
});
test('fragmented scatter projection invalidation and renderer failure keep committed hit state',()=>{
 const r=ring(),make=()=>spec(r),q=[300,200,100];let scene,fail=false;
 const chart=createChartEngine(make(),{render(value){if(fail)throw Error('device');scene=value;},destroy(){}});
 const old=scene,hit=chart.hitTest(...q);append(r,n,100);fail=true;
 assert.throws(()=>chart.update(make()),/device/);assert.equal(scene,old);assert.deepEqual(chart.hitTest(...q),hit);
 fail=false;chart.update(make());assert.deepEqual(chart.getScene(),fresh(make()));
 for(const next of [spec(r,{width:900}),spec(r,{orientation:'horizontal'}),spec(ring())]){
  chart.update(next);assert.deepEqual(chart.getScene(),fresh(next));compare(chart,scene);
 }
 chart.destroy();
});
