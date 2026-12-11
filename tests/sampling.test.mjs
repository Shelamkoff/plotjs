import test from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,sampleIndices,buildScene,createHitIndex,createChartEngine,createRegistry,SeriesRegistry} from '../dist/index.js';
import {createExactTriangleRank} from '../dist/affine-fallback.js';
import {sampleSegment} from '../dist/sampling.js';
import {cachedColumnarRuns,columnarSummary} from '../dist/data.js';
const opts=(algorithm,maxPointsPerSegment)=>({algorithm,maxPointsPerSegment});
const make=ys=>ys.map((y,x)=>({x,y}));
const spec=(data,kind,sampling,extra={})=>({width:400,height:300,hitTesting:true,series:[{id:'a',kind,data,...(sampling===undefined?{}:{sampling})}],...extra});
test('min-max keeps endpoints and exact interior extrema in source order',()=>{
 const data=make([0,5,-8,3,7,-4,1,6,2,0]);
 assert.deepEqual([...sampleIndices(data,opts('min-max',6))],[0,2,4,5,7,9]);
 assert.deepEqual([...sampleIndices(data,opts('min-max',4))],[0,2,4,9]);
 assert.deepEqual([...sampleIndices(make([0,1,1,1,1,0]),opts('min-max',4))],[0,1,5]);
});
test('LTTB chooses the maximum triangle and uses stable earliest ties',()=>{
 const data=make([0,1,10,1,0]);assert.deepEqual([...sampleIndices(data,opts('lttb',3))],[0,2,4]);
 assert.deepEqual([...sampleIndices(make([0,0,0,0,0]),opts('lttb',3))],[0,1,4]);
 assert.deepEqual([...sampleIndices(data,opts('lttb',4))],[0,1,2,4]);
});
test('gaps, short segments, empty input, duplicates and extreme binary64 values',()=>{
 for(const a of ['min-max','lttb']){
  const data=make([null,null,1,null,2,3,null,null,4,null]);assert.deepEqual([...sampleIndices(data,opts(a,4))],[0,2,3,4,5,6,8,9]);
  assert.deepEqual([...sampleIndices([],opts(a,4))],[]);
  assert.deepEqual([...sampleIndices(make([null,null]),opts(a,4))],[0]);
  const extremes=[{x:-Number.MAX_VALUE,y:-Number.MAX_VALUE},{x:-1,y:Number.MIN_VALUE},{x:0,y:Number.MAX_VALUE},{x:0,y:-1},{x:1,y:0},{x:Number.MAX_VALUE,y:0}];
  const c=new ColumnarData({x:Float64Array.from(extremes,p=>p.x),y:Float64Array.from(extremes,p=>p.y)});
  const sampled=[...sampleIndices(extremes,opts(a,4))];assert.equal(sampled[0],0);assert.equal(sampled.at(-1),5);assert.ok(sampled.length<=4);assert.deepEqual([...sampleIndices(c,opts(a,4))],sampled);
 }
});
test('sampling is opt-in and rejects invalid settings, rows and unsupported definitions',()=>{
 const d=make([0,1,2,3,4]),budget={name:'RangeError',message:'Invalid sampling budget'};
 for(const [o,error] of [[opts('bad',4),{name:'TypeError',message:'Unknown sampling algorithm'}],
  [opts('min-max',3),budget],[opts('lttb',2),budget],[opts('lttb',3.5),budget],[opts('lttb',Infinity),budget],[null,TypeError]])
  assert.throws(()=>sampleIndices(d,o),error);
 const invalidRow={name:'RangeError',message:'Invalid sample row'};
 for(const [data,error] of [[[{x:NaN,y:1}],invalidRow],[[{x:0,y:Infinity}],invalidRow],[[{x:0,y:NaN}],invalidRow],
  [null,{name:'TypeError',message:'Expected point array or ColumnarData'}],[[null],invalidRow]])
  assert.throws(()=>sampleIndices(data,opts('lttb',3)),error);
 for(const kind of ['bar','scatter','bubble','step-line'])assert.throws(()=>buildScene(spec(d,kind,opts('lttb',3))),/sampling/i);
 const registry=new SeriesRegistry().register('line',{build:()=>[]});assert.throws(()=>buildScene(spec(d,'line',opts('lttb',3)),registry),/sampling/i);
 assert.throws(()=>buildScene(spec(d,'line',opts('bad',4))),{name:'TypeError',message:'Unknown sampling algorithm'});
});
test('line and area preserve domains, source indices, gaps and unsampled validation',()=>{
 const d=make([1,3,10,2,1,null,4,8,-9,6,2]);
 for(const algorithm of ['min-max','lttb'])for(const kind of ['line','area'])for(const orientation of ['vertical','horizontal']){
  const o=opts(algorithm,4),full=buildScene(spec(d,kind,undefined,{orientation})),sampled=buildScene(spec(d,kind,o,{orientation}));
  // Independently worked bucket extrema/triangle winners for each
  // five-row segment, excluding the gap. A shared selector defect must
  // not be accepted by both the public selector and scene assembly.
  const expected=algorithm==='min-max'?[0,2,3,4,6,7,8,10]:[0,1,2,4,6,7,8,10];
  assert.deepEqual([...sampleIndices(d,o)].filter(i=>d[i].y!==null),expected);
  assert.deepEqual(sampled.xTicks,full.xTicks);assert.deepEqual(sampled.yTicks,full.yTicks);assert.deepEqual(sampled.navigation,full.navigation);
  assert.deepEqual(sampled.hitTargets.map(t=>t.source.pointIndex),expected);assert.deepEqual(sampled.hitTargets.map(t=>t.source.point),expected.map(i=>d[i]));
  assert.equal(sampled.marks.filter(m=>m.type==='polyline').length,2);
  for(const t of sampled.hitTargets){const hit=createHitIndex(sampled).hitTest(t.geometry.x,t.geometry.y,0);assert.equal(hit?.source.pointIndex,t.source.pointIndex);}
  const plain=buildScene({...spec(d,kind,o,{orientation}),hitTesting:false});assert.deepEqual(plain.marks,sampled.marks);assert.equal(plain.hitTargets,undefined);
 }
 assert.throws(()=>buildScene(spec([{x:0,y:0},{x:2,y:1},{x:1,y:0},{x:3,y:1},{x:4,y:0}],'area',opts('lttb',3))),/nondecreasing/);
 assert.throws(()=>buildScene(spec(d,'line',opts('lttb',3),{yAxis:{domain:[0,10]}})),/outside fixed domain/);
});

