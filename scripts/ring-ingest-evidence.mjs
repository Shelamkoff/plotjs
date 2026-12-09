import assert from 'node:assert/strict';

// Model the one initial row followed by repeated copies of a batch as
// a virtual sequence. Retain its last capacity rows without relying on
// either version's ColumnarData, RingBuffer or physical wrap arithmetic.
export function assertRepeatedIngestion(ring,{capacity,initial,batchLength,repetitions,expectedAt}){
 const total=1+batchLength*repetitions,length=Math.min(capacity,total),first=total-length;
 assert.equal(ring.capacity,capacity,'Ring capacity');
 assert.equal(ring.length,length,'Live FIFO length');
 const snapshot=ring.snapshot();
 assert.equal(snapshot.length,length,'Published FIFO length');
 for(let i=0;i<length;i++){
  const ordinal=first+i,point=ordinal===0?initial:expectedAt((ordinal-1)%batchLength);
  assert.equal(snapshot.xAt(i),point.x,'FIFO X at '+i);
  assert.equal(snapshot.yAt(i),point.y,'FIFO Y at '+i);
  assert.equal(snapshot.sizeAt(i),point.size,'FIFO size at '+i);
  assert.deepEqual(ring.at(i),point,'Live FIFO row at '+i);
 }
 assert.equal(ring.at(length),undefined,'Out-of-range live row');
 return snapshot;
}
