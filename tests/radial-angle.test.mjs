import {test} from 'node:test';
import assert from 'node:assert/strict';
import {TAU,sectorRay,sectorPoint} from '../dist/radial-angle.js';

test('encoded cardinal rays and explicit points agree across the binary64 turn seam',()=>{
 const expected=[[1,0],[0,1],[-1,0],[0,-1]];
 // TAU is the binary64 encoding of 2*pi, not an independently
 // varying period supplied by the module under test.
 assert.equal(TAU,6.283185307179586);
 const translated=[[19,-7],[3,9],[-13,-7],[3,-23]];
 for(const offset of [0,TAU]){
  for(let i=0;i<4;i++){
   const a=offset+i*Math.PI/2,[u,v]=expected[i];
   assert.deepEqual(sectorRay(a),expected[i]);
   assert.deepEqual(sectorPoint(0,0,2**53,a),[u*2**53,v*2**53]);
   assert.deepEqual(sectorPoint(3,-7,16,a),translated[i]);
  }
 }
 assert.deepEqual(sectorRay(-0),[1,0]);
 assert.deepEqual(sectorRay(2*TAU),[1,0]);
 for(const a of [.13,1.3,5.3,TAU+.13,TAU+1.3,TAU+5.3]){
  const reduced=a%TAU;
  assert.deepEqual(sectorRay(a),[Math.cos(reduced),Math.sin(reduced)]);
  assert.deepEqual(sectorPoint(3,-7,11,a),[3+11*Math.cos(reduced),-7+11*Math.sin(reduced)]);
 }
});
