import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildRadialScene,createHitIndex,createRadialChartEngine} from '../dist/index.js';
import {createExactRadialTail} from '../dist/affine-fallback.js';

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
function exactBoundary(origin,prefix,total){
 const numerator=units(origin)*total+units(tau)*prefix;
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
function checkTail(config){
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
  const scene=checkTail(cfg([1,tiny],{startAngle:origin}));
  const closing=origin+tau,expected=adjacent(closing,-1);
  assert.equal(scene.slices[0].startAngle+scene.slices[0].sweep,expected);
  assert.equal(scene.slices[1].startAngle,expected);
  assert.ok(scene.slices[1].sweep>0);
  assert.equal(scene.marks.length,2);
  assert.ok(scene.slices[0].sweep<tau);
 }
 // Absolute rather than intermediate relative-angle rounding is
 // authoritative: this origin cannot represent the same tiny suffix.
 const collapsed=checkTail(cfg([1,tiny],{startAngle:.1}));
 assert.equal(collapsed.slices[0].sweep,tau);assert.equal(collapsed.slices[1].sweep,0);
});
test('exact tail retains accumulated tiny weights, zero rows and hidden source provenance',()=>{
 for(const origin of [0,.1,1,2.4,6]){
  const values=[1,...Array(64).fill(2**-58),0,2**-53,2**-54,0];
  const hiddenIds=['2','9','14','31','66'];
  const scene=checkTail(cfg(values,{startAngle:origin,hiddenIds}));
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
  checkTail(cfg(values,{startAngle:origin,hiddenIds:values.flatMap((_,j)=>j>0&&random()<.2?[String(j)]:[])}));
 }
});
test('exact tail handoff reconstructs the complete raw prefix and excludes hidden weights',()=>{
 const values=[3,17,5,11,2**-47,2**-51],data=values.map((value,i)=>({value,visible:i!==1&&i!==3}));
 const total=data.reduce((s,d)=>s+(d.visible?units(d.value):0n),0n);
 let prefix=units(3)+units(5);
 const next=createExactRadialTail(data,4,1.3,tau);
 for(const value of values.slice(4)){
  prefix+=units(value);
  assert.equal(next(value),exactBoundary(1.3,prefix,total));
 }
 // Ordinary leading boundaries keep their existing compensated
 // operation order. A tail correction must not rewrite them.
 const scene=buildRadialScene(cfg([1,1,1,1,2**-53]));
 for(let i=0;i<3;i++)assert.equal(scene.slices[i].startAngle+scene.slices[i].sweep,(i+1)*Math.PI/2);
 assert.ok(scene.slices[3].startAngle+scene.slices[3].sweep<=tau);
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