test('seeded integer oracle verifies LTTB triangles and exact min-max bucket extrema',()=>{
 let seed=98761;const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
 const integer=n=>Math.floor(rand()*n);
 const bound=(b,count,inner)=>1+Number(BigInt(b)*BigInt(inner)/BigInt(count));
 const abs=n=>n<0n?-n:n;
 for(let trial=0;trial<800;trial++){
  const n=6+integer(180),data=Array.from({length:n},()=>({x:integer(201)-100,y:integer(201)-100}));
  const budget=4+integer(n-4),inner=n-2;
  const mm=[...sampleIndices(data,opts('min-max',budget))],count=Math.floor((budget-2)/2),expected=[0];
  for(let b=0;b<count;b++){
   const from=bound(b,count,inner),to=bound(b+1,count,inner),indices=Array.from({length:to-from},(_,i)=>from+i);
   const lo=indices.reduce((a,i)=>data[i].y<data[a].y?i:a),hi=indices.reduce((a,i)=>data[i].y>data[a].y?i:a);
   expected.push(...[...new Set([lo,hi])].sort((a,b)=>a-b));
  }
  expected.push(n-1);assert.deepEqual(mm,expected);
  const ll=[...sampleIndices(data,opts('lttb',budget))],buckets=budget-2;
  assert.equal(ll.length,budget);assert.equal(ll[0],0);assert.equal(ll.at(-1),n-1);
  for(let b=0;b<buckets;b++){
   const from=bound(b,buckets,inner),to=bound(b+1,buckets,inner),next=b===buckets-1?n:bound(b+2,buckets,inner);
   const chosen=ll[b+1],a=data[ll[b]],k=BigInt(next-to);assert.ok(chosen>=from&&chosen<to);
   let sx=0n,sy=0n;for(let i=to;i<next;i++){sx+=BigInt(data[i].x);sy+=BigInt(data[i].y);}
   const area=i=>abs(BigInt(data[i].x-a.x)*(sy-k*BigInt(a.y))-(sx-k*BigInt(a.x))*BigInt(data[i].y-a.y));
   let best=-1n,earliest=from;for(let i=from;i<to;i++){const value=area(i);if(value>best){best=value;earliest=i;}}
   assert.equal(area(chosen),best);assert.equal(chosen,earliest);
  }
 }
});
test('sampling retains ordered original indices through random gaps and column input',()=>{
 let seed=42;const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
 for(let trial=0;trial<200;trial++){
  const data=Array.from({length:100},(_,i)=>({x:i,y:rand()<.25?null:rand()*1e100-5e99}));
  const columns=new ColumnarData({x:Float64Array.from(data,p=>p.x),y:Float64Array.from(data,p=>p.y??NaN)});
  for(const a of ['min-max','lttb']){
   const options=opts(a,4),indices=[...sampleIndices(data,options)],selected=new Set(indices);
   assert.deepEqual([...sampleIndices(columns,options)],indices);assert.ok(indices.every((i,j)=>j===0||i>indices[j-1]));
   let i=0;while(i<data.length){const start=i,missing=data[i].y===null;while(i<data.length&&(data[i].y===null)===missing)i++;
    const keep=indices.filter(j=>j>=start&&j<i);assert.ok(selected.has(start));if(missing)assert.deepEqual(keep,[start]);else{assert.ok(selected.has(i-1));assert.ok(keep.length<=4);}
   }
  }
 }
});

