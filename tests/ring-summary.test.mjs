import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RingBuffer,ColumnarData,buildScene} from '../dist/index.js';
import {columnarSummary,visitRuns} from '../dist/data.js';

const columns=rows=>new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN),size:Float64Array.from(rows,p=>p.size??NaN)});
// Independent reference over the actual logical rows. Math.min/max
// choose the numeric extrema; find the first equal source value to
// recover the documented linear-domain sign of zero independently of
// the shared production accumulator used by both scan and merge.
function axisReference(values){
  if(!values.length)return undefined;
  const lo=values.reduce((a,b)=>Math.min(a,b),Infinity),hi=values.reduce((a,b)=>Math.max(a,b),-Infinity);
  return {bounds:[values.find(v=>v===lo),values.find(v=>v===hi)],integral:values.every(Number.isInteger),negativeZero:values.some(v=>Object.is(v,-0)),positiveZero:values.some(v=>Object.is(v,0))};
}
function referenceRuns(rows){
  const groups=[];
  for(const [i,p] of rows.entries())if(p.y!==null){
    const last=groups.at(-1);
    if(last&&last.at(-1)===i-1)last.push(i);else groups.push([i]);
  }
  return groups.map(ids=>({start:ids[0],end:ids.at(-1)+1,ascending:ids.every((id,i)=>i===0||rows[id].x>=rows[ids[i-1]].x)}));
}
function compare(snapshot,rows){
  const actual=columnarSummary(snapshot),runs=referenceRuns(rows);
  assert.deepEqual(actual.x,axisReference(rows.map(p=>p.x)));
  assert.deepEqual(actual.y,axisReference(rows.flatMap(p=>p.y===null?[]:[p.y])));
  assert.equal(actual.visibleCount,rows.filter(p=>p.y!==null).length);
  assert.ok(Object.isFrozen(actual));
  for(const axis of [actual.x,actual.y])if(axis){assert.ok(Object.isFrozen(axis));assert.ok(Object.isFrozen(axis.bounds));}
  // Ring-local run limits may intentionally discard the metadata. Check
  // the complete traversal and rejection order in either representation.
  if(actual.runs!==undefined){
    assert.deepEqual(actual.runs,runs);
    assert.ok(Object.isFrozen(actual.runs));assert.ok(actual.runs.every(Object.isFrozen));
  }
  const visited=[];visitRuns(snapshot,false,(start,end)=>visited.push([start,end]));
  assert.deepEqual(visited,runs.map(({start,end})=>[start,end]));
  const checked=[],bad=runs.findIndex(run=>!run.ascending);
  const walk=()=>visitRuns(snapshot,true,(start,end,ascending)=>checked.push([start,end,ascending]));
  if(bad<0)walk();else assert.throws(walk,{name:'RangeError',message:'Area requires nondecreasing X order within a segment'});
  assert.deepEqual(checked,(bad<0?runs:runs.slice(0,bad)).map(({start,end})=>[start,end,true]));
}
const row=i=>({x:i,y:i%997===0?null:i%47-23});
test('ring publishes a ready summary, without rereading the whole snapshot',()=>{
  const b=new RingBuffer(100_000);b.appendMany(Array.from({length:100_000},(_,i)=>row(i)));b.snapshot();
  b.appendMany(Array.from({length:31},(_,i)=>row(100_000+i)));
  const snapshot=b.snapshot(),oldX=ColumnarData.prototype.xAt,oldY=ColumnarData.prototype.yAt;
  let calls=0;
  try{
    ColumnarData.prototype.xAt=function(i){calls++;return oldX.call(this,i);};
    ColumnarData.prototype.yAt=function(i){calls++;return oldY.call(this,i);};
    const summary=columnarSummary(snapshot);assert.deepEqual(summary.x.bounds,[31,100030]);assert.deepEqual(summary.y.bounds,[-23,23]);
    assert.equal(calls,0,'snapshot metadata must already be published');
  }finally{ColumnarData.prototype.xAt=oldX;ColumnarData.prototype.yAt=oldY;}
});
test('physical block boundaries, wrap, partial blocks, clear and oversized writes preserve summaries',()=>{
  for(const snapshotStorage of ['contiguous','segmented'])for(const cap of [1,17,1024,1025,2049,4099]){
    const b=new RingBuffer(cap,{snapshotStorage});let rows=[];
    for(const n of [0,Math.floor(cap/2),cap,31,1024,cap+1,0,3]){
      const batch=Array.from({length:n},(_,i)=>({x:i%19===0?-0:i%23===0?0:i%100===0?-100:i,y:i%997===0?null:i%53===0?-0:i%31===0?0:i-50}));
      b.appendMany(batch);rows=rows.concat(batch).slice(-cap);compare(b.snapshot(),rows);
    }
    const saved=b.snapshot(),retained=rows.slice();b.clear();compare(b.snapshot(),[]);b.append({x:-0,y:-0});compare(b.snapshot(),[{x:-0,y:-0}]);compare(saved,retained);
  }
});
test('merged runs retain cross-block descending comparisons and gaps across wrap',()=>{
  const n=4099,b=new RingBuffer(n),rows=Array.from({length:n},(_,x)=>({x,y:1}));rows[1024].x=-1;rows[2047].y=null;rows[2048].y=null;rows[3071].y=null;
  b.appendMany(rows);compare(b.snapshot(),rows);
  assert.throws(()=>buildScene({width:400,height:300,series:[{id:'a',kind:'area',data:b.snapshot()}]}),/nondecreasing/);
  const extra=Array.from({length:1100},(_,i)=>({x:n+i,y:i===0?null:1}));b.appendMany(extra);compare(b.snapshot(),rows.concat(extra).slice(-n));
});
test('fallback on highly fragmented blocks preserves axes, missing runs and Area validation',()=>{
  const rows=Array.from({length:35003},(_,i)=>({x:i,y:i%2?null:i%5}));const b=new RingBuffer(rows.length);b.appendMany(rows);compare(b.snapshot(),rows);
  const spec={width:500,height:300,hitTesting:true,xAxis:{viewport:[15,30]},series:[{id:'a',kind:'area',viewportCulling:true,data:rows}]};
  assert.deepEqual(buildScene({...spec,series:[{...spec.series[0],data:b.snapshot()}]}),buildScene(spec));
});
test('seeded mutations preserve cached metadata, signed zeros, validity, and immutable old snapshots',()=>{
  let seed=1059;const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
  for(const snapshotStorage of ['contiguous','segmented'])for(const cap of [7,1027,3127]){
    const b=new RingBuffer(cap,{snapshotStorage});let rows=[];const saved=[];
    for(let i=0;i<200;i++){
      if(rand()<.025){b.clear();rows=[];}
      else{
        const n=Math.floor(rand()*100),batch=Array.from({length:n},()=>({x:[-0,0,-Number.MAX_VALUE,Number.MIN_VALUE,Math.floor(rand()*100)-50][Math.floor(rand()*5)],y:rand()<.04?null:rand()<.15?-0:rand()<.15?0:Math.floor(rand()*100)-50+(rand()<.1?.5:0)}));
        if(i%3===0)b.appendMany(columns(batch));else b.appendMany(batch);rows=rows.concat(batch).slice(-cap);
      }
      const s=b.snapshot();compare(s,rows);
      if(i%50===0)saved.push([s,rows.slice()]);
      if(i%17===0){assert.throws(()=>b.appendMany([{x:1,y:2},{x:NaN,y:0}]),RangeError);assert.equal(b.snapshot(),s);}
    }
    for(const [s,r] of saved)compare(s,r);
  }
});
test('global run limit triggers fallback even when individual blocks fit',()=>{
  const n=700_001,ring=new RingBuffer(n),x=Float64Array.from({length:n},(_,i)=>i),y=Float64Array.from({length:n},(_,i)=>i%40===0?NaN:1);
  ring.appendMany(new ColumnarData({x,y}));const s=ring.snapshot(),summary=columnarSummary(s);
  assert.equal(summary.runs,undefined);assert.deepEqual(summary.x.bounds,[0,n-1]);assert.deepEqual(summary.y.bounds,[1,1]);
  let count=0;visitRuns(s,true,(start,end)=>{assert.equal(start,count*40+1);assert.equal(end,(count+1)*40);count++;});assert.equal(count,17500);
});
test('zero signs and interior invalid axis values are removed precisely on eviction',()=>{
  const n=1025,ring=new RingBuffer(n);ring.appendMany([{x:-0,y:-0},{x:0,y:0},{x:.5,y:.5},...Array.from({length:n-3},()=>({x:0,y:0}))]);
  const spec=data=>({width:400,height:300,xAxis:{scale:'time'},yAxis:{scale:'time'},series:[{id:'a',kind:'line',data}]});
  const before=ring.snapshot();assert.equal(columnarSummary(before).x.integral,false);assert.throws(()=>buildScene(spec(before)),RangeError);
  ring.append({x:0,y:0});assert.ok(Object.is(columnarSummary(ring.snapshot()).x.bounds[0],0));
  ring.appendMany([{x:0,y:0},{x:0,y:0}]);const after=ring.snapshot(),metadata=columnarSummary(after);
  assert.deepEqual(metadata.x,{bounds:[0,0],integral:true,negativeZero:false,positiveZero:true});assert.deepEqual(metadata.y,metadata.x);assert.doesNotThrow(()=>buildScene(spec(after)));assert.throws(()=>buildScene(spec(before)),RangeError);
});

