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
  for(const index of [scan,grid,stream.index]){
    assert.deepEqual(index.hitTest(x,y,tolerance),expected);
    assert.equal(index.hitTest(x,y,tolerance*(1-2**-53)),undefined,'padding must not widen acceptance');
    assert.equal(index.hitTest(x,y,0),undefined);
    assert.deepEqual(index.hitTest(x,y,M),expected);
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
  const oldExpected={...target(g,count-1,count-1),distance:1};
  assert.deepEqual(indexTargets(previousRange,p,0).hitTest(x,0,1),oldExpected);
  assert.deepEqual(previous.index.hitTest(x,0,1),oldExpected);
  ring.append({x:count,y:0});
  const nextRange=range(1),next=indexStream('scatter',ring.snapshot(),nextRange,p,previous.stream);
  assert.equal(next.stream.base,1);
  const expected={...target(g,count-1,count),distance:1};
  assert.deepEqual(next.index.hitTest(x,0,1),expected);
  assert.deepEqual(indexTargets(nextRange,p,0).hitTest(x,0,1),expected);
  assert.equal(next.index.hitTest(x,0,1-2**-53),undefined);
  assert.deepEqual(previous.index.hitTest(x,0,1),oldExpected);
});

test('improved incumbent narrows dense ordinary, packed and streaming query windows',()=>{
  for(const side of [8,64,256]){
    const count=side*side,p={x:0,y:0,width:side,height:side};
    const items=Array.from({length:count},(_,i)=>target({kind:'point',x:i%side+.5,y:Math.floor(i/side)+.5},i));
    const source=new ColumnarData({x:Float64Array.from({length:count},(_,i)=>i),y:new Float64Array(count)});
    const original=arrayHits(items);let reads=0;
    const range={...original,geometryAt(i){reads++;return original.geometryAt(i);}};
    const scan=indexTargets(original,p,0);
    // The unique closest point is (.5,.5), a quarter pixel away on
    // both axes. No production distance or index supplies this oracle.
    const expected={...target({kind:'point',x:.5,y:.5},0),distance:Math.SQRT2/4};
    assert.deepEqual(scan.hitTest(.25,.25,M),expected);
    const indexes=[indexTargets(range,p),indexStream('scatter',source,range,p).index];
    for(const index of indexes){
      reads=0;
      assert.deepEqual(index.hitTest(.25,.25,M),expected);
      assert.ok(reads<=16,'must not scan distant cells after a positive incumbent: '+reads);
      assert.deepEqual(index.hitTest(.25,.25,.1),undefined);
    }
  }
});
test('narrowed incumbent window retains later rounded ties in other cells',()=>{
  for(const n of [2,16]){
    const count=n===2?17:4096;
    const radius=2**25,edge=1+2**-27,x=2**-28;
    const p={x:0,y:0,width:n*edge,height:n*(2*radius+1)};
    const disk={kind:'circle',x:radius+edge,y:0,radius};
    const sector={kind:'sector',x:disk.x,y:0,innerRadius:0,outerRadius:radius,startAngle:0,sweep:2*Math.PI};
    const cases=[
      [p,x,0,disk],[p,x,0,sector],
      [{x:0,y:0,width:n*(1+EPS),height:n*4},EPS/2,1,{kind:'point',x:1+EPS,y:1}],
      [{x:0,y:0,width:n*(1+EPS),height:n*4},EPS/2,1,{kind:'rect',x:1+EPS,y:.75,width:.25,height:.5}]
    ];
    for(const [plot,qx,qy,g] of cases){
      const center={kind:'point',x:qx,y:qy+1};
      const items=Array.from({length:count},(_,i)=>target(i===count-1?g:i===count-2?center:clipped,i));
      const range=arrayHits(items),source=new ColumnarData({x:Float64Array.from({length:count},(_,i)=>i),y:new Float64Array(count)});
      const expected={...items.at(-1),distance:1};
      assert.deepEqual(indexTargets(range,plot,0).hitTest(qx,qy,2),expected);
      const stream=indexStream('scatter',source,range,plot);
      assert.equal(stream.stream.spill.length,0);
      for(const index of [indexTargets(range,plot),stream.index]){
        assert.deepEqual(index.hitTest(qx,qy,2),expected);
        assert.deepEqual(index.hitTest(qx,qy,M),expected);
      }
    }
  }
});
test('FIFO reuse narrows the improved window without changing the prior index',()=>{
  const count=4096,side=64,p={x:0,y:0,width:side,height:side},ring=new RingBuffer(count);
  ring.appendMany(Array.from({length:count},(_,i)=>({x:i,y:0})));
  const range=offset=>arrayHits(Array.from({length:count},(_,i)=>{
    const ordinal=i+offset;
    return target({kind:'point',x:ordinal%side+.5,y:Math.floor(ordinal/side)%side+.5},i,ordinal);
  }));
  const oldRange=range(0),old=indexStream('scatter',ring.snapshot(),oldRange,p);
  const geometry={kind:'point',x:.5,y:.5},distance=Math.SQRT2/4;
  const oldHit={...target(geometry,0,0),distance};
  assert.deepEqual(old.index.hitTest(.25,.25,M),oldHit);
  assert.deepEqual(indexTargets(oldRange,p,0).hitTest(.25,.25,M),oldHit);
  ring.append({x:count,y:0});
  const current=range(1),next=indexStream('scatter',ring.snapshot(),current,p,old.stream);
  assert.equal(next.stream.base,1);
  // The new last row wraps to the same coordinates, but its source
  // ordinal and window-relative pointIndex must both be updated.
  const expected={...target(geometry,count-1,count),distance};
  for(const index of [next.index,indexTargets(current,p,0)]){
    assert.deepEqual(index.hitTest(.25,.25,M),expected);
    assert.deepEqual(index.hitTest(.25,.25,distance),expected);
    assert.equal(index.hitTest(.25,.25,distance*(1-2**-52)),undefined);
  }
  assert.deepEqual(old.index.hitTest(.25,.25,M),oldHit);
  assert.deepEqual(old.index.hitTest(.25,.25,distance),oldHit);
});

