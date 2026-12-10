import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildRadialScene,createRadialChartEngine} from '../dist/index.js';

const m=Number.MIN_VALUE,tau=2*Math.PI;
function cfg(values,extra={}){
  return {kind:'donut',width:400,height:400,startAngle:0,hitTesting:true,data:values.map((value,i)=>({id:String(i),value})),...extra};
}
// Independent subnormal-lattice oracle. Include all tiny raw weights
// in the exact denominator and the origin before ties-to-even rounding.
const turnUnits=BigInt(tau*2**50),turnDenominator=1n<<50n,weightUnit=1n<<1074n;
function latticeOffset(units,dominant,smallTotal=units,originUnits=0){
  const divisor=(BigInt(dominant)*weightUnit+BigInt(smallTotal))*turnDenominator;
  const numerator=BigInt(originUnits)*divisor+BigInt(units)*turnUnits*weightUnit;
  let q=numerator/divisor;
  const rem=2n*(numerator%divisor);
  if(rem>divisor||(rem===divisor&&(q&1n)!==0n))q++;
  return Number(q)*m;
}
test('representable subnormal angular intervals survive normalization underflow',()=>{
  assert.equal(m/2,0);
  for(const max of [2,4,8,16,32]){
    const s=buildRadialScene(cfg([m,max]));
    const expected=latticeOffset(1,max);
    assert.equal(s.slices[0].sweep,expected);
    assert.equal(s.slices[1].startAngle,expected);
    assert.equal(s.hitTargets.length,expected===0?1:2);
    if(expected>0){
      assert.ok(s.slices[1].sweep<tau);
      assert.equal(s.hitTargets[0].source.datumIndex,0);
    }else assert.equal(s.slices[1].sweep,tau);
  }
});
test('many individually invisible weights accumulate on the exact angular lattice',()=>{
  // Each min/32 is lost even if multiplied by TAU on its own. The
  // prefix must retain raw weights until their combined angle rounds up.
  const values=[...Array(32).fill(m),32];
  const s=buildRadialScene(cfg(values));
  let previous=0;
  for(let i=0;i<32;i++){
    const expected=latticeOffset(i+1,32,32),slice=s.slices[i];
    assert.equal(slice.startAngle,previous);
    assert.equal(slice.sweep,expected-previous);
    previous=expected;
  }
  assert.equal(previous,6*m);
  assert.equal(s.slices[32].startAngle,previous);
  assert.equal(s.marks.length,7);
});
test('exact leading prefix handles the raw total, hidden rows and nonzero angular origin',()=>{
  let state=0x5ca1b1e;
  const next=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state;};
  for(let trial=0;trial<240;trial++){
    const max=2**(next()%8),dominant=1+next()%5,origin=(next()%8)*m;
    const units=Array.from({length:5+next()%40},()=>next()%128);
    const hiddenIds=units.flatMap((_,i)=>next()%5===0?[String(i)]:[]);
    const hidden=new Set(hiddenIds);
    const values=[...units.map(u=>u*m),...Array(dominant).fill(max)];
    const s=buildRadialScene(cfg(values,{startAngle:origin,hiddenIds}));
    const smallTotal=units.reduce((sum,u,i)=>sum+(hidden.has(String(i))?0:u),0);
    let accumulated=0,previous=origin;
    for(let i=0;i<units.length;i++){
      if(!hidden.has(String(i)))accumulated+=units[i];
      const expected=latticeOffset(accumulated,max*dominant,smallTotal,origin/m);
      assert.equal(s.slices[i].startAngle,previous);
      assert.equal(s.slices[i].sweep,expected-previous);
      previous=expected;
    }
    assert.equal(s.slices[units.length].startAngle,previous);
    assert.equal(s.hitTargets.length,s.marks.length);
    assert.equal(s.hitTargets.filter(h=>h.geometry.sweep===tau).length,s.marks.length===1?1:0);
  }
});
test('exact arithmetic remains active after the former leading handoff threshold',()=>{
  const a=2**-42,values=[a,a,2*a,4*a,2*a,1],scene=buildRadialScene(cfg(values));
  // Independently computed with Python Fraction: the raw weights
  // are [1,1,2,4,2,2^42], and TAU is its exact binary64 rational.
  // Round each absolute prefix/total*TAU once to binary64.
  // Unlike a production-kernel oracle this catches shared arithmetic bugs.
  const ends=[1.4286309367810872e-12,2.8572618735621745e-12,5.714523747124349e-12,
    1.1429047494248698e-11,1.4286309367810873e-11,6.283185307179586];
  assert.equal(scene.marks.length,6);assert.equal(scene.hitTargets.length,6);
  for(const [i,target] of ends.entries()){
    const slice=scene.slices[i],start=i===0?0:ends[i-1];
    assert.equal(slice.startAngle,start);
    assert.equal(slice.startAngle+slice.sweep,target);
    assert.ok(slice.sweep>0&&slice.sweep<tau);
    assert.equal(scene.hitTargets[i].source.datumIndex,i);
    assert.equal(scene.hitTargets[i].source.datum.value,values[i]);
    assert.deepEqual([...scene.marks[i].coordinates.slice(4)],[start,slice.sweep]);
    assert.equal(scene.hitTargets[i].geometry.startAngle,start);
    assert.equal(scene.hitTargets[i].geometry.sweep,slice.sweep);
  }
});
test('ordinary radial weights and provenance remain stable across hidden updates',()=>{
  const s=cfg([1,1,1,1],{kind:'pie'});
  const c=createRadialChartEngine(s,{render(){},destroy(){}});
  try{
    const original=c.getScene();
    for(let i=0;i<4;i++){
      assert.equal(original.slices[i].startAngle,i*Math.PI/2);
      assert.equal(original.slices[i].sweep,Math.PI/2);
    }
    for(const spec of [cfg([m,m,4]),cfg([m,8,8],{hiddenIds:['2']}),s]){
      c.update(spec);
      assert.deepEqual(c.getScene(),buildRadialScene(spec));
    }
    assert.deepEqual(c.getScene(),original);
  }finally{c.destroy();}
});