test('LTTB resolves candidates whose distinct original areas collapse in normalized coordinates',()=>{
 const M=Number.MAX_VALUE,m=Number.MIN_VALUE,options=opts('lttb',3);
 const cases=[
  [{x:0,y:-M},{x:1,y:0},{x:1,y:1},{x:2,y:M}],
  [{x:-M,y:0},{x:0,y:0},{x:m,y:0},{x:M,y:1}],
  [{x:0,y:-M},{x:1,y:0},{x:1,y:m},{x:2,y:M}]
 ];
 for(const data of cases){
  const expected=[...exactLttb(data,3)];
  assert.deepEqual(expected,[0,2,data.length-1]);
  assert.deepEqual([...sampleIndices(data,options)],expected);
  const columns=new ColumnarData({x:Float64Array.from(data,p=>p.x),y:Float64Array.from(data,p=>p.y)});
  assert.deepEqual([...sampleIndices(columns,options)],expected);
 }
});
test('LTTB compares exact unsigned areas and keeps the first true tie',()=>{
 // Two different candidates on opposite sides of the anchor-centroid
 // line have equal absolute area. Duplicate and collinear cases also
 // retain the first source row, not whichever approximation is larger.
 for(const data of [
  [{x:0,y:0},{x:1,y:-1},{x:1,y:1},{x:2,y:0}],
  [{x:0,y:0},{x:1,y:-.5},{x:1,y:.5},{x:2,y:0}],
  [{x:0,y:0},{x:1,y:1},{x:2,y:2},{x:3,y:3}],
  [{x:0,y:0},{x:1,y:1},{x:1,y:1},{x:2,y:0}],
  [{x:10,y:20},{x:11,y:20},{x:12,y:20},{x:13,y:20}],
  [{x:10,y:20},{x:10,y:21},{x:10,y:22},{x:10,y:23}]
 ])assert.deepEqual([...sampleIndices(data,opts('lttb',3))],[0,1,3]);
});
const bits=new DataView(new ArrayBuffer(8)),mask=(1n<<52n)-1n;
function lattice(value){
 bits.setFloat64(0,value);
 const b=bits.getBigUint64(0),e=Number((b>>52n)&2047n),n=(b&mask)|(e===0?0n:1n<<52n);
 return (b>>63n?-n:n)<<BigInt(e===0?0:e-1);
}
function exactLttb(data,budget){
 if(data.length<=budget)return data.map((_,i)=>i);
 const points=data.map(p=>({x:lattice(p.x),y:lattice(p.y)})),n=data.length,buckets=budget-2,inner=n-2;
 const boundary=b=>1+Number(BigInt(b)*BigInt(inner)/BigInt(buckets));
 const result=[0];
 for(let b=0;b<buckets;b++){
  const from=boundary(b),to=boundary(b+1),end=b===buckets-1?n:boundary(b+2),a=points[result.at(-1)];
  let sx=0n,sy=0n;
  for(let i=to;i<end;i++){sx+=points[i].x-a.x;sy+=points[i].y-a.y;}
  let best=-1n,chosen=from;
  for(let i=from;i<to;i++){
   const p=points[i],cross=(p.x-a.x)*sy-(p.y-a.y)*sx,score=cross<0n?-cross:cross;
   if(score>best){best=score;chosen=i;}
  }
  result.push(chosen);
 }
 return [...result,n-1];
}
test('LTTB matches an independent full-exponent integer lattice selection',()=>{
 let seed=0x111110;const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
 const finite=()=>Math.min(Number.MAX_VALUE,2**(Math.floor(rand()*2098)-1074)*(1+rand()))*(rand()<.5?-1:1);
 for(let i=0;i<320;i++){
  const n=5+Math.floor(rand()*32),data=Array.from({length:n},()=>({x:finite(),y:finite()})),budget=3+Math.floor(rand()*(n-3));
  assert.deepEqual([...sampleIndices(data,opts('lttb',budget))],exactLttb(data,budget),JSON.stringify({data,budget}));
 }
});
test('LTTB retains the same exact picks for row and column scenes, gaps and detached updates',()=>{
 const data=make([0,2,4,6,8,10,null,null,1,3,5,7,9,11]),options=opts('lttb',3);
 const expected=[0,1,5,6,8,9,13];
 assert.deepEqual([...sampleIndices(data,options)],expected);
 const columns=new ColumnarData({x:Float64Array.from(data,p=>p.x),y:Float64Array.from(data,p=>p.y??NaN)});
 for(const kind of ['line','area']){
  const rows=buildScene(spec(data,kind,options)),owned=buildScene(spec(columns,kind,options));
  assert.deepEqual(rows.marks,owned.marks);
  assert.deepEqual(rows.hitTargets,owned.hitTargets);
  const visible=expected.filter(i=>data[i].y!==null);
  assert.deepEqual(rows.hitTargets.map(t=>t.source.pointIndex),visible);
  // The collinear second segment selects its earliest interior point.
  // Changing the peak at row 10 changes that winner, independently of
  // the sampler implementation. Fixed domains keep query locations stable.
  const extra={xAxis:{domain:[0,13]},yAxis:{domain:[0,100]}};
  const chart=createChartEngine(spec(columns,kind,options,extra),{render(){},destroy(){}});
  try{
   const previous=chart.getScene(),previousMarks=previous.marks.map(m=>m.coordinates.slice());
   const x=previous.xScale.map(9),y=previous.yScale.map(3);
   const before=chart.hitTest(x,y,0);
   assert.equal(before.source.pointIndex,9);assert.deepEqual(before.source.point,{x:9,y:3});
   const changed=data.map((p,i)=>i===10?{x:10,y:100}:{...p});
   const next=spec(new ColumnarData({x:Float64Array.from(changed,p=>p.x),y:Float64Array.from(changed,p=>p.y??NaN)}),kind,options,extra);
   chart.update(next);
   assert.deepEqual(chart.getScene().hitTargets.map(t=>t.source.pointIndex),[0,1,5,8,10,13]);
   assert.equal(chart.hitTest(x,y,0),undefined);
   const current=chart.getScene(),newHit=chart.hitTest(current.xScale.map(10),current.yScale.map(100),0);
   assert.equal(newHit.source.pointIndex,10);assert.deepEqual(newHit.source.point,{x:10,y:100});
   assert.deepEqual(previous.hitTargets.map(t=>t.source.pointIndex),visible);
   assert.deepEqual(previous.marks.map(m=>m.coordinates),previousMarks);
   assert.deepEqual(createHitIndex(previous).hitTest(x,y,0),before);
  }finally{chart.destroy();}
 }
});

test('integer LTTB determinants avoid BigInt arithmetic while operations stay exact',()=>{
 const original=DataView.prototype.getBigUint64,originalBigInt=globalThis.BigInt;
 let reads=0,conversions=0;
 DataView.prototype.getBigUint64=function(...args){reads++;return original.apply(this,args);};
 globalThis.BigInt=new Proxy(originalBigInt,{apply(target,self,args){conversions++;return Reflect.apply(target,self,args);}});
 try{
  const rank=createExactTriangleRank(3,7,[[4,9],[5,11],[6,13]]);
  assert.deepEqual([[4,9],[5,11],[6,14],[7,15],[8,18]].map(([x,y])=>rank(x,y)),[true,false,true,false,false]);
  assert.equal(reads,0,'safe integer sums and products need no dyadic decoding');
  assert.equal(conversions,0,'safe integer ranking needs no explicit BigInt conversion');
 }finally{DataView.prototype.getBigUint64=original;globalThis.BigInt=originalBigInt;}
});
test('integer ranking promotes before losing a tiny determinant in large product cancellation',()=>{
 const K=2**27;
 assert.equal(K*K,(K+1)*(K-1),'rounded products hide an exact difference of one');
 const rank=createExactTriangleRank(0,0,[[K+1,K]]);
 assert.equal(rank(K+1,K),true);
 assert.equal(rank(K,K-1),true);
 assert.equal(rank(K+1,K),false);
});
test('integer centroid promotion preserves exact partial sums before an unsafe addition',()=>{
 const M=Number.MAX_SAFE_INTEGER;
 const rank=createExactTriangleRank(0,0,[[M,0],[2,0],[-M,1]]);
 assert.deepEqual([[0,1],[3,1],[4,1],[5,1]].map(([x,y])=>rank(x,y)),[true,false,false,true]);
});
test('integer candidate promotion preserves the winning score and exact tie precedence',()=>{
 const rank=createExactTriangleRank(0,0,[[1,0]]);
 assert.deepEqual([2,1.5,2.5,-2.5,3].map(y=>rank(0,y)),[true,false,true,false,true]);
 const tied=createExactTriangleRank(0,0,[[1,0]]);
 assert.equal(tied(0,2),true);assert.equal(tied(.5,-2),false);
});
test('integer rank and all promotion paths agree with independent raw-coordinate determinants',()=>{
 let state=0x111f;const rand=()=>((state=Math.imul(state,1664525)+1013904223>>>0)/2**32);
 const values=[0,1,-1,.5,-.5,Number.MIN_VALUE,Number.MAX_SAFE_INTEGER,-Number.MAX_SAFE_INTEGER,2**53,2**27,-(2**27),2**52+1];
 const point=()=>[values[Math.floor(rand()*values.length)],values[Math.floor(rand()*values.length)]];
 for(let i=0;i<200;i++){
  const [ax,ay]=point(),points=Array.from({length:1+Math.floor(rand()*8)},point),candidates=Array.from({length:12},point);
  const a=lattice(ax),b=lattice(ay),dx=points.reduce((s,p)=>s+lattice(p[0])-a,0n),dy=points.reduce((s,p)=>s+lattice(p[1])-b,0n);
  const rank=createExactTriangleRank(ax,ay,points);
  let best=-1n;
  for(const [x,y] of candidates){
   const cross=(lattice(x)-a)*dy-(lattice(y)-b)*dx,score=cross<0n?-cross:cross;
   assert.equal(rank(x,y),score>best);
   if(score>best)best=score;
  }
 }
});

