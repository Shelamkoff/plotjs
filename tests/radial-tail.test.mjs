import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildRadialScene,createHitIndex,createRadialChartEngine} from '../dist/index.js';
import {createExactRadialBoundaries} from '../dist/affine-fallback.js';

const tau=2*Math.PI,m=Number.MIN_VALUE,M=Number.MAX_VALUE;
const cfg=(values,extra={})=>({kind:'donut',width:400,height:400,startAngle:0,hitTesting:true,data:values.map((value,i)=>({id:String(i),value})),...extra});
const bits=new DataView(new ArrayBuffer(8)),mask=(1n<<52n)-1n;
function units(x){
 bits.setFloat64(0,x);
 const b=bits.getBigUint64(0),e=Number((b>>52n)&2047n),n=(b&mask)|(e===0?0n:1n<<52n);
 return n<<BigInt(e===0?0:e-1);
}
function adjacent(x,step){bits.setFloat64(0,x);bits.setBigUint64(0,bits.getBigUint64(0)+BigInt(step));return bits.getFloat64(0);}
// Independent absolute-angle rounding predicate on the subnormal
// integer lattice. Binary search the adjacent-encoding midpoints.
function exactBoundary(origin,prefix,total,turn=tau){
 const numerator=units(origin)*total+units(turn)*prefix;
 let lo=0n,hi=0x4030000000000000n; // 16 > every encoded angle
 while(lo<hi){
  const mid=(lo+hi)>>1n;
  bits.setBigUint64(0,mid);const lower=units(bits.getFloat64(0));
  bits.setBigUint64(0,mid+1n);const upper=units(bits.getFloat64(0));
  const cmp=2n*numerator-(lower+upper)*total;
  if(cmp<0n||(cmp===0n&&(mid&1n)===0n))hi=mid;else lo=mid+1n;
 }
 bits.setBigUint64(0,lo);return bits.getFloat64(0);
}
function checkExact(config){
 const scene=buildRadialScene(config),hidden=new Set(config.hiddenIds),weights=config.data.map(d=>hidden.has(d.id)?0:d.value);
 const total=weights.reduce((sum,w)=>sum+units(w),0n);
 const origin=scene.slices[0].startAngle,closing=origin+tau;
 let prefix=0n,planned=origin,boundary=origin,ordinal=0;
 for(const [i,row] of scene.slices.entries()){
  prefix+=units(weights[i]);
  const target=total===0n?origin:exactBoundary(origin,prefix,total);
  assert.equal(row.startAngle,boundary);
  if(target===planned||weights[i]===0){
   assert.equal(row.sweep,0);
  }else if(target===closing&&boundary===origin){
   assert.equal(row.sweep,tau);
  }else{
   const candidate=Math.min(tau,target-boundary);
   const sweep=(candidate===tau&&boundary!==origin)||boundary+candidate>target?adjacent(candidate,-1):candidate;
   assert.equal(row.sweep,boundary+sweep>boundary?sweep:0,JSON.stringify({i,target,boundary,weights}));
  }
  if(row.sweep>0){
   const mark=scene.marks[ordinal],hit=scene.hitTargets[ordinal++];
   assert.equal(mark.coordinates[4],row.startAngle);assert.equal(mark.coordinates[5],row.sweep);
   assert.equal(hit.source.datumIndex,i);assert.equal(hit.geometry.sweep,row.sweep);
  }
  boundary+=row.sweep;planned=target;
  assert.ok(boundary<=target);
 }
 assert.equal(scene.marks.length,ordinal);assert.equal(scene.hitTargets.length,ordinal);
 return scene;
}
test('representable final weights survive a normalized total that rounds to the dominant weight',()=>{
 const tiny=2**-53;
 assert.equal(1+tiny,1);
 for(const origin of [0,1,1.5]){
  const scene=checkExact(cfg([1,tiny],{startAngle:origin}));
  const closing=origin+tau,expected=adjacent(closing,-1);
  assert.equal(scene.slices[0].startAngle+scene.slices[0].sweep,expected);
  assert.equal(scene.slices[1].startAngle,expected);
  assert.ok(scene.slices[1].sweep>0);
  assert.equal(scene.marks.length,2);
  assert.ok(scene.slices[0].sweep<tau);
 }
 // Absolute rather than intermediate relative-angle rounding is
 // authoritative: this origin cannot represent the same tiny suffix.
 const collapsed=checkExact(cfg([1,tiny],{startAngle:.1}));
 assert.equal(collapsed.slices[0].sweep,tau);assert.equal(collapsed.slices[1].sweep,0);
});
test('exact tail retains accumulated tiny weights, zero rows and hidden source provenance',()=>{
 for(const origin of [0,.1,1,2.4,6]){
  const values=[1,...Array(64).fill(2**-58),0,2**-53,2**-54,0];
  const hiddenIds=['2','9','14','31','66'];
  const scene=checkExact(cfg(values,{startAngle:origin,hiddenIds}));
  assert.ok(scene.marks.length>1);
  for(const id of hiddenIds)assert.equal(scene.slices[Number(id)].sweep,0);
  assert.equal(scene.slices.at(-1).sweep,0);
 }
});
test('tail boundaries match independent rounding across finite exponent scales',()=>{
 let state=0x107106;
 const random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32);
 for(let i=0;i<320;i++){
  const max=2**(Math.floor(random()*2040)-1020),origin=random()*tau;
  const values=[max,...Array.from({length:3+Math.floor(random()*12)},()=>max*2**(-50-Math.floor(random()*17)))];
  checkExact(cfg(values,{startAngle:origin,hiddenIds:values.flatMap((_,j)=>j>0&&random()<.2?[String(j)]:[])}));
 }
});
test('whole-scene exact accumulation retains the complete prefix and excludes hidden weights',()=>{
 const values=[3,17,5,11,2**-47,2**-51],data=values.map((value,i)=>({value,visible:i!==1&&i!==3}));
 const total=data.reduce((s,d)=>s+(d.visible?units(d.value):0n),0n);
 let prefix=0n;
 const next=createExactRadialBoundaries(data,1.3,tau);
 for(const row of data){
  if(!row.visible)continue;
  prefix+=units(row.value);
  assert.equal(next(row.value),exactBoundary(1.3,prefix,total));
 }
 checkExact(cfg(values,{startAngle:1.3,hiddenIds:['1','3']}));
});
test('tail recovery keeps committed and standalone radial geometry consistent',()=>{
 const first=cfg([1,2**-53],{kind:'pie'}),chart=createRadialChartEngine(first,{render(){},destroy(){}});
 const old=chart.getScene(),oldIndex=createHitIndex(old);
 try{
  for(const spec of [first,cfg([1,2**-53,2**-53],{startAngle:1}),cfg([M,2**970]),cfg([1,1,1,1]),cfg([m,M]),first]){
   chart.update(spec);const fresh=buildRadialScene(spec),index=createHitIndex(fresh);
   assert.deepEqual(chart.getScene(),fresh);
   for(const [x,y,t] of [[250,200,0],[300,200,6],[200,250,0],[200,200,10]])assert.deepEqual(chart.hitTest(x,y,t),index.hitTest(x,y,t));
  }
  assert.deepEqual(chart.getScene(),old);
  assert.equal(oldIndex.hitTest(300,200,0)?.source.datum.id,'1','the closing seam belongs to the later sector');
  assert.equal(oldIndex.hitTest(200,300,0)?.source.datum.id,'0','the large sector still owns its interior');
 }finally{chart.destroy();}
});

