import test from 'node:test';
import assert from 'node:assert/strict';
import {selectUniqueDisks} from '../benchmarks/canvas-disk-dedup.mjs';
function mark(type,rows,radius=2){
 return {type,radius,coordinates:Float64Array.from(rows.flatMap(r=>type==='dots'?r.slice(0,2):r))};
}
function oracle(m){
 const stride=m.type==='dots'?2:3,c=m.coordinates,selected=[];
 for(let i=0;i<c.length/stride;i++){
  if(!selected.some(j=>Array.from({length:stride},(_,k)=>Object.is(c[i*stride+k],c[j*stride+k])).every(Boolean)))selected.push(i);
 }
 return selected.length===c.length/stride?undefined:selected;
}
test('experimental disk dedup selects stable exact tuples, never rounded or signed-zero matches',()=>{
 let seed=0x5ca7a9;
 const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
 const values=[-0,0,Number.MIN_VALUE,1,1+Number.EPSILON,-1,-1-Number.EPSILON,2**-1022,2**900];
 for(const type of ['dots','circles'])for(let t=0;t<100;t++){
  const rows=Array.from({length:32},()=>[values[Math.floor(random()*values.length)],values[Math.floor(random()*values.length)],Math.abs(values[Math.floor(random()*values.length)])]);
  const m=mark(type,Array.from({length:96},(_,i)=>i<32?rows[i]:rows[Math.floor(random()*rows.length)]));
  const expected=oracle(m),actual=selectUniqueDisks(m);
  assert.deepEqual(actual&&[...actual],expected);
 }
 const signed=mark('circles',[[0,0,1],[-0,0,1],[0,-0,1],[0,0,1+Number.EPSILON],[0,0,1],[-0,0,1]]);
 assert.deepEqual([...selectUniqueDisks(signed)],[0,1,2,3]);
});
test('experimental dedup abandons over-budget or invalid input without a partial result',()=>{
 const rows=Array.from({length:65},(_,i)=>[i,0,1]);
 assert.equal(selectUniqueDisks(mark('dots',rows),64),undefined);
 assert.equal(selectUniqueDisks(mark('circles',[[1,2,3],[1,2,3],[4,5,6]]),1),undefined);
 assert.deepEqual([...selectUniqueDisks(mark('circles',[[1,2,3],[1,2,3],[4,5,6]]),2)],[0,2]);
 assert.equal(selectUniqueDisks(mark('dots',[[1,2,3],[2,3,4]])),undefined);
 for(const bad of [[NaN,0,1],[1,Infinity,1],[1,2,-1],[Number.MAX_VALUE,0,Number.MAX_VALUE]]){
  assert.equal(selectUniqueDisks(mark('circles',[[0,0,1],[0,0,1],bad])),undefined);
 }
 assert.throws(()=>selectUniqueDisks(mark('dots',rows),16385),RangeError);
});

test('experimental disk selection uses first complete tuple at an exact unique-budget boundary',()=>{
 for(const type of ['dots','circles']){
  const rows=Array.from({length:64},(_,i)=>[i,1,2]);
  const input=mark(type,rows.flatMap(row=>[row,row]));
  assert.deepEqual(selectUniqueDisks(input,64),Uint32Array.from({length:64},(_,i)=>2*i));
  assert.equal(selectUniqueDisks(input,63),undefined);
  assert.deepEqual(input.coordinates,mark(type,rows.flatMap(row=>[row,row])).coordinates);
 }
 const signed=mark('circles',[[1,2,-0],[1,2,0],[1,2,-0],[1,2,0]]);
 assert.deepEqual(selectUniqueDisks(signed,2),Uint32Array.of(0,1));
 assert.equal(selectUniqueDisks(signed,1),undefined);
 for(const budget of [0,-1,.5,Infinity,16385])assert.throws(()=>selectUniqueDisks(signed,budget),{name:'RangeError',message:'Invalid unique disk budget'});
 assert.throws(()=>selectUniqueDisks({type:'rects',coordinates:new Float64Array()}),{name:'TypeError',message:'Expected disk mark'});
 assert.equal(selectUniqueDisks({type:'dots',radius:2,coordinates:Float64Array.of(1,2,3)}),undefined);
 assert.equal(selectUniqueDisks({type:'circles',coordinates:new Float64Array()}),undefined);
});