test('dyadic rank preserves the incumbent on successively finer integer lattices',()=>{
 const m=Number.MIN_VALUE,rank=createExactTriangleRank(0,0,[[1,0]]);
 // Starts with an integral winner, then promotes through .5 and the
 // subnormal lattice. Neither smaller candidate may replace it.
 assert.deepEqual([2,1.5,m,-2,2.5,-2.5,3].map(y=>rank(0,y)),[true,false,false,false,true,false,true]);
 const zero=createExactTriangleRank(0,0,[[m,m]]);
 assert.equal(zero(0,0),true);assert.equal(zero(1,1),false);
 assert.equal(zero(1,0),true);assert.equal(zero(0,-1),false);
});
test('linear-form determinant retains the exact translated offset when the lattice changes',()=>{
 const m=Number.MIN_VALUE,rank=createExactTriangleRank(.5,.5,[[1.5,.5]]);
 // The exact scores are |.5-y|, not |y|. The tiny negative y beats
 // the old winner even though their rounded scalar areas coincide.
 assert.deepEqual([1,m,-m,1,0,-2].map(y=>rank(0,y)),[true,false,true,false,false,true]);
 const diagonal=createExactTriangleRank(3,5,[[5,8]]);
 assert.deepEqual([[3,5],[5,8],[4,7],[4,6],[1,1],[9,0]].map(([x,y])=>diagonal(x,y)),[true,false,true,false,true,true]);
});
test('linear-form ranking agrees with the independent lattice for signed wide-exponent coordinates',()=>{
 let state=0x112111;const rand=()=>((state=Math.imul(state,1664525)+1013904223>>>0)/2**32);
 const values=[0,1,-1,.5,-.5,Number.MIN_VALUE,-Number.MIN_VALUE,Number.MAX_SAFE_INTEGER,-Number.MAX_SAFE_INTEGER,2**53,2**27,-(2**27),2**52+1];
 const finite=()=>rand()<.4?values[Math.floor(rand()*values.length)]:Math.min(Number.MAX_VALUE,2**(Math.floor(rand()*2098)-1074)*(1+rand()))*(rand()<.5?-1:1);
 const point=()=>[finite(),finite()];
 for(let i=0;i<320;i++){
  const [ax,ay]=point(),points=Array.from({length:1+Math.floor(rand()*8)},point),candidates=Array.from({length:20},point);
  const a=lattice(ax),b=lattice(ay),dx=points.reduce((s,p)=>s+lattice(p[0])-a,0n),dy=points.reduce((s,p)=>s+lattice(p[1])-b,0n);
  const rank=createExactTriangleRank(ax,ay,points);let best=-1n;
  for(const [x,y] of candidates){
   const cross=(lattice(x)-a)*dy-(lattice(y)-b)*dx,score=cross<0n?-cross:cross;
   assert.equal(rank(x,y),score>best,JSON.stringify({ax,ay,points,x,y}));
   if(score>best)best=score;
  }
 }
});

test('integer centroid sums stay on Number with a fractional anchor',()=>{
 const rows=Array.from({length:4096},(_,i)=>[i%7-3,i%11-5]);
 const original=globalThis.BigInt;let conversions=0;
 globalThis.BigInt=new Proxy(original,{apply(target,self,args){conversions++;return Reflect.apply(target,self,args);}});
 let rank;
 try{rank=createExactTriangleRank(.5,-.5,rows);}
 finally{globalThis.BigInt=original;}
 assert.ok(conversions<=16,'exact centroid construction should not convert individual integral rows');
 const a=lattice(.5),b=lattice(-.5),dx=rows.reduce((s,p)=>s+lattice(p[0])-a,0n),dy=rows.reduce((s,p)=>s+lattice(p[1])-b,0n);
 let best=-1n;
 for(const [x,y] of [[0,0],[1,2],[-3,4],[Number.MIN_VALUE,0],[0,Number.MAX_VALUE],[0,-Number.MAX_VALUE]]){
  const cross=(lattice(x)-a)*dy-(lattice(y)-b)*dx,score=cross<0n?-cross:cross;
  assert.equal(rank(x,y),score>best);
  if(score>best)best=score;
 }
});
test('mixed-anchor centroid promotion preserves the exact sum and anchor product',()=>{
 // Three times the binary64 value of 1/3 rounds to one, but the
 // exact product is smaller; a fractional anchor must not enter the
 // certified integer determinant lane even if its rounded product is safe.
 assert.equal(3*(1/3),1);
 const near=createExactTriangleRank(1/3,0,[[0,0],[0,0],[1,0]]);
 assert.deepEqual([[0,0],[0,1],[0,-1],[0,2]].map(([x,y])=>near(x,y)),[true,true,false,true]);
 const M=Number.MAX_SAFE_INTEGER;
 for(const rows of [[[M,0],[2,0],[-M,1]],[[M,0],[-M,1],[.25,Number.MIN_VALUE]]]){
  const ax=.5,ay=-.5,a=lattice(ax),b=lattice(ay),dx=rows.reduce((s,p)=>s+lattice(p[0])-a,0n),dy=rows.reduce((s,p)=>s+lattice(p[1])-b,0n);
  const rank=createExactTriangleRank(ax,ay,rows);let best=-1n;
  for(const [x,y] of [[0,0],[0,1],[3,1],[4,1],[-5,1],[0,Number.MIN_VALUE],[0,-Number.MAX_VALUE]]){
   const cross=(lattice(x)-a)*dy-(lattice(y)-b)*dx,score=cross<0n?-cross:cross;
   assert.equal(rank(x,y),score>best);
   if(score>best)best=score;
  }
 }
});