test('small intermediate fractions survive, and false intermediate intervals disappear',()=>{
 const recovered=checkExact(cfg([1,2**-54,2]));
 assert.equal(recovered.slices[1].startAngle,2.0943951023931953);
 assert.equal(recovered.slices[1].sweep,2**-51);
 assert.deepEqual(recovered.hitTargets.map(t=>t.source.datumIndex),[0,1,2]);
 const collapsed=checkExact(cfg([2,2**-52,9]));
 assert.equal(collapsed.slices[1].startAngle,1.1423973285781066);
 assert.equal(collapsed.slices[1].sweep,0);
 assert.deepEqual(collapsed.hitTargets.map(t=>t.source.datumIndex),[0,2]);
});
test('whole-scene exact boundaries agree with the integer lattice for mixed intermediate fractions',()=>{
 let state=0x109108;const random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32);
 for(let i=0;i<320;i++){
  const scale=2**(Math.floor(random()*1960)-980);
  const a=scale*(1+random()),b=scale*(1+random()),tiny=scale*2**(-45-Math.floor(random()*20));
  const values=[a,tiny,0,scale*.5,tiny,b,tiny],hiddenIds=i%3===0?['3','4']:['4'];
  checkExact(cfg(values,{startAngle:random()*tau,hiddenIds}));
 }
});
test('ordinary balanced scenes retain the compensated calculation and hidden tiny rows do not select exact mode',()=>{
 const tau=2*Math.PI,values=[64.33040909469128,97.80513828154653,21.404888527467847,95.68298070225865];
 const origin=4.488436513122647,base=buildRadialScene(cfg(values,{startAngle:origin}));
 assert.equal(base.slices[2].startAngle,8.136868659068018);
 const next=buildRadialScene(cfg([...values,Number.MIN_VALUE,0],{startAngle:origin,hiddenIds:['4']}));
 assert.deepEqual(next.slices.slice(0,4),base.slices);
 assert.deepEqual(next.marks,base.marks);
 assert.deepEqual(next.hitTargets,base.hitTargets);
 assert.equal(next.slices[4].sweep,0);
});

