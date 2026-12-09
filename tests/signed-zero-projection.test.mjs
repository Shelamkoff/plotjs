import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LinearScale,TimeScale} from '../dist/index.js';

const m=Number.MIN_VALUE;
// Exact rational positions in units of MIN_VALUE. Strict equality in
// node:assert/strict distinguishes negative and positive zero.
const examples=[
 {bounds:[0,-m],expected:[0,-0,-0,-m,-m]},
 {bounds:[-m,0],expected:[-m,-m,-0,-0,0]},
 {bounds:[0,m],expected:[0,0,0,m,m]},
 {bounds:[m,0],expected:[m,m,0,0,0]},
 {bounds:[-m,m],expected:[-m,-0,0,0,m]},
 {bounds:[m,-m],expected:[m,0,0,-0,-m]}
];
test('exact public affine map preserves both zero signs below half a subnormal and at ties',()=>{
 for(const {bounds,expected} of examples){
  const scale=new LinearScale([0,4],bounds);
  assert.deepEqual([0,1,2,3,4].map(v=>scale.map(v)),expected);
 }
});
test('exact public affine inversion preserves signed subnormal rounding in either range direction',()=>{
 for(const {bounds,expected} of examples){
  const ascending=bounds[0]<bounds[1],domain=ascending?bounds:bounds.slice().reverse();
  const scale=new LinearScale(domain,ascending?[0,4]:[4,0]);
  assert.deepEqual([0,1,2,3,4].map(v=>scale.invert(v)),expected);
 }
});
test('linear inclusive endpoints preserve the supplied negative zero; integral time inverse canonicalizes zero',()=>{
 for(const range of [[-0,1],[1,-0]]){
  const scale=new LinearScale([-0,1],range);
  assert.equal(scale.map(0),range[0]);assert.equal(scale.map(1),range[1]);
  assert.equal(scale.invert(range[0]),-0);assert.equal(scale.invert(range[1]),1);
 }
 for(const range of [[0,4],[4,0]]){
  const scale=new TimeScale([-1,0],range);
  assert.equal(scale.invert(2),0);
  assert.equal(scale.invert(range[1]),0);
 }
});
