import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assembleDiskPath,prepareDiskPath,traceDisks} from '../dist/canvas-disk-path.js';

class TestPath {
 constructor(){this.commands=[];}
 moveTo(...args){this.commands.push(['moveTo',...args]);}
 arc(...args){this.commands.push(['arc',...args]);}
 addPath(path){this.commands.push(...path.commands);}
}
function mark(type,start,n){
 const stride=type==='circles'?3:2,c=new Float64Array(n*stride);
 for(let i=0;i<n;i++){
  const j=i*stride,k=start+i;
  c[j]=k*.0317;c[j+1]=Math.sin(k*.13)*100+200;
  if(stride===3)c[j+2]=Math.sqrt(1+k%30)*.57;
 }
 return {type,coordinates:c,color:'rgba(1,2,3,.4)',...(stride===2?{radius:2.3}:{})};
}
function oracle(m){
 const p=new TestPath(),c=m.coordinates,stride=m.type==='circles'?3:2;
 for(let i=0;i<c.length;i+=stride){
  const x=c[i],y=c[i+1],r=stride===3?c[i+2]:m.radius;
  p.moveTo(x+r,y);p.arc(x,y,r,0,2*Math.PI);
 }
 return p.commands;
}
test('native disk chunk concatenation preserves exact commands and reuses bounded blocks across FIFO shifts',()=>{
 for(const type of ['dots','circles']){
  const n=2049;
  let start=0,previous=prepareDiskPath(TestPath,mark(type,0,n));
  for(let i=0;i<60;i++){
   const batch=1+i%19;start+=batch;
   const m=mark(type,start,n),next=prepareDiskPath(TestPath,m,previous.blocks,{expired:batch,retained:n-batch});
   assert.deepEqual(next.path.commands,oracle(m));
   assert.deepEqual(assembleDiskPath(TestPath,next.blocks).commands,oracle(m));
   assert.equal(next.blocks.chunks.reduce((sum,c)=>sum+c.count,0),n);
   assert.ok(next.blocks.chunks.length<=Math.ceil(n/512)+1);
   const reused=next.blocks.chunks.filter(c=>previous.blocks.chunks.includes(c));
   assert.ok(reused.length>=previous.blocks.chunks.length-3);
   previous=next;
  }
 }
});
test('disk block fallback preserves the original native drawing for extreme coordinates and unsupported hosts',()=>{
 const m=mark('dots',0,1024);m.coordinates[100]=2**21;
 assert.equal(prepareDiskPath(TestPath,m),undefined);
 class NoAdd {moveTo(){} arc(){}}
 assert.equal(prepareDiskPath(NoAdd,mark('dots',0,1024)),undefined);
 for(const type of ['dots','circles']){
  const m=mark(type,0,20),p=new TestPath();traceDisks(p,m,3,7);
  assert.deepEqual(p.commands,oracle(m).slice(6,14));
 }
});
test('disk chunks do not retain expired native paths after a full replacement or repeated boundary changes',()=>{
 const n=1025,type='dots',first=prepareDiskPath(TestPath,mark(type,0,n));let p=first;
 for(let start=1;start<=1200;start++){
  p=prepareDiskPath(TestPath,mark(type,start,n),p.blocks,{expired:1,retained:n-1});
  assert.ok(p.blocks.chunks.length<=Math.ceil(n/512)+1);
 }
 assert.ok(p.blocks.chunks.every(c=>!first.blocks.chunks.includes(c)));
 assert.deepEqual(p.path.commands,oracle(mark(type,1200,n)));
});