test('LTTB centroid promotes each axis independently without converting integral rows',()=>{
 const rows=Array.from({length:4096},(_,i)=>[1+i%7,i%2?.5:.75]);
 const original=globalThis.BigInt;
 for(const data of [rows,rows.map(([x,y])=>[y,x])]){
  let conversions=0;
  globalThis.BigInt=new Proxy(original,{apply(target,self,args){conversions++;return Reflect.apply(target,self,args);}});
  let rank;
  try{rank=createExactTriangleRank(.5,-.5,data);}
  finally{globalThis.BigInt=original;}
  assert.ok(conversions<=16,'mixed centroid construction should not convert individual integral rows');
  const a=lattice(.5),b=lattice(-.5),dx=data.reduce((s,p)=>s+lattice(p[0])-a,0n),dy=data.reduce((s,p)=>s+lattice(p[1])-b,0n);
  let best=-1n;
  for(const [x,y] of [[0,0],[1,2],[-3,4],[Number.MIN_VALUE,0],[0,Number.MAX_VALUE],[0,-Number.MAX_VALUE]]){
   const cross=(lattice(x)-a)*dy-(lattice(y)-b)*dx,score=cross<0n?-cross:cross;
   assert.equal(rank(x,y),score>best);
   if(score>best)best=score;
  }
 }
});
test('LTTB independently promotes an unsafe partial sum after the opposite axis became dyadic',()=>{
 const M=Number.MAX_SAFE_INTEGER;
 for(const swap of [false,true]){
  const orient=([x,y])=>swap?[y,x]:[x,y];
  const rank=createExactTriangleRank(0,0,[[M,.5],[2,.5],[-M,0]].map(orient));
  // Exact displacement (2,1) or its transpose. Rounding M+2 first
  // would incorrectly select the second candidate.
  assert.deepEqual([[0,1],[3,1],[4,1],[5,1]].map(p=>rank(...orient(p))),[true,false,false,true]);
 }
});

test('zero centroid displacement retains the first candidate without arithmetic',()=>{
 const m=Number.MIN_VALUE,M=Number.MAX_VALUE;
 for(const [ax,ay,rows] of [[3,5,[[2,4],[4,6]]],[.5,-.5,[[.25,0],[.75,-1]]],[m,-m,[[m,-m],[m,-m]]]]){
  const rank=createExactTriangleRank(ax,ay,rows);
  const original=DataView.prototype.getBigUint64,originalBigInt=globalThis.BigInt;
  let reads=0,conversions=0;
  DataView.prototype.getBigUint64=function(...args){reads++;return original.apply(this,args);};
  globalThis.BigInt=new Proxy(originalBigInt,{apply(target,self,args){conversions++;return Reflect.apply(target,self,args);}});
  try{
   assert.deepEqual([[0,0],[M,-M],[m,-m],[ax,ay],[-M,M]].map(([x,y])=>rank(x,y)),[true,false,false,false,false]);
   assert.equal(reads+conversions,0);
  }finally{DataView.prototype.getBigUint64=original;globalThis.BigInt=originalBigInt;}
 }
});
test('axis-aligned LTTB ranking resolves rounded ties, overflow and transposition exactly',()=>{
 const m=Number.MIN_VALUE,M=Number.MAX_VALUE;
 for(const transpose of [false,true]){
  const orient=([x,y])=>transpose?[y,x]:[x,y];
  const rank=(anchor,rows)=>createExactTriangleRank(...orient(anchor),rows.map(orient));
  const run=(r,candidates)=>candidates.map(p=>r(...orient(p)));
  assert.deepEqual(run(rank([m,0],[[m,1]]),[[1,0],[-1,M],[1,-M],[-1,0]]),[true,true,false,false]);
  assert.deepEqual(run(rank([-m,0],[[-m,-1]]),[[-1,0],[1,M],[-1,-M],[1,0]]),[true,true,false,false]);
  assert.deepEqual(run(rank([0,0],[[0,1]]),[[1,0],[-1,M],[1,-M],[2,0]]),[true,false,false,true]);
  assert.equal(M-(-M/2),Infinity);
  assert.deepEqual(run(rank([M,0],[[M,1]]),[[-M/2,0],[-M,0],[-M/2,0],[-M,1]]),[true,true,false,false]);
  assert.deepEqual(run(rank([-M,0],[[-M,1]]),[[M/2,0],[M,0],[M/2,0],[M,1]]),[true,true,false,false]);
 }
});
test('axis-aligned ranking avoids exact arithmetic for strict rounded comparisons',()=>{
 const rank=createExactTriangleRank(.5,.5,[[.5,1.25],[.5,2.5]]);
 const original=DataView.prototype.getBigUint64,originalBigInt=globalThis.BigInt;
 let reads=0,conversions=0;
 DataView.prototype.getBigUint64=function(...args){reads++;return original.apply(this,args);};
 globalThis.BigInt=new Proxy(originalBigInt,{apply(target,self,args){conversions++;return Reflect.apply(target,self,args);}});
 try{
  for(let i=1;i<=1024;i++)assert.equal(rank(.5+i/8,i),true);
  assert.equal(reads+conversions,0);
 }finally{DataView.prototype.getBigUint64=original;globalThis.BigInt=originalBigInt;}
});
test('non-axis-aligned rank preserves the integer incumbent through dyadic promotion',()=>{
 const rank=createExactTriangleRank(0,0,[[1,1]]);
 assert.deepEqual([2,1.5,Number.MIN_VALUE,-2,2.5,-2.5,3].map(y=>rank(0,y)),[true,false,false,false,true,false,true]);
});
test('non-axis-aligned rank retains the translated offset on a finer lattice',()=>{
 const m=Number.MIN_VALUE,rank=createExactTriangleRank(.5,.5,[[1.5,2.5]]);
 assert.deepEqual([-1,-m,m,-1,0,2].map(y=>rank(0,y)),[true,false,true,false,false,true]);
});