// Distinguish the strict first-zero linear extent from the signed-zero
// extrema of integral time axes, even when the summary was warmed by
// a different scale or a missing-Y row supplies the X endpoint.
test('warm summaries preserve the first zero sign for linear domains and both signs for time domains',()=>{
  const cases=[
    [[{x:0,y:0},{x:-0,y:-0},{x:8,y:4}], [0,8],[0,4],[-0,8],[-0,4]],
    [[{x:-0,y:-0},{x:0,y:0},{x:8,y:4}], [-0,8],[-0,4],[-0,8],[-0,4]],
    [[{x:-8,y:-4},{x:-0,y:-0},{x:0,y:0}], [-8,-0],[-4,-0],[-8,0],[-4,0]],
    [[{x:-8,y:-4},{x:0,y:0},{x:-0,y:-0}], [-8,0],[-4,0],[-8,0],[-4,0]],
    [[{x:-0,y:null},{x:0,y:1},{x:8,y:4}], [-0,8],[1,4],[-0,8],[1,4]]
  ];
  let checked=0;
  for(const [rows,lx,ly,tx,ty] of cases){
    const cold=columns(rows),warm=columns(rows);compare(warm,rows);
    const sources=[rows,cold,warm];
    for(const snapshotStorage of ['contiguous','segmented']){
      const ring=new RingBuffer(rows.length,{snapshotStorage});ring.append({x:99,y:99});ring.appendMany(rows);
      const snapshot=ring.snapshot();compare(snapshot,rows);sources.push(snapshot);
    }
    for(const data of sources)for(const orientation of ['vertical','horizontal']){
      for(const [scale,x,y] of [['linear',lx,ly],['time',tx,ty],['linear',lx,ly]]){
        const scene=buildScene({width:400,height:300,orientation,xAxis:{scale},yAxis:{scale},series:[{id:'a',kind:'line',data}]});
        assert.deepEqual(scene.navigation.x.fullDomain,x);assert.deepEqual(scene.navigation.yAxes[0].fullDomain,y);checked++;
      }
    }
  }
  assert.equal(checked,150);
});
