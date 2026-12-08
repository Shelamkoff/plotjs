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
const positive=(p,root,radius)=>p.y!==null&&p.size>0&&radius*(Math.sqrt(p.size)/root)>0;
function coords(rows,root,radius,horizontal){
 return Float64Array.from(rows.flatMap(p=>positive(p,root,radius)?[horizontal?p.y:p.x,horizontal?p.x:p.y,radius*(Math.sqrt(p.size)/root)]:[]));
}
test('segmented Bubble FIFO count, compact hit selection and projection bypass scalar reads',()=>{
 const n=4099,domain=Number.MAX_VALUE,root=Math.sqrt(domain),radius=1e-100;
 for(const pattern of ['dense','sparse'])for(const horizontal of [false,true])for(const hitTesting of [false,true]){
  const row=i=>({x:i,y:i%19===0?null:i%31,size:i%19===0?-1:i%5===0?-0:pattern==='dense'&&i%3===0||i%997===3?domain:Number.MIN_VALUE});
  const ring=new RingBuffer(n,{snapshotStorage:'segmented'});
  let rows=Array.from({length:n},(_,i)=>row(i));ring.appendMany(rows);let source=ring.snapshot(),cursor=n;
  let mark={type:'circles',coordinates:coords(rows,root,radius,horizontal),color:'red'};
  const context={x:{map:x=>x},y:{map:y=>y},style:{radius,fill:'red'},hitTesting};
  const indices=rows.flatMap((p,i)=>positive(p,root,radius)?[i]:[]);
  let hits=hitTesting?new BubbleHitRange(source,'a',mark,collectRowSelection(n,indices.length,add=>indices.forEach(add))):undefined;
  if(hits)assert.equal(hits.mask instanceof RowMask,pattern==='dense');
  for(const batch of [1,31,1019,17,991]){
   const added=Array.from({length:batch},(_,i)=>row(cursor+i));cursor+=batch;ring.appendMany(added);
   const data=ring.snapshot(),expected=rows.concat(added).slice(-n),saved=mark.coordinates.slice(),old={key:[source],markStart:0,markEnd:1,hitStart:0,hitEnd:hits?.length??0};
   const next=withoutScalar(()=>tryExtendBubble(data,[data],old,{marks:[mark]},context,horizontal,domain,hits,'a'));
   assert.ok(next,pattern+' '+horizontal+' '+hitTesting+' '+batch);assert.deepEqual(next.mark.coordinates,coords(expected,root,radius,horizontal));
   assert.deepEqual(mark.coordinates,saved);
   if(hitTesting){
    const selected=expected.flatMap((p,i)=>positive(p,root,radius)?[i]:[]);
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
test('segmented Bubble engine matches independent rows and preserves old hits, rejection and density transitions',()=>{
 const n=2051,domain=Number.MAX_VALUE,style={radius:1e-100};
 for(const orientation of ['vertical','horizontal'])for(const hitTesting of [false,true]){
  const ring=new RingBuffer(n,{snapshotStorage:'segmented'});
  let rows=Array.from({length:n},(_,i)=>({x:i%100,y:i%7?i%31:null,size:i%251===0?domain:Number.MIN_VALUE}));
  ring.appendMany(rows);
  const cfg=data=>({width:800,height:450,xAxis:{domain:[0,100]},yAxis:{domain:[0,31]},orientation,hitTesting,series:[{id:'a',kind:'bubble',sizeDomainMax:domain,style,data}]});
  let fail=false;
  const chart=createChartEngine(cfg(ring.snapshot()),{render(){if(fail)throw Error('device');},destroy(){}});
  try{
   for(let step=0;step<12;step++){
    const batch=Array.from({length:197},(_,i)=>({x:i%100,y:i%13?i%31:null,size:step<4?domain:step<8?Number.MIN_VALUE:i%197===0?domain:0}));
    const prior=chart.getScene(),saved=buildScene(cfg(rows));
    ring.appendMany(batch);const candidate=cfg(ring.snapshot()),expected=rows.concat(batch).slice(-n);
    if(step===3){fail=true;assert.throws(()=>chart.update(candidate),/device/);assert.deepEqual(chart.getScene(),saved);fail=false;}
    chart.update(candidate);const fresh=buildScene(cfg(expected));assert.deepEqual(chart.getScene(),fresh);assert.deepEqual(prior,saved);
    if(hitTesting){
     const index=createHitIndex(fresh),p=fresh.plot;
     for(const q of [[p.x,p.y,0],[p.x+p.width*.4,p.y+p.height*.6,5],[p.x+p.width/2,p.y+p.height/2,Number.MAX_VALUE]])assert.deepEqual(chart.hitTest(...q),index.hitTest(...q));
    }
    rows=expected;
   }
   const saved=chart.getScene();ring.append({x:1,y:2,size:-1});assert.throws(()=>chart.update(cfg(ring.snapshot())),/nonnegative/);assert.deepEqual(chart.getScene(),saved);
  }finally{chart.destroy();}
 }
});