test('equal-exponent LTTB product cancellation retains the translated constant and strict ties',()=>{
 const rank=createExactTriangleRank(.5,.75,[[1.5,1.75]]);
 assert.deepEqual([[.625,.875],[.625,.625],[.875,.625],[.75,.5],[.625,.625]].map(p=>rank(...p)),[true,true,true,false,false]);
 const zero=createExactTriangleRank(.5,.5,[[1.5,1.5]]);
 assert.deepEqual([[.625,.625],[.625,.75],[.75,.625],[.625,.875],[.875,.625],[.625,.625]].map(p=>zero(...p)),[true,true,false,true,false,false]);
});
test('equal-exponent LTTB product differences align with an earlier subnormal lattice',()=>{
 const m=Number.MIN_VALUE,rank=createExactTriangleRank(.125,.125,[[.375,.375]]);
 assert.deepEqual([[m,2*m],[.375,.5],[.5,.75],[.75,.5],[.625,.625]].map(p=>rank(...p)),[true,true,true,false,false]);
});
test('cancelled LTTB products on an established lattice require no explicit BigInt conversion',()=>{
 const rank=createExactTriangleRank(.5,.5,[[1.5,1.5]]);
 assert.equal(rank(.625,.625),true);
 const original=globalThis.BigInt;
 let conversions=0;
 globalThis.BigInt=new Proxy(original,{apply(target,self,args){conversions++;return Reflect.apply(target,self,args);}});
 try{
  for(let i=0;i<4096;i++)assert.equal(rank(.625,.625),false);
  assert.equal(conversions,0);
 }finally{globalThis.BigInt=original;}
});

test('single-segment sampling returns tightly sized owned indices without a boxed collector',()=>{
 const rows=Array.from({length:12},(_,x)=>({x,y:1}));
 const columns=new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y)});
 const original=Uint32Array.from;let calls=0;
 Uint32Array.from=function(...args){calls++;return original.apply(this,args);};
 try{
  for(const data of [rows,columns])for(const [algorithm,budget,expected] of [
   ['min-max',6,[0,1,6,11]],['lttb',4,[0,1,6,11]],
   ['lttb',12,rows.map((_,i)=>i)],['min-max',20,rows.map((_,i)=>i)]
  ]){
   const options=opts(algorithm,budget),a=sampleIndices(data,options),b=sampleIndices(data,options);
   assert.deepEqual([...a],expected);assert.equal(a.byteOffset,0);assert.equal(a.byteLength,a.buffer.byteLength);
   assert.notEqual(a.buffer,b.buffer);a[0]=99;assert.equal(b[0],0);
  }
  assert.equal(calls,0,'single segments must not copy through a boxed collector');
 }finally{Uint32Array.from=original;}
});
test('sampling never discards earlier or later segments when a run touches a source boundary',()=>{
 for(const ys of [[null,null,1,2,3,4,5],[1,2,3,4,5,null,null],[null,1,null,2,null,3,null],[null,null,null],[],[1]]){
  const rows=ys.map((y,x)=>({x,y})),columns=new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN)});
  const expected=ys.flatMap((y,i)=>y===null&&i>0&&ys[i-1]===null?[]:[i]);
  for(const d of [rows,columns])for(const a of ['min-max','lttb'])assert.deepEqual([...sampleIndices(d,opts(a,12))],expected);
 }
});

const samplingColumns=rows=>new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN)});
test('cached bounds avoid scalar gap scans, and do not warm cold columns',()=>{
 const rows=make([null,null,1,2,null,null,3,4,null,null]),cold=samplingColumns(rows),warm=samplingColumns(rows);columnarSummary(warm);
 const original=ColumnarData.prototype.yAt;let reads=0;
 ColumnarData.prototype.yAt=function(i){reads++;return original.call(this,i);};
 try{
  const expected=[0,2,3,4,6,7,8];
  for(const a of ['min-max','lttb']){
   assert.deepEqual([...sampleIndices(cold,opts(a,12))],expected);assert.ok(reads>0);assert.equal(cachedColumnarRuns(cold),undefined);reads=0;
   const first=sampleIndices(warm,opts(a,12)),second=sampleIndices(warm,opts(a,12));assert.deepEqual([...first],expected);assert.equal(reads,0);
   assert.equal(first.byteLength,first.buffer.byteLength);first[0]=99;assert.equal(second[0],0);
  }
 }finally{ColumnarData.prototype.yAt=original;}
});
test('cached empty, missing, single and multi-run min-max output is compact and exact',()=>{
 for(const ys of [[],[null,null,null],[3],[1,1,1,1,1,1,1,1],[null,null,...Array(12).fill(1),null,null,...Array(15).fill(2),null,null],[1,null,2,null,3]]){
  const rows=make(ys),warm=samplingColumns(rows);columnarSummary(warm);
  for(const a of ['min-max','lttb'])for(const budget of [4,5,6,32]){
   const o=opts(a,budget),expected=sampleIndices(rows,o),actual=sampleIndices(warm,o);
   assert.deepEqual(actual,expected);assert.equal(actual.byteOffset,0);assert.equal(actual.byteLength,actual.buffer.byteLength);
  }
 }
});
test('over-fragmented cached columns retain the scalar fallback',()=>{
 const rows=make(Array.from({length:32772},(_,i)=>i%2===0?1:null)),warm=samplingColumns(rows);columnarSummary(warm);assert.equal(cachedColumnarRuns(warm),undefined);
 for(const a of ['min-max','lttb'])assert.deepEqual(sampleIndices(warm,opts(a,4)),sampleIndices(rows,opts(a,4)));
});
test('FIFO snapshots sample current logical runs after append, wrap, clear and reverse access',()=>{
 const ring=new RingBuffer(31);let seed=0x5ca1ed,saved=[];
 const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
 for(let t=0;t<100;t++){
  if(t%13===0)ring.clear();
  else ring.appendMany(Array.from({length:1+Math.floor(rand()*45)},(_,i)=>({x:t*50+i,y:rand()<.25?null:Math.floor(rand()*7)})));
  const current=ring.snapshot();assert.notEqual(cachedColumnarRuns(current),undefined);
  saved.push(current);if(saved.length>5)saved.shift();
  for(const data of [current,saved[0]]){
   const rows=Array.from(data);
   for(const a of ['min-max','lttb'])for(const budget of [4,7,40]){
    const o=opts(a,budget),expected=sampleIndices(rows,o),actual=sampleIndices(data,o);
    assert.deepEqual(actual,expected);assert.equal(actual.byteLength,actual.buffer.byteLength);
   }
  }
 }
});

