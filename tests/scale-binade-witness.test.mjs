import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LinearScale} from '../dist/index.js';

const min=Number.MIN_VALUE,normal=2**-1022;

// A subnormal source span requires exact affine recovery. These
// destination lattices are expressed directly in binary64 units, not
// produced by another PlotJS scale or its internal arithmetic.
function witness(expected,label){
 const steps=expected.length-1,source=[0,steps*min];
 let checked=0;
 for(const sign of [1,-1]){
  const ascending=sign===1?expected:expected.map(x=>-x).reverse();
  const destination=[ascending[0],ascending.at(-1)];
  for(const reversed of [false,true]){
   const physical=reversed?source.slice().reverse():source;
   const wanted=reversed?ascending.slice().reverse():ascending;
   const map=new LinearScale(source,reversed?destination.slice().reverse():destination);
   const inverse=new LinearScale(destination,physical);
   for(let i=0;i<=steps;i++){
    const input=i*min,description=label+' sign='+sign+' reversed='+reversed+' step='+i;
    assert.equal(map.map(input),wanted[i],description+' map');
    assert.equal(inverse.invert(input),wanted[i],description+' invert');
    checked+=2;
   }
  }
 }
 assert.equal(checked,8*expected.length);
}

test('normal and subnormal boundary rounds interior half-ULP ties to the even significand',()=>{
 const lower=normal-2*min,upper=normal+2*min;
 // Eight equal rational subdivisions: the four odd steps are
 // exact ties. The minimum normal value has an even significand.
 witness([lower,lower,normal-min,normal,normal,normal,normal+min,upper,upper],'minimum normal');
 const expected=[lower,normal-min,normal,normal+min,upper];
 assert.deepEqual(new LinearScale([lower,upper],[0,1]).ticks(9),expected);
 assert.deepEqual(new LinearScale([-upper,-lower],[1,0]).ticks(9),expected.map(x=>-x).reverse());
});

for(const exponent of [-1021,-1000,-500,-1,0,1,500,1023]){
 test('affine recovery crosses binary64 binade '+exponent+' with unequal adjacent spacing',()=>{
  const boundary=2**exponent,unit=2**(exponent-53),lower=boundary-unit,upper=boundary+2*unit;
  // Exact position is boundary + (i/4 - 1)*unit.
  // i=2 ties between lower (odd) and boundary (even);
  // i=8 ties between boundary (even) and upper (odd).
  // Adjacent samples distinguish a true tie from either neighbor.
  const expected=[lower,lower,...Array(7).fill(boundary),upper,upper,upper,upper];
  witness(expected,'binade '+exponent);
 });
}