test('cached exact quotient preserves ties to even, including zero and the normal transition',()=>{
 // Exercise the arithmetic helper directly: a power-of-two turn makes
 // midpoint ties exact, independently of the trigonometric angle domain.
 for(const k of [1,3,5,7]){
  const values=[k,2**53-k],data=values.map(value=>({value,visible:true}));
  const next=createExactRadialBoundaries(data,1,1),total=units(2**53);
  const expected=exactBoundary(1,units(k),total,1);
  assert.equal(next(k),expected);
  assert.equal(expected,1+Math.ceil((k-1)/4)*2**-51);
  assert.equal(next(values[1]),2);
 }
 const half=createExactRadialBoundaries([{value:1,visible:true},{value:1,visible:true}],0,m);
 assert.equal(half(1),0);assert.equal(half(0),0);assert.equal(half(1),m);
 const normal=2**-1022,edge=createExactRadialBoundaries([{value:1,visible:true},{value:1,visible:true}],normal-m,m);
 assert.equal(edge(1),normal);assert.equal(edge(1),normal);
 // The rounded carry may enter a new binade before the exact value.
 const carry=createExactRadialBoundaries([{value:1,visible:true},{value:1,visible:true}],2-2**-52,2**-52);
 assert.equal(carry(1),2);assert.equal(carry(1),2);
});
test('cached radial quotient jumps across exponent ranges and keeps repeated and rounded boundaries exact',()=>{
 const normal=2**-1022;
 const datasets=[
  [m,m,3*m,normal,2**-1000,2**-500,2**-80,2**-53,1,1,2,4],
  [m,3*m,2**-1021,1,2**1023,M],
  [1,2**-54,2,2**-52,9],
  [1,0,1,2,4,8,16,32,64,127],
  [m,m,m,m,normal-m,normal,normal,normal],
  [2**-42,2**-42,2**-41,2**-40,1]
 ];
 for(const values of datasets)for(const origin of [0,m,3*m,normal,2**-500,.37,6]){
  const data=values.map(value=>({value,visible:true})),total=values.reduce((s,v)=>s+units(v),0n);
  const next=createExactRadialBoundaries(data,origin,tau);
  let prefix=0n,previous=origin;
  for(const value of values){
   prefix+=units(value);
   const target=next(value);
   assert.equal(target,exactBoundary(origin,prefix,total),JSON.stringify({values,origin,value}));
   assert.ok(target>=previous);assert.equal(next(0),target);previous=target;
  }
  assert.equal(previous,origin+tau);
 }
});
test('cached quotient matches independent rounding for seeded sequences with wide raw exponents',()=>{
 let state=0x110109;const rand=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32);
 for(let i=0;i<180;i++){
  const values=Array.from({length:5+Math.floor(rand()*20)},()=>Math.min(M,2**(Math.floor(rand()*2098)-1074)*(1+rand())));
  const origin=[0,m,2**-1022,2**-500,rand()*tau][i%5];
  const data=values.map((value,j)=>({value,visible:j===0||rand()>.2}));
  const total=data.reduce((s,row)=>s+(row.visible?units(row.value):0n),0n);
  const next=createExactRadialBoundaries(data,origin,tau);
  let prefix=0n;
  for(const row of data){
   if(!row.visible)continue;
   prefix+=units(row.value);
   assert.equal(next(row.value),exactBoundary(origin,prefix,total));
  }
 }
});