test('segmented sampling preserves exact lattice winners across long buckets and physical wrap',()=>{
 let seed=0x9a73e1;
 const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
 const finite=()=>Math.min(Number.MAX_VALUE,2**(Math.floor(rand()*2098)-1074)*(1+rand()))*(rand()<.5?-1:1);
 const n=2051,ring=new RingBuffer(n,{snapshotStorage:'segmented'});
 const cases=[
  Array.from({length:n},(_,i)=>({x:i-1000,y:(i*17)%137-68})),
  Array.from({length:n},(_,i)=>({x:i-1000,y:i-1000})),
  Array.from({length:n},(_,i)=>({x:i%2?-0:0,y:i%19-9})),
  Array.from({length:n},(_,i)=>({x:i%37-18,y:i%4?-0:0})),
  Array.from({length:n},()=>({x:finite(),y:finite()})),
  Array.from({length:n},(_,i)=>({x:i%5===0?Number.MAX_VALUE:i%5===1?-Number.MAX_VALUE:i%5===2?Number.MIN_VALUE:i%5===3?-0:0,
    y:i%7===0?Number.MAX_VALUE:i%7===1?-Number.MAX_VALUE:i%7===2?Number.MIN_VALUE:i%7===3?-Number.MIN_VALUE:i%7-4}))
 ];
 for(const rows of cases){
  ring.clear();
  // Fill and rotate to make the specified logical sequence cross both
  // a short physical final block and the circular wrap inside buckets.
  const shift=1009;
  ring.appendMany(samplingColumns(rows.slice(n-shift)));
  ring.appendMany(samplingColumns(rows.slice(0,n-shift)));
  ring.appendMany(samplingColumns(rows.slice(n-shift)));
  const snap=ring.snapshot();
  assert.deepEqual([...snap],rows);
  for(const budget of [3,7,19,33,64,127]){
   assert.deepEqual([...sampleIndices(snap,opts('lttb',budget))],exactLttb(rows,budget));
   if(budget>=4)assert.deepEqual(sampleIndices(snap,opts('min-max',budget)),sampleIndices(rows,opts('min-max',budget)));
  }
 }
});
test('segmented sampling keeps missing runs and source mapping through clipped Line and Area builds',()=>{
 const n=4099,ring=new RingBuffer(n,{snapshotStorage:'segmented'});
 const make=i=>({x:i,y:i%701<3?null:i%113-56});
 ring.appendMany(samplingColumns(Array.from({length:n},(_,i)=>make(i))));
 ring.appendMany(samplingColumns(Array.from({length:1031},(_,i)=>make(n+i))));
 const data=ring.snapshot(),rows=[...data];
 for(const algorithm of ['lttb','min-max'])for(const budget of [4,7,65,257,1000]){
  const o=opts(algorithm,budget),actual=sampleIndices(data,o),expected=sampleIndices(rows,o);
  assert.deepEqual(actual,expected);
  assert.equal(actual.byteLength,actual.buffer.byteLength);
  const same=sampleIndices(data,o);actual[0]=99;assert.deepEqual(same,expected);
  for(const kind of ['line','area'])for(const orientation of ['vertical','horizontal']){
   const cfg=input=>({width:800,height:400,orientation,hitTesting:true,xAxis:{domain:[0,6000],viewport:[1500,4100]},yAxis:{domain:[-60,60]},series:[{id:'a',kind,data:input,viewportCulling:true,sampling:o}]});
   assert.deepEqual(buildScene(cfg(data)),buildScene(cfg(rows)));
  }
 }
});
test('long segmented buckets bypass repeated scalar reads while retaining exact selected indices',()=>{
 const n=16387,ring=new RingBuffer(n,{snapshotStorage:'segmented'});
 const rows=Array.from({length:n},(_,x)=>({x,y:Math.sin(x*.019)*100+Math.cos(x*.139)*11}));
 ring.appendMany(samplingColumns(rows));ring.appendMany(samplingColumns(Array.from({length:1001},(_,i)=>({x:n+i,y:Math.sin((n+i)*.019)*100+Math.cos((n+i)*.139)*11}))));
 const data=ring.snapshot(),oracle=[...data],budget=17;
 for(const algorithm of ['lttb','min-max']){
  const o=opts(algorithm,budget),expected=sampleIndices(oracle,o);
  const oldX=ColumnarData.prototype.xAt,oldY=ColumnarData.prototype.yAt;
  let reads=0,actual;
  try{
   ColumnarData.prototype.xAt=function(i){reads++;return oldX.call(this,i);};
   ColumnarData.prototype.yAt=function(i){reads++;return oldY.call(this,i);};
   actual=sampleIndices(data,o);
  }finally{ColumnarData.prototype.xAt=oldX;ColumnarData.prototype.yAt=oldY;}
  assert.deepEqual(actual,expected);
  assert.ok(reads<=2*budget,'Long '+algorithm+' buckets still perform scalar dispatch: '+reads);
 }
});

