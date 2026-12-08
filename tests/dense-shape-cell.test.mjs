import assert from 'node:assert/strict';
import test from 'node:test';
import {ColumnarData,RingBuffer} from '../dist/index.js';
import {indexTargets,indexStream} from '../dist/hit.js';
import {arrayHits} from '../dist/hit-storage.js';
import {buildDenseCell,DENSE_CELL_MIN} from '../dist/hit-dense.js';
const M=Number.MAX_VALUE,EPS=Number.EPSILON,MIN=Number.MIN_VALUE;
const pad=t=>t===0?0:t*(1+2**-20)+MIN;
const plot={x:0,y:0,width:256,height:256};
const target=(g,i,offset=0)=>({geometry:g,source:{kind:'cartesian',seriesId:'a',pointIndex:i,point:{x:i+offset,y:0}}});
const cluster=(i,kind,large=false)=>{
 const x=200+(i%997)/100000,y=200+(i%991)/100000,w=(large?1:.00001)*(1+i%7),h=(large?1:.00001)*(1+i%13);
 const k=kind==='mixed'?['point','rect','circle'][i%3]:kind;
 return k==='point'?{kind:k,x,y}:k==='circle'?{kind:k,x,y,radius:w}:{kind:k,x,y,width:w,height:h};
};
function makeRange(count,kind,observe=()=>{},offset=0){
 const raw=arrayHits(Array.from({length:count},(_,i)=>target(cluster(i+offset,kind),i,offset)));
 return {...raw,geometryAt(i){observe(i);return raw.geometryAt(i);}};
}
test('outward-rounded dense bounds retain exact distances at rounded rectangle and circle edges',()=>{
 const count=DENSE_CELL_MIN,base=0x100000000-count,ids=Uint32Array.from({length:count},(_,i)=>base+i);
 for(const kind of ['rect','circle']){
  const gs=Array.from({length:count},(_,i)=>kind==='rect'?{kind,x:1,y:i,width:EPS/2,height:0}:{kind,x:1,y:i,radius:EPS/4});
  const tree=buildDenseCell(ids,0,count,base,{geometryAt:i=>gs[i]});
  assert.ok(tree);assert.equal(tree.pointOnly,false);
  const x=kind==='rect'?1+EPS:1-EPS/2,tolerance=kind==='rect'?EPS/2:EPS/4;
  let nearest=tolerance,best=-1;
  tree.visit(x,0,nearest,pad,ordinal=>{
   const i=ordinal-base;assert.ok(i>=0&&i<count);
   // Exact dyadic horizontal gap at row zero; all other rows
   // have a much larger vertical displacement.
   const d=i===0?tolerance:Math.abs(i);
   if(d<nearest||d===nearest&&i>best){nearest=d;best=i;}
   return nearest;
  });
  assert.equal(best,0);assert.equal(nearest,tolerance);
 }
});
test('overlapping disks are rejected before full construction; invalid and overflowing shapes fall back',()=>{
 const count=DENSE_CELL_MIN,ids=Uint32Array.from({length:count},(_,i)=>i);
 let reads=0;
 const reader={geometryAt:i=>{reads++;return cluster(i,'circle',true);}};
 assert.equal(buildDenseCell(ids,0,count,0,reader),undefined);
 assert.ok(reads<=16,'overlap admission must not scan the full bucket');
 for(const shape of [{kind:'circle',x:0,y:0,radius:-1},{kind:'rect',x:0,y:0,width:1,height:-1},{kind:'rect',x:M,y:0,width:M,height:1}]){
  assert.equal(buildDenseCell(ids,0,count,0,{geometryAt:i=>i===count/2?shape:cluster(i,'point')}),undefined);
 }
});
test('packed and stream refinements support disks, rectangles and mixed geometry with exact selection',()=>{
 const count=16384,q=[190,190,M];
 for(const kind of ['circle','rect','mixed'])for(const mode of ['ordinary','stream']){
  let reads=0;const range=makeRange(count,kind,()=>reads++),source=new ColumnarData({x:new Float64Array(count),y:new Float64Array(count)});
  const scan=indexTargets(range,plot,0),expected=scan.hitTest(...q);
  const index=mode==='ordinary'?indexTargets(range,plot):indexStream('scatter',source,range,plot).index;
  reads=0;assert.deepEqual(index.hitTest(...q),expected);assert.ok(reads>=count);
  reads=0;assert.deepEqual(index.hitTest(...q),expected);assert.ok(reads>=2*count);
  reads=0;assert.deepEqual(index.hitTest(...q),expected);assert.ok(reads<count/10,kind+' '+mode+' '+reads);
  for(const query of [[200,200,0],[200.005,200.005,1],[.25,.25,M],[201,201,M],[200,200,MIN]])assert.deepEqual(index.hitTest(...query),scan.hitTest(...query));
 }
});
test('refined overlapping cell memberships do not repeat geometry reads',()=>{
 const count=16384,q=[200,190,M];
 const items=Array.from({length:count},(_,i)=>target({kind:'rect',x:199.99,y:204+(i%997)/100000,width:.04,height:.00001},i));
 const raw=arrayHits(items),source=new ColumnarData({x:new Float64Array(count),y:new Float64Array(count)});
 const expected=indexTargets(raw,plot,0).hitTest(...q);
 for(const mode of ['ordinary','stream']){
  const reads=new Map();
  const range={...raw,geometryAt(i){reads.set(i,(reads.get(i)??0)+1);return raw.geometryAt(i);}};
  const index=mode==='ordinary'?indexTargets(range,plot):indexStream('scatter',source,range,plot).index;
  assert.deepEqual(index.hitTest(...q),expected);
  assert.deepEqual(index.hitTest(...q),expected);
  reads.clear();assert.deepEqual(index.hitTest(...q),expected);
  assert.ok(reads.size>0&&reads.size<count/10);
  assert.ok([...reads.values()].every(n=>n===1),mode+' repeated refined membership');
 }
});
test('dense extended shapes match scalar selection across binary64 scales',()=>{
 const count=4096;
 for(const exponent of [-1060,-1020,-400,0,400,900])for(const kind of ['circle','rect','mixed']){
  const scale=2**exponent,p={x:0,y:0,width:4096*scale,height:4096*scale};
  const items=Array.from({length:count},(_,i)=>{
   const x=(600+i%37)*scale,y=(600+i%53)*scale,k=kind==='mixed'?['point','rect','circle'][i%3]:kind;
   return target(k==='point'?{kind:k,x,y}:k==='circle'?{kind:k,x,y,radius:(1+i%3)*scale}:{kind:k,x,y,width:(1+i%3)*scale,height:(1+i%7)*scale},i);
  });
  const raw=arrayHits(items),source=new ColumnarData({x:new Float64Array(count),y:new Float64Array(count)});
  const scan=indexTargets(raw,p,0),indexes=[indexTargets(raw,p),indexStream('scatter',source,raw,p).index],far=[300*scale,300*scale,M];
  for(const index of indexes){
   assert.deepEqual(index.hitTest(...far),scan.hitTest(...far));
   assert.deepEqual(index.hitTest(...far),scan.hitTest(...far));
   for(const [x,y,t] of [far,[600*scale,600*scale,0],[637*scale,650*scale,scale],[650*scale,660*scale,10*scale]])assert.deepEqual(index.hitTest(x,y,t),scan.hitTest(x,y,t),kind+' '+exponent);
  }
 }
});
test('refined shape FIFO indices never carry stale membership trees into a new snapshot',()=>{
 const count=16384,q=[190,190,M],ring=new RingBuffer(count);
 ring.appendMany(Array.from({length:count},(_,i)=>({x:i,y:0})));
 const oldRange=makeRange(count,'mixed'),old=indexStream('scatter',ring.snapshot(),oldRange,plot),expected=indexTargets(oldRange,plot,0).hitTest(...q);
 old.index.hitTest(...q);old.index.hitTest(...q);assert.deepEqual(old.index.hitTest(...q),expected);
 ring.append({x:count,y:0});
 let reads=0;const range=makeRange(count,'mixed',()=>reads++,1),next=indexStream('scatter',ring.snapshot(),range,plot,old.stream),current=indexTargets(range,plot,0).hitTest(...q);
 assert.equal(next.stream.base,1);reads=0;assert.deepEqual(next.index.hitTest(...q),current);assert.ok(reads>=count);
 next.index.hitTest(...q);reads=0;assert.deepEqual(next.index.hitTest(...q),current);assert.ok(reads<count/10);
 assert.deepEqual(old.index.hitTest(...q),expected);
});