test('raw leading denominator resolves a tie that the normalized total incorrectly rounds upward',()=>{
  const dominant=2*tau,values=[3*m,dominant];
  assert.equal(3*m/dominant,0);
  for(const origin of [0,m,2*m,3*m]){
    const scene=buildRadialScene(cfg(values,{startAngle:origin}));
    assert.equal(scene.slices[0].sweep,m);
    assert.equal(scene.slices[1].startAngle,origin+m);
    assert.equal(scene.hitTargets[0].source.datumIndex,0);
  }
  const exact=buildRadialScene(cfg([m,dominant],{startAngle:m}));
  assert.equal(exact.slices[0].sweep,0);
  assert.equal(exact.slices[1].sweep,tau);
});
test('absolute leading endpoint rounds once instead of adding an already rounded offset',()=>{
  const value=2**-1022,origin=3*m,dominant=2;
  const scene=buildRadialScene(cfg([value,dominant],{startAngle:origin}));
  const offset=(value/dominant)*tau;
  assert.equal(offset+origin,6.990275687580921e-308);
  const target=6.99027568758092e-308,candidate=target-origin;
  // The target itself is unreachable by adding a binary64 sweep.
  // Verify the exact planned endpoint separately from its lower
  // encoding, rather than expecting the two lattices to coincide.
  assert.equal(candidate+origin,offset+origin);
  const buffer=new DataView(new ArrayBuffer(8));
  buffer.setFloat64(0,candidate);
  buffer.setBigUint64(0,buffer.getBigUint64(0)-1n);
  const predecessor=buffer.getFloat64(0);
  assert.equal(scene.slices[0].sweep,predecessor);
  assert.equal(scene.slices[1].startAngle,origin+predecessor);
  assert.ok(scene.slices[1].startAngle<target);
  assert.ok(scene.slices[1].startAngle<offset+origin);
});
test('small normal leading intervals use raw weights and retain hidden/zero source order',()=>{
  // The former 2^-970 gate did not cover ordinary tiny fractions.
  // These weights fit wholly inside the new exact leading range.
  const values=[2**-53,0,2**-54,2**-55,1],hiddenIds=['2'];
  const scene=buildRadialScene(cfg(values,{hiddenIds,startAngle:0}));
  const dominant=1+2**-53+2**-55;
  assert.equal(scene.slices[1].sweep,0);assert.equal(scene.slices[2].sweep,0);
  assert.equal(scene.slices[0].startAngle,0);
  assert.ok(scene.slices[3].sweep>0);
  assert.deepEqual(scene.hitTargets.map(t=>t.source.datumIndex),[0,3,4]);
  assert.ok(Math.abs(scene.slices[4].startAngle-(2**-53+2**-55)*tau/dominant)<2**-100);
});