// Each visible weight is specified separately from the normalized
// arithmetic. Hidden extremes and signed-zero rows cannot enter the
// sum, change the selected arithmetic mode, or borrow a sweep.
function weightedFixture(weights,scale,origin,kind){
 const values=[{value:Number.MAX_VALUE,hidden:true},{value:-0}];
 for(const [i,w] of weights.entries()){
  values.push({value:Number(w)*scale});
  if(i===0)values.push({value:m,hidden:true},{value:0});
 }
 values.push({value:m,hidden:true},{value:-0});
 const data=values.map(({value},i)=>({id:'s'+i,label:'Slice '+i,value,color:i%2?'red':'blue'}));
 const hiddenIds=values.flatMap(({hidden},i)=>hidden?[data[i].id]:[]);
 return {width:400,height:400,insets:{left:0,right:0,top:0,bottom:0},kind,
  ...(kind==='donut'?{innerRadiusRatio:.5}:{}),startAngle:origin,hitTesting:true,data,hiddenIds};
}
function verifyReachableBoundaries(config,endpoints){
 const scene=buildRadialScene(config),hidden=new Set(config.hiddenIds),origin=config.startAngle;
 const inner=config.kind==='donut'?100:0;
 let boundary=origin,ordinal=0;
 const slices=[],hits=[],marks=[],legend=[];
 for(const [i,datum] of config.data.entries()){
  const visible=!hidden.has(datum.id),value=datum.value===0?0:datum.value;
  const target=visible&&value>0?endpoints[ordinal++]:boundary;
  const sweep=target-boundary;
  // All fixtures in these tests have reachable boundaries and multiple
  // distinct drawable sectors. No copy of encodeSweep's predecessor
  // correction or full-turn dispatch is needed in this oracle.
  assert.equal(boundary+sweep,target,'fixture requires reachable endpoint');
  if(visible&&value>0)assert.ok(sweep>0&&sweep<tau);
  else assert.equal(sweep,0);
  slices.push({...datum,value,visible,startAngle:boundary,sweep});
  legend.push({id:datum.id,label:datum.label,kind:config.kind,color:datum.color,visible});
  if(sweep>0){
   const geometry={kind:'sector',x:200,y:200,innerRadius:inner,outerRadius:200,startAngle:boundary,sweep};
   hits.push({source:{kind:'radial',datumIndex:i,datum:{...datum,value}},geometry});
   marks.push({type:'sector',coordinates:Float64Array.of(200,200,inner,200,boundary,sweep),color:datum.color});
  }
  boundary=target;
 }
 assert.equal(ordinal,endpoints.length);assert.equal(boundary,origin+tau);
 assert.deepEqual(scene.slices,slices);
 assert.deepEqual(scene.legend,legend);
 assert.deepEqual(scene.marks,marks);
 assert.deepEqual(scene.hitTargets,hits);
 return scene;
}

