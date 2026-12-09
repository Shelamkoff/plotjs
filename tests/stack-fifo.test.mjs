import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,createRegistry,createChartEngine,buildScene,createHitIndex} from '../dist/index.js';
import {prepareBars} from '../dist/bar-layout.js';
import {StackTotals} from '../dist/stack-totals.js';
import {alignedStackOverlap} from '../dist/stack-alignment.js';
import {buildCachedScene} from '../dist/scene.js';
import {resolveTheme,resolveStyle} from '../dist/theme.js';
const columns=rows=>new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN),size:Float64Array.from(rows,p=>p.size??NaN)});
const series=(id,data,extra={})=>({id,kind:'bar',data,style:{barWidth:4},...extra});
const spec=(series,extra={})=>({width:800,height:450,xAxis:{domain:[-10,10000]},yAxis:{domain:[-100,100]},barLayout:'stacked',hitTesting:true,series,...extra});
const rows=(n,shift=0)=>Array.from({length:n},(_,i)=>({x:i,y:i%97===96?null:(i+shift)%21-10}));
const rowSpec=cfg=>({...cfg,series:cfg.series.map(s=>({...s,data:Array.from(s.data)}))});
function plan(input,previous,previousSources){const registry=createRegistry(),theme=resolveTheme();return prepareBars(input.map((s,i)=>({series:s,definition:registry.get('bar'),style:resolveStyle(theme,i,s.style)})),'stacked',theme.barGap,()=> 'linear',previous,previousSources);}
function instrument(fn,traceY=false){
 const append=StackTotals.prototype.append,get=Map.prototype.get,xAt=ColumnarData.prototype.xAt,yAt=ColumnarData.prototype.yAt;
 const yReads=[];
 let aligned=0,generic=0,numericGets=0,xReads=0;
 StackTotals.prototype.append=function(...args){if(this.aligned)aligned++;else generic++;return append.apply(this,args);};
 Map.prototype.get=function(k){if(typeof k==='number')numericGets++;return get.call(this,k);};
 ColumnarData.prototype.xAt=function(i){xReads++;return xAt.call(this,i);};
 if(traceY)ColumnarData.prototype.yAt=function(i){yReads.push([this,i]);return yAt.call(this,i);};
 try{return {value:fn(),aligned,generic,numericGets,xReads,yReads};}finally{StackTotals.prototype.append=append;Map.prototype.get=get;ColumnarData.prototype.xAt=xAt;if(traceY)ColumnarData.prototype.yAt=yAt;}
}
// Independent reference to pre-alpha.43 Kahan implementation.
function legacy(totals,x,value){
 let t=totals.get(x);if(!t){t=[0,0,0,0];totals.set(x,t);}
 const lane=value<0?2:0,previous=t[lane];let next=previous;
 if(value!==0){const adjusted=Math.abs(value)-t[lane+1];next=previous+adjusted;if(!Number.isFinite(next))throw new RangeError('overflow');t[lane+1]=(next-previous)-adjusted;t[lane]=next;}
 return value<0?[previous===0?0:-previous,next===0?0:-next]:[previous,next];
}
function parity(input,p){
 const axes=new Map(),extents=new Map();
 for(const s of input){
  const axis=s.yAxis??'primary';let stacks=axes.get(axis);if(!stacks)axes.set(axis,stacks=new Map());
  let totals=stacks.get(s.stack);if(!totals)stacks.set(s.stack,totals=new Map());
  const expected=[],triples=[];
  for(const row of s.data){
   if(row.y===null)continue;const [from,to]=legacy(totals,row.x,row.y);expected.push(from,to);triples.push(row.x,from,to);
   const b=extents.get(axis);if(b){b[0]=Math.min(b[0],from,to);b[1]=Math.max(b[1],from,to);}else extents.set(axis,[Math.min(from,to),Math.max(from,to)]);
  }
  const actual=p.bars.get(s.id);
  if(s.data instanceof ColumnarData)assert.deepEqual(actual.endpoints,Float64Array.from(expected));else assert.deepEqual(actual.segments,Float64Array.from(triples));
 }
 assert.deepEqual(p.yValues,extents);
}

