import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,createRegistry,createChartEngine,buildScene,createHitIndex} from '../dist/index.js';
import {prepareBars} from '../dist/bar-layout.js';
import {StackTotals} from '../dist/stack-totals.js';
import {orderedStack,INDEPENDENT_X,writeIndependent} from '../dist/ordered-stack.js';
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

const n=40000;
const make=(length,offset=0,descending=false,stride=1)=>columns(Array.from({length},(_,i)=>{const x=offset+(descending?length-i-1:i)*stride;return {x,y:(i+offset)%97===96?null:i%2?-(2**53):1,size:i};}));
function verifyOrdinals(input,p){
 const keys=new Map(),ids=new Map();
 for(const s of input)for(const row of s.data)keys.set(row.x,(keys.get(row.x)??0)+1);
 let shared=0;
 for(const s of input)for(let i=0;i<s.data.length;i++){
  const x=s.data.xAt(i),id=p.rows.get(s.data)?.[i]??INDEPENDENT_X;
  if(keys.get(x)===1)assert.equal(id,INDEPENDENT_X);
  else{
   assert.ok(id<p.shared);
   if(ids.has(x))assert.equal(id,ids.get(x));else{ids.set(x,id);shared++;}
  }
 }
 assert.equal(shared,p.shared);assert.equal(new Set(ids.values()).size,shared);
}
test('shifted monotone sources use only shared ordinals and exact signed Kahan endpoints',()=>{
 const a=make(n),b=make(n,7,true),c=make(n,11,false,2);
 const input=[series('a',a),series('b',b),series('c',c)];
 const p=orderedStack(input);assert.ok(p);verifyOrdinals(input,p);
 const r=instrument(()=>plan(input));assert.equal(r.generic,0);assert.equal(r.numericGets,0);assert.ok(r.aligned>0);parity(input,r.value);
 assert.ok(r.aligned<Array.from(a).filter(p=>p.y!==null).length*3);
});
test('disjoint intervals need neither row mappings nor shared accumulation',()=>{
 const input=[series('a',make(n)),series('b',make(n,n+1,true)),series('c',make(n,2*n+2))];
 const p=orderedStack(input);assert.ok(p);assert.equal(p.rows.size,0);assert.equal(p.shared,0);verifyOrdinals(input,p);
 const r=instrument(()=>plan(input));assert.equal(r.generic,0);assert.equal(r.aligned,0);assert.equal(r.numericGets,0);parity(input,r.value);
});
test('touching intervals and repeated source identities are shared, including signed zero and null rows',()=>{
 const a=make(n,-n+1),b=make(n,0,true),c=columns(Array.from(b,p=>({...p,x:p.x===0?-0:p.x,y:p.x===0?null:p.y})));
 const input=[series('a',a),series('b',b),series('c',c),series('repeat',b)];
 const p=orderedStack(input);assert.ok(p);verifyOrdinals(input,p);assert.equal(p.shared,n);
 const r=instrument(()=>plan(input));assert.equal(r.numericGets,0);parity(input,r.value);
});
test('independent endpoints normalize both zeros and preserve every finite binary64 value',()=>{
 const out=Float64Array.of(17,19,23,29),totals=new StackTotals(),scalar=new Float64Array(2);
 for(const v of [-0,0,Number.MIN_VALUE,-Number.MIN_VALUE,Number.MAX_VALUE,-Number.MAX_VALUE,2**53,-(2**53)]){
  // The initial endpoint is positive zero, regardless of input sign.
  // The final endpoint is the original value except for normalized -0.
  const expected=Float64Array.of(0,Object.is(v,-0)?0:v);
  writeIndependent(v,out,1);
  assert.deepEqual(out,Float64Array.of(17,...expected,29));
  totals.clear();totals.append(1,v,scalar,0);assert.deepEqual(scalar,expected);
 }
});
test('small sparse mutable unordered duplicate and excessive group counts retain ordinary path',()=>{
 const a=make(n),sparse=columns(Array.from(a,(p,i)=>({...p,y:i%100===0?1:null}))),unordered=columns(Array.from(a,(p,i)=>({...p,x:i%2?i-1:i+1}))),bad=columns(Array.from(a,(p,i)=>({...p,x:i===1?0:i})));
 for(const group of [[series('a',make(100)),series('b',make(100,1))],[series('a',a),series('b',sparse)],[series('a',a),series('b',Array.from(a))],[series('a',a),series('b',unordered)],[series('a',a),series('b',bad)],Array.from({length:9},(_,i)=>series(String(i),a))])assert.equal(orderedStack(group),undefined);
 assert.throws(()=>plan([series('a',a),series('bad',bad)]),/Duplicate X in composed bar series bad/);
 const tooLarge=new ColumnarData({x:Float64Array.from({length:4*1024*1024},(_,i)=>i),y:new Float64Array(4*1024*1024)});
 assert.equal(orderedStack([series('a',tooLarge),series('b',a)]),undefined);
});
test('ordered planning preserves overflow and per-member validation precedence',()=>{
 const a=columns(Array.from({length:n},(_,i)=>({x:i,y:i===1?Number.MAX_VALUE:1})));
 const b=columns(Array.from({length:n},(_,i)=>({x:i+1,y:i===0?Number.MAX_VALUE:1})));
 const input=[series('a',a),series('b',b)];
 assert.ok(orderedStack(input));assert.throws(()=>plan(input),/overflow/);
 assert.throws(()=>plan([input[0],{...input[1],style:{barWidth:8}}]),/same width/);
 const bad=series('later',columns([{x:1,y:null},{x:1,y:2}]),{stack:'other'});
 assert.throws(()=>plan([...input,bad]),/overflow/);
 assert.throws(()=>plan([input[0],bad,input[1]]),/Duplicate X in composed bar series later/);
});
test('cached prefix restoration remains exact for nonaligned large groups and no scratch mappings survive planning',()=>{
 const a=make(n),b=make(n,3,true),c=make(n,7),input=[series('a',a),series('b',b),series('c',c)];
 const old=plan(input,new Map());assert.equal(old.bars.get('a').slot.ordered,undefined);parity(input,old);
 const next=[...input.slice(0,2),series('c',make(n,11))],r=instrument(()=>plan(next,old.stacks));
 assert.equal(r.value.bars.get('a').endpoints,old.bars.get('a').endpoints);assert.ok(r.generic>0);parity(next,r.value);
});
test('ordered shifted and disjoint scenes match uncached mutable row geometry and hits',()=>{
 const input=[series('a',make(n)),series('b',make(n,5,true)),series('c',make(n,n+10))];
 // Keep the domain wide and values representable for the pixel projection.
 const smallValues=input.map(s=>({...s,data:columns(Array.from(s.data,p=>({...p,y:p.y===null?null:Math.sign(p.y)})))}));
 const cfg=spec(smallValues,{xAxis:{domain:[0,2*n+100]}});
 const chart=createChartEngine(cfg,{render(){},destroy(){}});assert.deepEqual(chart.getScene(),buildScene(rowSpec(cfg)));
 const p=chart.getFrame().plot,q=[p.x+p.width*.42,p.y+p.height*.5,100];
 assert.deepEqual(chart.hitTest(...q),createHitIndex(buildScene(rowSpec(cfg))).hitTest(...q));chart.destroy();
});