function traceDedup(index,q){
  const original=globalThis.Uint32Array,add=Set.prototype.add;
  let allocated=0,entries=0,result;
  globalThis.Uint32Array=new Proxy(original,{construct(target,args){allocated++;return Reflect.construct(target,args,target);}});
  Set.prototype.add=function(value){entries++;return add.call(this,value);};
  try{result=index.hitTest(...q);}
  finally{globalThis.Uint32Array=original;Set.prototype.add=add;}
  return {result,allocated,entries};
}
test('single-cell membership certificates avoid query deduplication storage even for wide windows',()=>{
  const plot={x:0,y:0,width:128,height:128},q=[0,0,M];
  for(const count of [64,4096])for(const kind of ['point','circle','rect']){
    const n=Math.ceil(Math.sqrt(count/16)),step=128/n;
    const items=Array.from({length:count},(_,i)=>{
      const x=(i%n+.5)*step,y=(Math.floor(i/n)%n+.5)*step;
      return target(kind==='point'?{kind,x,y}:kind==='circle'?{kind,x,y,radius:.25}:{kind,x,y,width:.25,height:.25},i);
    });
    const range=arrayHits(items),source=new ColumnarData({x:Float64Array.from({length:count},(_,i)=>i),y:new Float64Array(count)});
    // Every n*n rows repeat the same grid. The last occurrence of
    // its nearest cell center wins; rectangles extend away from (0,0).
    const x=step/2,y=step/2,winner=count-n*n;
    const geometry=kind==='point'?{kind,x,y}:kind==='circle'?{kind,x,y,radius:.25}:{kind,x,y,width:.25,height:.25};
    const distance=Math.hypot(x,y)-(kind==='circle'?.25:0);
    const expected={...target(geometry,winner),distance};
    assert.deepEqual(indexTargets(range,plot,0).hitTest(...q),expected);
    const stream=indexStream('scatter',source,range,plot);
    assert.equal(stream.stream.hasMultiCell,false);
    for(const index of [indexTargets(range,plot),stream.index]){
      const {result,allocated,entries}=traceDedup(index,q);
      assert.deepEqual(result,expected);
      assert.equal(allocated,0,'no full-length stamp array');
      assert.equal(entries,0,'no per-query seen entries');
    }
  }
  // Spill is exclusive, not a repeated cell membership.
  const count=4096,items=Array.from({length:count},(_,i)=>target(i===count-1?{kind:'circle',x:64,y:64,radius:1000}:clipped,i));
  const range=arrayHits(items),source=new ColumnarData({x:new Float64Array(count),y:new Float64Array(count)});
  const stream=indexStream('scatter',source,range,plot);
  assert.equal(stream.stream.spill.length,1);assert.equal(stream.stream.hasMultiCell,false);
  for(const index of [indexTargets(range,plot),stream.index]){
    const {result,allocated,entries}=traceDedup(index,q);
    assert.deepEqual(result,{...target({kind:'circle',x:64,y:64,radius:1000},count-1),distance:0});
    assert.equal(allocated+entries,0);
  }
});
test('cold grids still deduplicate a genuine multi-cell candidate exactly once',()=>{
  const plot={x:0,y:0,width:128,height:128},q=[0,0,M],disk={kind:'circle',x:64,y:64,radius:3};
  for(const count of [64,4096]){
    const items=Array.from({length:count},(_,i)=>target(i===count-1?disk:clipped,i));
    const original=arrayHits(items),source=new ColumnarData({x:new Float64Array(count),y:new Float64Array(count)});
    let reads=0;
    const range={...original,geometryAt(i){reads++;return original.geometryAt(i);}};
    const expected={...target(disk,count-1),distance:Math.hypot(64,64)-3};
    assert.deepEqual(indexTargets(original,plot,0).hitTest(...q),expected);
    const stream=indexStream('scatter',source,range,plot);
    assert.equal(stream.stream.hasMultiCell,true);assert.equal(stream.stream.spill.length,0);
    for(const index of [indexTargets(range,plot),stream.index]){
      reads=0;assert.deepEqual(index.hitTest(...q),expected);assert.equal(reads,1);
    }
  }
});
test('FIFO appended coverage upgrades the single-cell certificate without modifying the old grid',()=>{
  const count=4096,plot={x:0,y:0,width:128,height:128},q=[0,0,M],disk={kind:'circle',x:64,y:64,radius:3};
  const ring=new RingBuffer(count);
  ring.appendMany(Array.from({length:count},(_,i)=>({x:i,y:0})));
  const oldRange=arrayHits(Array.from({length:count},(_,i)=>target(clipped,i,i)));
  const old=indexStream('scatter',ring.snapshot(),oldRange,plot);
  assert.equal(old.stream.hasMultiCell,false);
  ring.append({x:count,y:0});
  const original=arrayHits(Array.from({length:count},(_,i)=>target(i===count-1?disk:clipped,i,i+1)));
  let reads=0;
  const range={...original,geometryAt(i){reads++;return original.geometryAt(i);}};
  const next=indexStream('scatter',ring.snapshot(),range,plot,old.stream);
  assert.equal(next.stream.base,1);assert.equal(next.stream.hasMultiCell,true);assert.equal(old.stream.hasMultiCell,false);
  const expected={...target(disk,count-1,count),distance:Math.hypot(64,64)-3};
  assert.deepEqual(indexTargets(original,plot,0).hitTest(...q),expected);
  reads=0;assert.deepEqual(next.index.hitTest(...q),expected);
  assert.equal(reads,1);assert.equal(old.index.hitTest(...q),undefined);
  // A true certificate remains conservative until a cold rebuild.
  const rebuilt=indexStream('scatter',ring.snapshot(),oldRange,plot);
  assert.equal(rebuilt.stream.hasMultiCell,false);
});
test('FIFO contour singleton coverage upgrades the certificate at the retained boundary',()=>{
  const count=4096,plot={x:0,y:0,width:128,height:128},q=[0,0,M];
  const point={kind:'point',x:64,y:64},disk={kind:'circle',x:64,y:64,radius:3};
  const ring=new RingBuffer(count);
  ring.appendMany(Array.from({length:count},(_,i)=>({x:i,y:i===2?null:0})));
  function records(data,offset){
    const hits=[];
    for(let i=0;i<data.length;i++){
      if(data.yAt(i)===null)continue;
      const ordinal=i+offset,g=ordinal===1&&offset===1?disk:ordinal<=1?point:clipped;
      hits.push(target(g,i,ordinal));
    }
    return arrayHits(hits);
  }
  const oldSource=ring.snapshot(),oldRange=records(oldSource,0),old=indexStream('line',oldSource,oldRange,plot);
  assert.equal(old.stream.hasMultiCell,false);
  ring.append({x:count,y:0});
  const source=ring.snapshot(),original=records(source,1);let reads=0;
  const range={...original,geometryAt(i){reads++;return original.geometryAt(i);}};
  const next=indexStream('line',source,range,plot,old.stream);
  assert.equal(next.stream.base,1);assert.equal(next.stream.hasMultiCell,true);assert.equal(old.stream.hasMultiCell,false);
  const oldExpected={...target(point,1,1),distance:Math.hypot(64,64)};
  const expected={...target(disk,0,1),distance:Math.hypot(64,64)-3};
  assert.deepEqual(indexTargets(original,plot,0).hitTest(...q),expected);
  reads=0;assert.deepEqual(next.index.hitTest(...q),expected);assert.equal(reads,1);
  assert.deepEqual(old.index.hitTest(...q),oldExpected);
  assert.deepEqual(indexTargets(oldRange,plot,0).hitTest(...q),oldExpected);
});