test('the inclusive radial arithmetic threshold distinguishes raw-weight rounding from ordinary compensated boundaries',()=>{
 const origins=[1,1.5,2,4.488436513122647];
 let scenarios=0,different=0,exactCases=0,ordinaryCases=0;
 for(const delta of [-1,0,1,2,4,8]){
  // Max is a power of two; every normalized input and sum is exact.
  // With min=1, the visible total is 2^39-delta, so the exact-mode
  // admission inequality holds precisely when delta<=0.
  const weights=[2n**38n,17n,2n**38n-18n-BigInt(delta),1n];
  const total=weights.reduce((sum,w)=>sum+w,0n);
  assert.equal(total,2n**39n-BigInt(delta));
  for(const origin of origins){
   let prefix=0n;
   const exact=[],ordinary=[];
   for(const w of weights){
    prefix+=w;
    exact.push(exactBoundary(origin,prefix,total));
    ordinary.push(origin+(Number(prefix)/Number(total))*tau);
   }
   if(exact.some((target,i)=>target!==ordinary[i]))different++;
   for(const scale of [m,2**-1022,1,2**980])for(const kind of ['pie','donut']){
    const config=weightedFixture(weights,scale,origin,kind);
    const scene=verifyReachableBoundaries(config,delta<=0?exact:ordinary);
    assert.equal(scene.marks.length,4);assert.equal(scene.hitTargets.length,4);
    if(delta<=0)exactCases++;else ordinaryCases++;
    scenarios++;
   }
  }
 }
 assert.equal(scenarios,192);assert.equal(exactCases,64);assert.equal(ordinaryCases,128);
 assert.equal(different,20,'must distinguish numerical modes rather than only checking invariants');
});

test('ordinary normalized radial sums preserve independently rounded total and prefix under accumulated low bits',()=>{
 // Integer units of 2^-54 encode 1, 2^-37+2^-54, and 1/2.
 // Each small addend is well above the skew threshold. Repeated
 // ordinary addition loses low bits, but compensated sums in these
 // selected sequences equal the independently rounded integer prefix.
 let scenarios=0,totalWitnesses=0,prefixWitnesses=0;
 for(const count of [4,8,16,24,32,64]){
  const weights=[1n<<54n,...Array(count).fill((1n<<17n)+1n),1n<<53n];
  const total=weights.reduce((sum,w)=>sum+w,0n);
  const roundedTotal=Number(total),naiveTotal=weights.reduce((sum,w)=>sum+Number(w),0);
  assert.notEqual(roundedTotal,naiveTotal);
  assert.ok(Number((1n<<17n)+1n)>roundedTotal*2**-39);
  for(const origin of [1,1.3,1.5,2,4.488436513122647]){
   let prefix=0n,naive=0,wrongTotal=false,wrongPrefix=false;
   const endpoints=weights.map(w=>{
    prefix+=w;naive+=Number(w);
    if(prefix===total)return origin+tau;
    const target=origin+Number(prefix)/roundedTotal*tau;
    wrongTotal||=target!==origin+Number(prefix)/naiveTotal*tau;
    wrongPrefix||=target!==origin+naive/roundedTotal*tau;
    return target;
   });
   totalWitnesses+=Number(wrongTotal);prefixWitnesses+=Number(wrongPrefix);
   // All four scalings preserve every input bit, even when the small
   // weight is subnormal. The normalized sums are identical.
   for(const scale of [2**-1073,2**-554,2**-54,2**946]){
    const config=weightedFixture(weights,scale,origin,'donut');
    const scene=verifyReachableBoundaries(config,endpoints);
    assert.equal(scene.marks.length,weights.length);scenarios++;
   }
  }
 }
 assert.equal(scenarios,120);assert.equal(totalWitnesses,30);assert.equal(prefixWitnesses,29);
});
