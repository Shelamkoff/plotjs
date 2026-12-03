import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,createRegistry,createChartEngine,buildScene,createHitIndex} from '../dist/index.js';
import {prepareBars} from '../dist/bar-layout.js';
import {StackTotals} from '../dist/stack-totals.js';
import {alignedStack} from '../dist/stack-alignment.js';
import {resolveTheme,resolveStyle} from '../dist/theme.js';
const columns=rows=>new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN),size:Float64Array.from(rows,p=>p.size??NaN)});
const series=(id,data,extra={})=>({id,kind:'bar',data,style:{barWidth:4},...extra});
const spec=(series,extra={})=>({width:800,height:450,xAxis:{domain:[-10,10000]},yAxis:{domain:[-100,100]},barLayout:'stacked',hitTesting:true,series,...extra});
const rows=(n,shift=0)=>Array.from({length:n},(_,i)=>({x:i,y:i%97===96?null:(i+shift)%21-10}));
const rowSpec=cfg=>({...cfg,series:cfg.series.map(s=>({...s,data:Array.from(s.data)}))});
function plan(input,previous){const registry=createRegistry(),theme=resolveTheme();return prepareBars(input.map((s,i)=>({series:s,definition:registry.get('bar'),style:resolveStyle(theme,i,s.style)})),'stacked',theme.barGap,()=> 'linear',previous);}
function instrument(fn){
 const append=StackTotals.prototype.append,get=Map.prototype.get,xAt=ColumnarData.prototype.xAt;
 let aligned=0,generic=0,numericGets=0,xReads=0;
 StackTotals.prototype.append=function(...args){if(this.aligned)aligned++;else generic++;return append.apply(this,args);};
 Map.prototype.get=function(k){if(typeof k==='number')numericGets++;return get.call(this,k);};
 ColumnarData.prototype.xAt=function(i){xReads++;return xAt.call(this,i);};
 try{return {value:fn(),aligned,generic,numericGets,xReads};}finally{StackTotals.prototype.append=append;Map.prototype.get=get;ColumnarData.prototype.xAt=xAt;}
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
test('aligned immutable columns use row ordinals with no numeric Map lookup or repeated X reads',()=>{
 const n=5000,a=columns(rows(n)),b=columns(rows(n,1)),c=columns(rows(n,2)),input=[series('a',a),series('b',b),series('c',c)];
 const first=instrument(()=>plan(input));assert.equal(first.generic,0);assert.equal(first.numericGets,0);assert.ok(first.aligned>14000);parity(input,first.value);
 const warm=instrument(()=>plan(input));assert.equal(warm.aligned,first.aligned);assert.equal(warm.xReads,0);assert.equal(warm.numericGets,0);
 parity(input,warm.value);
 const cfg=spec(input),chart=createChartEngine(cfg,{render(){},destroy(){}});assert.deepEqual(chart.getScene(),buildScene(rowSpec(cfg)));chart.destroy();
});
test('alignment checks every X including missing rows, and uses SameValueZero without changing provenance',()=>{
 const n=3000,base=rows(n),a=columns(base);
 for(const index of [0,1,100,1500,n-2,n-1]){
  const altered=base.map((p,i)=>i===index?{...p,x:p.x+.125,y:null}:p),b=columns(altered),input=[series('a',a),series('b',b)];
  const p=instrument(()=>plan(input));assert.equal(p.aligned,0,'mismatch at '+index);assert.ok(p.generic>0);parity(input,p.value);
  assert.equal(instrument(()=>plan(input)).xReads,p.generic);
 }
 const b=columns(base.map((p,i)=>i===0?{...p,x:-0,size:-0}:p)),input=[series('a',a),series('b',b)];
 const p=instrument(()=>plan(input));assert.ok(p.aligned>0);assert.equal(p.generic,0);parity(input,p.value);
 const scene=buildScene(spec(input));assert.ok(Object.is(scene.hitTargets.find(t=>t.source.seriesId==='b').source.point.x,-0));
});
test('mixed, sparse, large and unequal-length sources keep the general accumulator path',()=>{
 const a=columns(rows(5000)),sparse=columns(rows(5000).map((p,i)=>({...p,y:i%100===0?1:null})));
 for(const input of [[series('a',a),series('b',rows(5000))],[series('a',sparse),series('b',a)],[series('a',a),series('b',columns(rows(4999)))]])
 {const p=instrument(()=>plan(input));assert.equal(p.aligned,0);assert.ok(p.generic>0);parity(input,p.value);}
 const n=1024*1024+1,x=Float64Array.from({length:n},(_,i)=>i),y=new Float64Array(n);y.fill(NaN);
 const large=new ColumnarData({x,y});
 assert.equal(alignedStack([series('a',large)],large,n),false);
 const empty=columns([]),input=[series('a',a),series('empty',empty),series('b',a)];
 const p=instrument(()=>plan(input));assert.ok(p.aligned>0);parity(input,p.value);
});
test('ordinal pages preserve signed Kahan lanes, sparse holes, zero placement and overflow',()=>{
 const total=new StackTotals(true),ref=new Map(),out=new Float64Array(2);
 const indices=[0,4097,16,1023,1024,99999],values=[0,Number.MIN_VALUE,2**53,1,1,-(2**53),-1,-1,-0,0,2,-3];
 for(const value of values)for(const i of indices){
  total.append(undefined,value,out,0,i);assert.deepEqual([...out],legacy(ref,i,value));
 }
 const original=globalThis.Float64Array;let allocations=0;
 globalThis.Float64Array=new Proxy(original,{construct(target,args){allocations++;return Reflect.construct(target,args,target);}});
 try{const empty=new StackTotals(true);empty.append(undefined,0,out,0,100000);assert.equal(allocations,0);assert.deepEqual([...out],[0,0]);}finally{globalThis.Float64Array=original;}
 total.clear();total.append(undefined,Number.MAX_VALUE,out,0,1024);
 assert.throws(()=>total.append(undefined,Number.MAX_VALUE,out,0,1024),/overflow/);
 assert.throws(()=>total.append(undefined,1,out,0),/ordinal/);
 assert.throws(()=>new StackTotals().append(undefined,1,out,0),/X key/);
});
test('aligned cached prefix replay avoids X lookups while preserving old endpoints and compensation',()=>{
 const n=5000,m=2**53,a=columns(Array.from({length:n},(_,x)=>({x,y:x%2?-m:m}))),b=columns(Array.from({length:n},(_,x)=>({x,y:x%2?-1:1}))),c=columns(rows(n));
 const input=[series('a',a),series('b',b),series('c',c)],old=plan(input,new Map());
 const changed=[...input.slice(0,2),series('c',columns(Array.from({length:n},(_,x)=>({x,y:x%2?-1:1}))))];
 const p=instrument(()=>plan(changed,old.stacks));assert.equal(p.generic,0);assert.equal(p.numericGets,0);assert.equal(p.aligned,n*3);
 assert.equal(p.value.bars.get('a').endpoints,old.bars.get('a').endpoints);assert.equal(p.value.bars.get('b').endpoints,old.bars.get('b').endpoints);
 assert.deepEqual([...p.value.bars.get('c').endpoints.slice(0,4)],[m,m+2,-m,-m-2]);parity(changed,p.value);
 const mismatch=[...input.slice(0,2),series('c',columns([{x:0,y:1},{x:1,y:-1}]))];
 const small=instrument(()=>plan(mismatch,old.stacks));assert.equal(small.aligned,0);assert.equal(small.generic,6);parity(mismatch,small.value);
});
test('aligned planning does not bypass uniqueness, width, scale or overflow checks',()=>{
 const bad=columns([{x:0,y:1},{x:-0,y:null}]);
 assert.throws(()=>plan([series('a',bad),series('b',bad)]),/Duplicate X in composed bar series a/);
 const a=columns([{x:1,y:Number.MAX_VALUE}]),b=columns([{x:1,y:Number.MAX_VALUE}]),duplicate=series('c',bad,{stack:'later'});
 assert.throws(()=>plan([series('a',a),series('b',b),duplicate]),/overflow/);
 assert.throws(()=>plan([series('a',a),{...duplicate},series('b',b)]),/Duplicate X in composed bar series c/);
 assert.throws(()=>plan([series('a',a),series('b',b,{style:{barWidth:8}})]),/same width/);
 assert.throws(()=>plan([series('a',a),series('b',b,{baseline:1})]),/zero baseline/);
});
test('seeded aligned and shifted stacks with arbitrary ordering agree with independent exact endpoints',()=>{
 let seed=0x5ca147;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
 for(let trial=0;trial<100;trial++){
  const n=1000,order=Array.from({length:n},(_,i)=>i);
  if(trial%3===0)order.reverse();
  if(trial%3===1)for(let i=n-1;i>0;i--){const j=Math.floor(rand()*(i+1));[order[i],order[j]]=[order[j],order[i]];}
  const input=Array.from({length:4},(_,j)=>series(String(j),columns(order.map((x,i)=>({x:trial%4===0&&j===3&&i===n-2?x+.25:x,y:rand()<.22?null:rand()<.2?-0:(rand()<.5?-1:1)*2**(-1074+Math.floor(rand()*2070))})))));
  const p=plan(input,new Map());parity(input,p);
  const changed=[...input.slice(0,3),series('3',columns(Array.from(input[3].data,p=>({...p,y:p.y===null?null:-p.y}))))];
  const next=plan(changed,p.stacks);parity(changed,next);assert.equal(next.bars.get('0').endpoints,p.bars.get('0').endpoints);
 }
});