test('ordered shared and independent categories accumulate exact signed integer endpoints without a legacy arithmetic oracle',()=>{
 const length=16384;
 const inputs=[i=>i-8192,i=>length-1-i,i=>i+8192].map((xAt,j)=>Array.from({length},(_,i)=>({
  x:xAt(i),y:(i+j)%17===0?null:(i+j)%5===0?-0:((i+j)%2===0?1:-1)*(1+(i+2*j)%7)
 })));
 const input=inputs.map((data,j)=>series(String(j),columns(data)));
 const ordered=orderedStack(input);
 assert.ok(ordered);assert.equal(ordered.shared,16384);
 verifyOrdinals(input,ordered);
 const measured=instrument(()=>plan(input));
 assert.equal(measured.generic,0);assert.ok(measured.aligned>0);assert.equal(measured.numericGets,0);
 const scalar=plan(inputs.map((data,j)=>series(String(j),data)));
 const totals=new Map();
 let low=0,high=0;
 for(const [j,data] of inputs.entries()){
  const endpoints=[],triples=[];
  for(const {x,y} of data){
   if(y===null)continue;
   let lanes=totals.get(x);
   if(!lanes){lanes=[0n,0n];totals.set(x,lanes);}
   const lane=y<0?1:0,from=lanes[lane],to=from+BigInt(y);
   lanes[lane]=to;
   // Small integer sums are exactly representable. Independent BigInt
   // arithmetic proves the endpoints without reproducing Kahan's state.
   endpoints.push(Number(from),Number(to));
   triples.push(x,Number(from),Number(to));
   low=Math.min(low,Number(from),Number(to));high=Math.max(high,Number(from),Number(to));
  }
  assert.deepEqual(measured.value.bars.get(String(j)).endpoints,Float64Array.from(endpoints));
  assert.deepEqual(scalar.bars.get(String(j)).segments,Float64Array.from(triples));
 }
 assert.deepEqual(measured.value.yValues,new Map([['primary',[low,high]]]));
 assert.deepEqual(scalar.yValues,new Map([['primary',[low,high]]]));
});
