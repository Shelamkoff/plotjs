import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer} from '../dist/index.js';
import {indexTargets,indexStream} from '../dist/hit.js';
import {arrayHits} from '../dist/hit-storage.js';

const M=Number.MAX_VALUE,EPS=Number.EPSILON;
const clipped={kind:'point',x:-M,y:-M};
const target=(geometry,i,ordinal=i)=>({geometry,source:{kind:'cartesian',seriesId:'a',pointIndex:i,point:{x:ordinal,y:0}}});
const transposePlot=p=>({x:p.y,y:p.x,width:p.height,height:p.width});
const transposeShape=g=>({...g,x:g.y,y:g.x,...(g.kind==='rect'?{width:g.height,height:g.width}:{})});
function check(n,g,p,x,y,tolerance){
  const count=n===2?17:4096;
  const items=Array.from({length:count},(_,i)=>target(i>=count-2?g:clipped,i));
  const range=arrayHits(items),source=new ColumnarData({x:Float64Array.from({length:count},(_,i)=>i),y:new Float64Array(count)});
  const scan=indexTargets(range,p,0),grid=indexTargets(range,p),stream=indexStream('scatter',source,range,p);
  assert.equal(stream.stream.n,n);
  assert.equal(stream.stream.spill.length,0,'test must exercise cell pruning, not spill');
  const expected={...items.at(-1),distance:tolerance};
  assert.deepEqual(scan.hitTest(x,y,tolerance),expected);
  for(const index of [grid,stream.index]){
    assert.deepEqual(index.hitTest(x,y,tolerance),expected);
    assert.equal(index.hitTest(x,y,tolerance*(1-2**-53)),undefined,'padding must not widen acceptance');
    assert.equal(index.hitTest(x,y,0),undefined);
    assert.deepEqual(index.hitTest(x,y,M),scan.hitTest(x,y,M));
  }
}
test('ordinary, packed and streaming grids retain rounded-distance ties across positive and negative cell boundaries',()=>{
  for(const exp of [-1020,-400,0,400,900])for(const n of [2,16])for(const sign of [-1,1]){
    const s=2**exp,gx=sign*(1+EPS)*s,x=sign*2**-53*s;
    const plot={x:sign>0?0:-2*s,y:0,width:sign>0?n*Math.abs(gx):n*s,height:n};
    const g={kind:'point',x:gx,y:.5};
    assert.equal(Math.hypot(x-gx,0),s);
    check(n,g,plot,x,.5,s);
    check(n,transposeShape(g),transposePlot(plot),.5,x,s);
  }
});
test('rectangle edge uses rounded tolerance admission without admitting a smaller tolerance',()=>{
  for(const n of [2,16]){
    const edge=1+EPS,x=EPS/2;
    const g={kind:'rect',x:edge,y:.5,width:.25,height:.25};
    const p={x:0,y:0,width:n*edge,height:n};
    check(n,g,p,x,.5,1);
    check(n,transposeShape(g),transposePlot(p),.5,x,1);
  }
});
test('filtered disk and full-sector gaps can cross more than one ULP of the tolerance window',()=>{
  for(const n of [2,16]){
    const radius=2**25,edge=1+2**-27,x=2**-28;
    const p={x:0,y:0,width:n*edge,height:n*(2*radius+1)};
    const disk={kind:'circle',x:radius+edge,y:0,radius};
    assert.equal(Math.hypot(x-disk.x,0)-radius,1);
    assert.ok(disk.x-radius>x+1+EPS);
    const sector={kind:'sector',x:disk.x,y:0,innerRadius:0,outerRadius:radius,startAngle:0,sweep:2*Math.PI};
    for(const g of [disk,sector]){
      check(n,g,p,x,0,1);
      check(n,transposeShape(g),transposePlot(p),0,x,1);
    }
  }
});
test('FIFO grid reuse preserves padded candidate admission, later ties and the previous index',()=>{
  const count=4096,radius=2**25,edge=1+2**-27,x=2**-28,p={x:0,y:0,width:16*edge,height:16*(2*radius+1)};
  const g={kind:'circle',x:radius+edge,y:0,radius};
  const ring=new RingBuffer(count);
  ring.appendMany(Array.from({length:count},(_,i)=>({x:i,y:0})));
  const range=offset=>arrayHits(Array.from({length:count},(_,i)=>target(i+offset>=count-2?g:clipped,i,i+offset)));
  const previousRange=range(0),previous=indexStream('scatter',ring.snapshot(),previousRange,p);
  const oldExpected={...previousRange.at(count-1),distance:1};
  assert.deepEqual(previous.index.hitTest(x,0,1),oldExpected);
  ring.append({x:count,y:0});
  const nextRange=range(1),next=indexStream('scatter',ring.snapshot(),nextRange,p,previous.stream);
  assert.equal(next.stream.base,1);
  const expected={...nextRange.at(count-1),distance:1};
  assert.deepEqual(next.index.hitTest(x,0,1),expected);
  assert.deepEqual(next.index.hitTest(x,0,1),indexTargets(nextRange,p,0).hitTest(x,0,1));
  assert.equal(next.index.hitTest(x,0,1-2**-53),undefined);
  assert.deepEqual(previous.index.hitTest(x,0,1),oldExpected);
});
