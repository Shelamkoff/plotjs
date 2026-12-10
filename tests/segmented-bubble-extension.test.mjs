import test from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,createRegistry,buildScene,createChartEngine,createHitIndex} from '../dist/index.js';
import {tryExtendBubble} from '../dist/stream-geometry.js';
import {BubbleHitRange} from '../dist/hit-storage.js';
import {RowMask,collectRowSelection,compactRowSelection} from '../dist/row-mask.js';
function withoutScalar(fn){
 const original={};
 try{
  for(const name of ['xAt','yAt','sizeAt','at']){
   original[name]=ColumnarData.prototype[name];
   ColumnarData.prototype[name]=()=>{throw Error('Unexpected scalar Bubble read: '+name);};
  }
  return fn();
 }finally{for(const name of Object.keys(original))ColumnarData.prototype[name]=original[name];}
}
test('ordered suffix producers validate bounds and order and cannot mutate completed selections',()=>{
 for(const rows of [[0,31,32,63,255,256,1023],Array.from({length:1025},(_,i)=>i).filter(i=>i%3!==0)]){
  const n=1025,selection=collectRowSelection(n,rows.length,add=>rows.forEach(add));
  for(const offset of [0,1,31,32,255,1025]){
   const retained=n-offset,length=retained+73,tail=[retained,retained+31,retained+72];
   const expected=rows.filter(i=>i>=offset).map(i=>i-offset).concat(tail);
   let sink;
   const next=compactRowSelection(selection.advanceSelected(offset,retained,length,add=>{sink=add;tail.forEach(add);}));
   assert.equal(next.count,expected.length);
   for(let i=0;i<expected.length;i++)assert.equal(next.rowAt(i),expected[i]);
   for(let i=0;i<rows.length;i++)assert.equal(selection.rowAt(i),rows[i]);
   assert.throws(()=>sink(retained+1),/closed/);
   for(const invalid of [[-1],[retained-1],[length],[retained,retained],[retained+1,retained],[NaN],[retained+.5]]){
    assert.throws(()=>selection.advanceSelected(offset,retained,length,add=>invalid.forEach(add)),/ordered/);
   }
   const stop=Error('stop');let failedSink;
   assert.throws(()=>selection.advanceSelected(offset,retained,length,add=>{failedSink=add;add(retained);throw stop;}),e=>e===stop);
   assert.throws(()=>failedSink(retained+1),/closed/);
  }
 }
});
// The fixture admits only MAX_VALUE observations: their radius is the
// configured radius exactly. MIN_VALUE sizes underflow to zero even
// before reaching the smallest representable final radius. Missing
// observations and both signs of zero never produce a disk.
const positive=p=>p.y!==null&&p.size===Number.MAX_VALUE;
function coords(rows,radius,horizontal){
 return Float64Array.from(rows.flatMap(p=>positive(p)?[horizontal?p.y:p.x,horizontal?p.x:p.y,radius]:[]));
}
test('segmented Bubble FIFO count, compact hit selection and projection bypass scalar reads',()=>{
 const n=4099,domain=Number.MAX_VALUE,radius=1e-100;
 for(const pattern of ['dense','sparse'])for(const horizontal of [false,true])for(const hitTesting of [false,true]){
  const row=i=>({x:i,y:i%19===0?null:i%31,size:i%19===0?-1:i%5===0?-0:pattern==='dense'&&i%3===0||i%997===3?domain:Number.MIN_VALUE});
  const ring=new RingBuffer(n,{snapshotStorage:'segmented'});
  let rows=Array.from({length:n},(_,i)=>row(i));ring.appendMany(rows);let source=ring.snapshot(),cursor=n;
  let mark={type:'circles',coordinates:coords(rows,radius,horizontal),color:'red'};
  const context={x:{map:x=>x},y:{map:y=>y},style:{radius,fill:'red'},hitTesting};
  const indices=rows.flatMap((p,i)=>positive(p)?[i]:[]);
  let hits=hitTesting?new BubbleHitRange(source,'a',mark,collectRowSelection(n,indices.length,add=>indices.forEach(add))):undefined;
  if(hits)assert.equal(hits.mask instanceof RowMask,pattern==='dense');
  for(const batch of [1,31,1019,17,991]){
   const added=Array.from({length:batch},(_,i)=>row(cursor+i));cursor+=batch;ring.appendMany(added);
   const data=ring.snapshot(),expected=rows.concat(added).slice(-n),saved=mark.coordinates.slice(),old={key:[source],markStart:0,markEnd:1,hitStart:0,hitEnd:hits?.length??0};
   const next=withoutScalar(()=>tryExtendBubble(data,[data],old,{marks:[mark]},context,horizontal,domain,hits,'a'));
   assert.ok(next,pattern+' '+horizontal+' '+hitTesting+' '+batch);assert.deepEqual(next.mark.coordinates,coords(expected,radius,horizontal));
   assert.deepEqual(mark.coordinates,saved);
   if(hitTesting){
    const selected=expected.flatMap((p,i)=>positive(p)?[i]:[]);
    assert.equal(next.hits.length,selected.length);
    for(let i=0;i<selected.length;i++)assert.equal(next.hits.rowAt(i),selected[i]);
   }else assert.equal(next.hits,undefined);
   source=data;rows=expected;mark=next.mark;hits=next.hits;
  }
  // Existing large-churn admission must still decline incremental reuse.
  ring.appendMany(Array.from({length:1030},(_,i)=>row(cursor+i)));
  const data=ring.snapshot(),old={key:[source],markStart:0,markEnd:1,hitStart:0,hitEnd:hits?.length??0};
  assert.equal(tryExtendBubble(data,[data],old,{marks:[mark]},context,horizontal,domain,hits,'a'),undefined);
 }
});
test('segmented Bubble engine preserves literal geometry, old hits, rejection and sparse/dense/sparse transitions',()=>{
 const n=2051,domain=Number.MAX_VALUE,radius=1e-100,style={radius,fill:'red'};
 let checked=0;
 for(const orientation of ['vertical','horizontal'])for(const hitTesting of [false,true]){
  const ring=new RingBuffer(n,{snapshotStorage:'segmented'});
  let rows=Array.from({length:n},(_,i)=>({x:i%100,y:i%7?i%31:null,size:i%251===0?domain:Number.MIN_VALUE}));
  ring.appendMany(rows);
  const cfg=data=>({width:192,height:192,insets:{left:32,right:32,top:32,bottom:32},
   xAxis:{domain:[0,128],viewport:[0,128]},yAxis:{domain:[0,32],viewport:[0,32]},
   orientation,hitTesting,series:[{id:'a',kind:'bubble',sizeDomainMax:domain,style,data}]});
  function expected(input){
   return input.flatMap((point,pointIndex)=>{
    if(!positive(point))return [];
    const x=orientation==='horizontal'?32+4*point.y:32+point.x;
    const y=orientation==='horizontal'?32+point.x:160-4*point.y;
    return [{source:{kind:'cartesian',seriesId:'a',pointIndex,point},geometry:{kind:'circle',x,y,radius}}];
   });
  }
  function verify(scene,index,input){
   const hits=expected(input);
   assert.deepEqual(scene.plot,{x:32,y:32,width:128,height:128});
   assert.deepEqual(scene.marks,hits.length?[{type:'circles',color:'red',coordinates:Float64Array.from(hits.flatMap(({geometry:g})=>[g.x,g.y,g.radius]))}]:[]);
   assert.deepEqual(scene.hitTargets,hitTesting?hits:undefined);
   if(hitTesting){
    assert.ok(hits.length>0);
    for(const {geometry:{x,y}} of [hits[0],hits.at(-1),hits[Math.floor(hits.length/2)]]){
     const winner=hits.findLast(t=>t.geometry.x===x&&t.geometry.y===y);
     assert.deepEqual(index.hitTest(x,y,0),{...winner,distance:0});
     // All other centers lie on integer physical coordinates.
     assert.equal(index.hitTest(x+.5,y,0),undefined);
    }
   }
   return hits;
  }
  const renderError=Error('device');let fail=false,renders=0,updates=0;
  const chart=createChartEngine(cfg(ring.snapshot()),{render(){renders++;if(fail)throw renderError;},destroy(){}});
  chart.on('update',()=>updates++);
  const initialScene=chart.getScene(),initialRows=rows,initialIndex=hitTesting?createHitIndex(initialScene):undefined;
  const threshold=Math.ceil(n/32)+Math.ceil(Math.ceil(n/32)/8)+1;
  try{
   assert.ok(verify(initialScene,chart,rows).length<threshold);
   for(let step=0;step<16;step++){
    // The final 12 batches contain only one drawable disk each.
    // 12*197 exceeds capacity, so every dense row must expire.
    const batch=Array.from({length:197},(_,i)=>({x:i%100,y:i%13?i%31:null,
     size:step<4?domain:i===1?domain:i%2?Number.MIN_VALUE:-0}));
    const prior=chart.getScene(),oldFrame=chart.getFrame(),priorIndex=hitTesting?createHitIndex(prior):undefined;
    verify(prior,chart,rows);
    ring.appendMany(batch);const snapshot=ring.snapshot(),candidate=cfg(snapshot),next=rows.concat(batch).slice(-n);
    assert.deepEqual([...snapshot],next);
    if(step===3){
     fail=true;assert.throws(()=>chart.update(candidate),e=>e===renderError);
     assert.equal(chart.getFrame(),oldFrame);verify(chart.getScene(),chart,rows);
     assert.equal(updates,step);fail=false;
    }
    chart.update(candidate);assert.notEqual(chart.getFrame(),oldFrame);
    const hits=verify(chart.getScene(),chart,next);
    if(hitTesting){
     assert.equal(chart.getHitTargetCount(),hits.length);
     for(const [i,t] of hits.entries())assert.deepEqual(chart.getHitTargetAt(i),t);
     assert.equal(chart.getHitTargetAt(hits.length),undefined);
    }
    verify(prior,priorIndex,rows);verify(initialScene,initialIndex,initialRows);
    if(step===3)assert.ok(hits.length>threshold,'dense selection must be required');
    if(step===15)assert.ok(hits.length<threshold,'dense source must have been fully evicted');
    rows=next;checked++;
   }
   const frame=chart.getFrame();ring.append({x:1,y:2,size:-1});
   assert.throws(()=>chart.update(cfg(ring.snapshot())),{name:'RangeError',message:'Bubble size must be finite and nonnegative'});
   assert.equal(chart.getFrame(),frame);verify(chart.getScene(),chart,rows);
   assert.deepEqual([renders,updates],[18,16]);
  }finally{chart.destroy();}
 }
 assert.equal(checked,64);
});
