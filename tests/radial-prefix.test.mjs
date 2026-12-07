import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildRadialScene,createRadialChartEngine} from '../dist/index.js';

const m=Number.MIN_VALUE,tau=2*Math.PI;
function cfg(values,extra={}){
  return {kind:'donut',width:400,height:400,startAngle:0,hitTesting:true,data:values.map((value,i)=>({id:String(i),value})),...extra};
}
// Independent subnormal-lattice oracle. All selected source prefixes
// are integer multiples of m. The observed denominator is an exact
// integer (equal dominant weights); TAU is an exact 53-bit significand.
const turnUnits=BigInt(tau*2**50),turnDenominator=1n<<50n;
function latticeOffset(units,denominator){
  const numerator=BigInt(units)*turnUnits,divisor=BigInt(denominator)*turnDenominator;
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
    const expected=latticeOffset(i+1,32),slice=s.slices[i];
    assert.equal(slice.startAngle,previous);
    assert.equal(slice.sweep,expected-previous);
    previous=expected;
  }
  assert.equal(previous,6*m);
  assert.equal(s.slices[32].startAngle,previous);
  assert.equal(s.marks.length,7);
});
test('exact leading prefix handles the normalized total, hidden rows and nonzero angular origin',()=>{
  let state=0x5ca1b1e;
  const next=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state;};
  for(let trial=0;trial<240;trial++){
    const max=2**(next()%8),dominant=1+next()%5,origin=(next()%8)*m;
    const units=Array.from({length:5+next()%40},()=>next()%128);
    const hiddenIds=units.flatMap((_,i)=>next()%5===0?[String(i)]:[]);
    const hidden=new Set(hiddenIds);
    const values=[...units.map(u=>u*m),...Array(dominant).fill(max)];
    const s=buildRadialScene(cfg(values,{startAngle:origin,hiddenIds}));
    let accumulated=0,previous=origin;
    for(let i=0;i<units.length;i++){
      if(!hidden.has(String(i)))accumulated+=units[i];
      const expected=origin+latticeOffset(accumulated,max*dominant);
      assert.equal(s.slices[i].startAngle,previous);
      assert.equal(s.slices[i].sweep,expected-previous);
      previous=expected;
    }
    assert.equal(s.slices[units.length].startAngle,previous);
    assert.equal(s.hitTargets.length,s.marks.length);
    assert.equal(s.hitTargets.filter(h=>h.geometry.sweep===tau).length,s.marks.length===1?1:0);
  }
});
test('leaving the exact leading range seeds the ordinary accumulator with the whole prefix',()=>{
  const a=2**-972;
  const s=buildRadialScene(cfg([a,a,2*a,2*a,1]));
  for(const [i,prefix] of [a,2*a,4*a,6*a].entries()){
    const slice=s.slices[i];
    assert.equal(slice.startAngle+slice.sweep,prefix*tau);
  }
  assert.equal(s.slices[4].startAngle,6*a*tau);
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