test('certified integer and fractional collinear segments select in one extent pass',()=>{
 const n=4096,budget=73,options=opts('lttb',budget);
 const expected=[0,...Array.from({length:budget-2},(_,i)=>1+Math.floor(i*(n-2)/(budget-2))),n-1];
 for(const [sx,sy,ax,ay] of [[1,2,3,-7],[.125,-.25,10,.5],[1,.125,0,.5],[-.5,3,-20,17],[2**-30,2**-28,0,0]]){
  let reads=0;
  const rows=Array.from({length:n},(_,i)=>({get x(){reads++;return ax+sx*i;},get y(){reads++;return ay+sy*i;}}));
  assert.deepEqual([...sampleSegment(rows,0,n,options)],expected);
  assert.ok(reads<=2*n+4,JSON.stringify({reads,n,sx,sy}));
  const plain=Array.from({length:n},(_,i)=>({x:ax+sx*i,y:ay+sy*i}));
  const columns=new ColumnarData({x:Float64Array.from(plain,p=>p.x),y:Float64Array.from(plain,p=>p.y)});
  assert.deepEqual([...sampleIndices(columns,options)],expected);
 }
});
test('a late off-line point invalidates the certificate even when endpoint slope is exact',()=>{
 const data=Array.from({length:256},(_,i)=>({x:i,y:.125*i+.5}));
 const last=data.length-2;
 data[last].y+=2**-45;
 assert.deepEqual(exactLttb(data,3),[0,last,data.length-1]);
 assert.deepEqual([...sampleIndices(data,opts('lttb',3))],[0,last,data.length-1]);
 // The endpoint-defined line is also not a valid certificate for a
 // nonmonotone run or an outlier between otherwise coincident rows.
 for(const rows of [
  [{x:0,y:0},{x:2,y:2},{x:1,y:3},{x:-1,y:-1},{x:3,y:3}],
  [{x:0,y:0},{x:1,y:1},{x:2,y:3},{x:0,y:0}]
 ])assert.deepEqual([...sampleIndices(rows,opts('lttb',3))],exactLttb(rows,3));
});
test('collinear certification rejects rounded integer product cancellation',()=>{
 const K=2**27;
 const data=[{x:0,y:0},{x:0,y:0},{x:K,y:K-1},{x:K+1,y:K}];
 assert.equal(K*K,(K+1)*(K-1));
 assert.deepEqual(exactLttb(data,3),[0,2,3]);
 assert.deepEqual([...sampleIndices(data,opts('lttb',3))],[0,2,3]);
});
test('collinear certification rejects off-lattice fractional candidates before multiplying',()=>{
 const dx=6755399441055746,dy=4503599627370497;
 const data=[{x:0,y:0},{x:0,y:0},{x:1.5,y:1},{x:dx,y:dy}];
 assert.equal(1.5*dy,dx);
 assert.ok(Number.isSafeInteger(dx));
 assert.deepEqual(exactLttb(data,3),[0,2,3]);
 assert.deepEqual([...sampleIndices(data,opts('lttb',3))],[0,2,3]);
 // Isolate the coordinate guard from the product guard: the entire
 // endpoint direction reduces to (1,1), so every rounded product
 // is safe. Only the original off-lattice coordinate rejects this.
 const m=Number.MIN_VALUE,translated=[{x:-2,y:-2},{x:-2,y:-2},{x:m,y:0},{x:2,y:2}];
 assert.equal(m-(-2),0-(-2));
 assert.deepEqual(exactLttb(translated,3),[0,2,3]);
 assert.deepEqual([...sampleIndices(translated,opts('lttb',3))],[0,2,3]);
});
test('collinear and near-collinear selection agrees with the exact lattice across grids and gaps',()=>{
 let state=0x113112;const rand=()=>((state=Math.imul(state,1664525)+1013904223>>>0)/2**32);
 for(let i=0;i<240;i++){
  const n=5+Math.floor(rand()*45),sx=2**(-Math.floor(rand()*35)),sy=(rand()<.5?-1:1)*2**(-Math.floor(rand()*35));
  const ax=Math.floor(rand()*64)-32,ay=Math.floor(rand()*64)-32;
  const rows=Array.from({length:n},(_,j)=>({x:ax+sx*j,y:ay+sy*j}));
  if(i%2===0){
   const j=1+Math.floor(rand()*(n-2)),v=rows[j].y;
   bits.setFloat64(0,v);
   const raw=bits.getBigUint64(0);
   bits.setBigUint64(0,v<0?raw-1n:raw+1n);
   rows[j].y=bits.getFloat64(0);
  }
  const budget=3+Math.floor(rand()*(n-3));
  assert.deepEqual([...sampleIndices(rows,opts('lttb',budget))],exactLttb(rows,budget));
 }
 const rows=[...Array.from({length:20},(_,i)=>({x:i,y:2*i})),{x:20,y:null},{x:21,y:null},...Array.from({length:20},(_,i)=>({x:i+22,y:.25*i+3}))];
 const expected=[...exactLttb(rows.slice(0,20),4),20,...exactLttb(rows.slice(22),4).map(i=>i+22)];
 assert.deepEqual([...sampleIndices(rows,opts('lttb',4))],expected);
 const columns=new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN)});
 assert.deepEqual([...sampleIndices(columns,opts('lttb',4))],expected);
});

test('segmented collinear certificate checks every row across the physical wrap',()=>{
 const shift=1009,options=opts('lttb',3);
 // 2050 rows have an odd last index: the last ordinate requires the
 // same eighth-unit lattice as the interior. With 2051 rows both
 // endpoints instead fit a coarser lattice and admission must be
 // conservative. Both geometries still have the same exact tie rule.
 for(const n of [2050,2051])for(const perturb of [false,true]){
  const rows=Array.from({length:n},(_,i)=>({x:i-1024,y:.125*i+.5}));
  if(perturb)rows[n-2].y+=2**-30;
  const expected=perturb?[0,n-2,n-1]:[0,1,n-1];
  assert.deepEqual(exactLttb(rows,3),expected);
  const ring=new RingBuffer(n,{snapshotStorage:'segmented'});
  ring.appendMany(samplingColumns(rows.slice(0,shift)));ring.appendMany(samplingColumns(rows));
  const snapshot=ring.snapshot();assert.deepEqual([...snapshot],rows);
  assert.deepEqual([...sampleIndices(snapshot,options)],expected);
  if(n===2050&&!perturb){
   assert.equal(rows.at(-1).y*8%2,1,'endpoint must require the eighth-unit lattice');
   const oldX=ColumnarData.prototype.xAt,oldY=ColumnarData.prototype.yAt;
   let reads=0,actual;
   try{
    ColumnarData.prototype.xAt=function(i){reads++;return oldX.call(this,i);};
    ColumnarData.prototype.yAt=function(i){reads++;return oldY.call(this,i);};
    actual=sampleSegment(snapshot,0,n,options);
   }finally{ColumnarData.prototype.xAt=oldX;ColumnarData.prototype.yAt=oldY;}
   assert.deepEqual([...actual],expected);
   assert.ok(reads<=4,'certified segmented run must only read scalar endpoints: '+reads);
  }
 }
});