function makeRings(n,make,fill=n){
 const rings=Array.from({length:3},()=>new RingBuffer(n));
 for(let j=0;j<rings.length;j++)rings[j].appendMany(Array.from({length:fill},(_,i)=>make(i,j)));
 return rings;
}
const sources=rings=>rings.map((r,j)=>series(String(j),r.snapshot()));
function advance(rings,start,count,make){for(let j=0;j<rings.length;j++)rings[j].appendMany(Array.from({length:count},(_,i)=>make(start+i,j)));}
function countVisible(input,start=0){return input.reduce((sum,s)=>{for(let i=start;i<s.data.length;i++)if(s.data.yAt(i)!==null)sum++;return sum;},0);}
function nextPlan(input,prior){return plan(input,prior.stacks,prior.composedSources);}
const row=(i,j)=>({x:i,y:(i+j*13)%97===96?null:(i+j*11)%21-10,size:i});
test('synchronous aligned FIFO accumulates only new categories with bounded scalar X/Y reads and exact endpoint parity',()=>{
 const n=5000,rings=makeRings(n,row);let input=sources(rings),p=plan(input,new Map(),new Map());
 parity(input,p);let end=n;
 for(const batch of [1,17,100,3,200]){
  const old=p;advance(rings,end,batch,row);end+=batch;input=sources(rings);
  const oldSources=new Set(old.stacks.get('0').members.map(m=>m.data)),newSources=new Set(input.map(s=>s.data));
  const stats=instrument(()=>nextPlan(input,old),true);
  p=stats.value;assert.equal(stats.aligned,countVisible(input,n-batch));assert.equal(stats.generic,0);
  assert.ok(stats.xReads<=batch*12+20,'X reads '+stats.xReads);
  // Endpoint copies and extent reduction may be linear in numerical
  // geometry. This probe bounds scalar source reads, not total work.
  for(const [source,i] of stats.yReads){
   assert.ok(Number.isInteger(i)&&(oldSources.has(source)&&i>=0&&i<batch||newSources.has(source)&&i>=n-batch&&i<n),'unexpected retained scalar Y read '+i);
  }
  assert.ok(stats.yReads.length<=2*input.length*batch,'Y reads '+stats.yReads.length);
  for(const s of input){
   const previous=old.stacks.get('0').members.find(m=>m.id===s.id),next=p.bars.get(s.id).endpoints;
   let expired=0;for(let i=0;i<batch;i++)if(previous.data.yAt(i)!==null)expired++;
   const remaining=previous.endpoints.subarray(expired*2);
   assert.deepEqual(next.subarray(0,remaining.length),remaining);
  }
  parity(input,p);
 }
});
test('synchronized FIFO preserves compensated sums and signed zero across different gaps',()=>{
 const m=2**53,n=100;
 const make=(i,j)=>({x:i,y:i%13===0&&j===1?null:i%2?-(j===0?m:1):j===0?m:1,size:-0});
 const rings=makeRings(n,make,50);let input=sources(rings),p=plan(input,new Map(),new Map());
 for(const [start,count] of [[50,10],[60,40],[100,7],[107,10]]){
  advance(rings,start,count,make);const next=sources(rings),stats=instrument(()=>nextPlan(next,p));
  // The growth batch 40 is deliberately at/beyond the crossover threshold.
  if(count!==40)assert.equal(stats.aligned,countVisible(next,next[0].data.length-count));
  parity(next,stats.value);p=stats.value;input=next;
 }
 const tiny=(i,j)=>({x:i,y:j===0?-0:j===1?Number.MIN_VALUE:-Number.MIN_VALUE,size:i});
 const r=makeRings(80,tiny);const prior=plan(sources(r),new Map(),new Map());advance(r,80,3,tiny);
 const next=sources(r),a=nextPlan(next,prior);parity(next,a);
});
test('expired extrema disappear; gap-only growth preserves endpoint identity and entirely missing members',()=>{
 const make=(i,j)=>({x:i,y:j===2?null:i===0?(j? -100:100):i<200?(j?-2:2):null});
 const rings=makeRings(200,make,150);let p=plan(sources(rings),new Map(),new Map());
 advance(rings,150,50,make);let next=sources(rings),a=nextPlan(next,p);parity(next,a);
 assert.deepEqual(a.yValues.get('primary'),[-100,100]);
 advance(rings,200,1,make);next=sources(rings);p=nextPlan(next,a);parity(next,p);assert.deepEqual(p.yValues.get('primary'),[-2,2]);
 assert.equal(p.bars.get('2').endpoints,a.bars.get('2').endpoints);
 const r=makeRings(100,(i,j)=>({x:i,y:i<5?null:j===2?null:1}),100);
 const old=plan(sources(r),new Map(),new Map());advance(r,100,1,(i,j)=>({x:i,y:null}));
 const b=nextPlan(sources(r),old);for(const id of ['0','1','2'])assert.equal(b.bars.get(id).endpoints,old.bars.get(id).endpoints);parity(sources(r),b);
});
test('alignment proof rejects different offsets, lengths, old/new X mismatch, reverse and epoch changes',()=>{
 const n=512,rings=makeRings(n,row),initial=sources(rings),old=plan(initial,new Map(),new Map()),oldData=initial.map(s=>s.data);
 advance(rings,n,2,row);let next=sources(rings);
 assert.deepEqual(alignedStackOverlap(oldData,next.map(s=>s.data)),{offset:2,count:n-2});
 rings[1].append(row(n+2,1));next=sources(rings);assert.equal(alignedStackOverlap(oldData,next.map(s=>s.data)),undefined);
 let stats=instrument(()=>nextPlan(next,old));assert.equal(stats.generic,countVisible(next));parity(next,stats.value);
 const r=makeRings(n,row);const p=plan(sources(r),new Map(),new Map());
 advance(r,n,3,(i,j)=>({...row(i,j),x:j===1&&i===n+1?i+.25:i}));next=sources(r);
 assert.equal(alignedStackOverlap(p.stacks.get('0').members.map(m=>m.data),next.map(s=>s.data)),undefined);
 stats=instrument(()=>nextPlan(next,p));assert.equal(stats.generic,countVisible(next));parity(next,stats.value);
 const shifted=makeRings(n,(i,j)=>({...row(i,j),x:i+j*.1}));const before=plan(sources(shifted),new Map(),new Map());
 advance(shifted,n,2,row);next=sources(shifted);
 assert.equal(alignedStackOverlap(before.stacks.get('0').members.map(m=>m.data),next.map(s=>s.data)),undefined);parity(next,nextPlan(next,before));
 assert.equal(alignedStackOverlap(next.map(s=>s.data),before.stacks.get('0').members.map(m=>m.data)),undefined);
 const cleared=makeRings(n,row);assert.equal(alignedStackOverlap(oldData,sources(cleared).map(s=>s.data)),undefined);
 rings[0].clear();rings[0].appendMany(Array.from({length:n},(_,i)=>row(i,0)));assert.equal(alignedStackOverlap(oldData,sources(rings).map(s=>s.data)),undefined);
});
test('large churn, mixed sources, changed member order and unsynchronized members use ordinary preparation',()=>{
 const n=500,r=makeRings(n,row);const old=plan(sources(r),new Map(),new Map());advance(r,n,300,row);
 let input=sources(r),s=instrument(()=>nextPlan(input,old));assert.equal(s.aligned,countVisible(input));parity(input,s.value);
 advance(r,n+300,1,row);input=sources(r);
 const changed=[input[1],input[0],input[2]];
 s=instrument(()=>nextPlan(changed,old));assert.equal(s.aligned,countVisible(changed));parity(changed,s.value);
 const mixed=[...input.slice(0,2),{...input[2],data:Array.from(input[2].data)}];
 s=instrument(()=>nextPlan(mixed,old));assert.equal(s.aligned,0);assert.equal(s.value.stacks.size,0);parity(mixed,s.value);
});
test('synchronized tail duplicate and overflow failures preserve original validation order and committed state',()=>{
 const n=100,rings=makeRings(n,(i,j)=>({x:i,y:j===0?1:0}));
 const initial=sources(rings),old=plan(initial,new Map(),new Map());
 advance(rings,n,1,()=>({x:50,y:null}));const bad=sources(rings);
 assert.throws(()=>nextPlan(bad,old),/Duplicate X in composed bar series 0/);
 const r=makeRings(n,(i,j)=>({x:i,y:1})),p=plan(sources(r),new Map(),new Map());
 advance(r,n,1,(i,j)=>({x:i,y:j<2?Number.MAX_VALUE:1}));const huge=sources(r);
 assert.throws(()=>nextPlan(huge,p),/overflow/);
 const invalid=[huge[0],{...huge[1],style:{barWidth:8}},huge[2]];
 assert.throws(()=>nextPlan(invalid,p),/same width/);
 assert.equal(nextPlan(initial,old).bars.get('0').endpoints,old.bars.get('0').endpoints);
});
test('engine synchronized FIFO preserves physical scenes and hit provenance across skipped frames, resize and failed render',()=>{
 const n=3000,r=makeRings(n,row),registry=createRegistry();let input=sources(r),built=buildCachedScene(spec(input),registry);
 let recorded,fail=false;
 const chart=createChartEngine(spec(input),{render(scene){if(fail)throw Error('device');recorded=scene;},destroy(){}});
 let end=n;
 for(let t=0;t<9;t++){
  const batch=10+t;advance(r,end,batch,row);end+=batch;input=sources(r);
  const cfg=spec(input,{orientation:t%2?'horizontal':'vertical',width:t%3?800:900,hitTesting:t%4!==0});
  if(t===3){const previous=recorded;fail=true;assert.throws(()=>chart.update(cfg),/device/);assert.equal(recorded,previous);fail=false;}
  chart.update(cfg);const expected=buildScene(rowSpec(cfg));assert.deepEqual(chart.getScene(),expected);
  built=buildCachedScene(cfg,registry,built);assert.deepEqual(built.scene,expected);
  if(cfg.hitTesting){const p=expected.plot,q=[p.x+p.width*.42,p.y+p.height*.64,100];assert.deepEqual(chart.hitTest(...q),createHitIndex(expected).hitTest(...q));}
 }
 chart.destroy();
});
test('seeded synchronous FIFO with unordered unique aligned X and fragmented Y matches independent legacy Kahan',()=>{
 let seed=0x5ca150;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
 const n=512,make=(i,j)=>({x:i%2?i-1:i+1,y:rand()<.25?null:rand()<.2?-0:(rand()<.5?-1:1)*2**(-1074+Math.floor(rand()*2070))});
 const r=makeRings(n,make);let p=plan(sources(r),new Map(),new Map()),end=n;
 for(let t=0;t<30;t++){
  const batch=1+Math.floor(rand()*20);advance(r,end,batch,make);end+=batch;
  const input=sources(r),stats=instrument(()=>nextPlan(input,p));assert.equal(stats.aligned,countVisible(input,n-batch));assert.equal(stats.generic,0);parity(input,stats.value);p=stats.value;
 }
});
