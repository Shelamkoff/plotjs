import test from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,buildScene,createChartEngine,createHitIndex} from '../dist/index.js';
import {columnarSummary,countColumnarVisibleRange} from '../dist/data.js';
import {countSegmentedVisibleRange} from '../dist/ring-segments.js';
import {tryExtendScatter} from '../dist/stream-geometry.js';
const columns=rows=>new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN)});
const count=rows=>rows.reduce((n,p)=>n+Number(p.y!==null),0);
const row=i=>({x:i,y:i%7<3?null:i%2?-0:i%31});
function withoutScalar(fn){
 const x=ColumnarData.prototype.xAt,y=ColumnarData.prototype.yAt;
 try{ColumnarData.prototype.xAt=ColumnarData.prototype.yAt=()=>{throw Error('Unexpected scalar dense extension read');};return fn();}
 finally{ColumnarData.prototype.xAt=x;ColumnarData.prototype.yAt=y;}
}
test('visible interval count agrees with row oracle across physical blocks, partial growth and wrap',()=>{
 for(const mode of ['contiguous','segmented'])for(const capacity of [17,1024,1025,2051,4099]){
  const ring=new RingBuffer(capacity,{snapshotStorage:mode});
  const all=Array.from({length:capacity+1027},(_,i)=>row(i));
  ring.appendMany(columns(all.slice(0,Math.floor(capacity/2))));
  const initial=ring.snapshot();ring.appendMany(columns(all.slice(initial.length,capacity)));
  const full=ring.snapshot();ring.appendMany(columns(all.slice(capacity)));
  for(const [data,rows] of [[initial,all.slice(0,initial.length)],[full,all.slice(0,capacity)],[ring.snapshot(),all.slice(-capacity)]]){
   const check=()=>{
    for(const start of [0,1,Math.floor(data.length/2),Math.min(1023,data.length),data.length]){
     for(const end of [start,Math.min(start+1,data.length),Math.min(start+1030,data.length),data.length]){
      assert.equal(countColumnarVisibleRange(data,start,end),count(rows.slice(start,end)));
     }
    }
   };
   if(mode==='segmented')withoutScalar(check);else check();
   for(const [start,end] of [[-1,0],[0,data.length+1],[2,1],[0.5,1],[0,NaN]])assert.throws(()=>countColumnarVisibleRange(data,start,end),RangeError);
  }
 }
 const invalid={capacity:1024,start:1,length:1024,shift:10,mask:1023,blocks:[{x:Float64Array.of(1),y:Float64Array.of(2),size:Float64Array.of(3)}]};
 assert.throws(()=>countSegmentedVisibleRange(invalid,0,1),/Invalid segmented count extent/);
});
test('fragmented dense geometry uses exact retained counts and direct segmented projection in all overlap lanes',()=>{
 for(const [capacity,initial,added] of [[2051,2051,31],[4099,2051,31],[2051,2051,1800],[4099,4000,2000]]){
  const ring=new RingBuffer(capacity,{snapshotStorage:'segmented'}),rows=Array.from({length:initial+added},(_,i)=>row(i));
  ring.appendMany(columns(rows.slice(0,initial)));const source=ring.snapshot();
  ring.appendMany(columns(rows.slice(initial)));const data=ring.snapshot(),expected=rows.slice(-capacity);
  assert.equal(columnarSummary(source).runs,undefined);assert.equal(columnarSummary(data).runs,undefined);
  assert.ok(count(expected.slice(0,Math.min(initial,capacity-added)))>0);
  for(const horizontal of [false,true])for(const layout of ['scatter','overlay','grouped','stacked']){
   const context={x:{map:x=>x},y:{map:y=>y},style:{fill:'red',radius:2,barWidth:2}};
   const cfg=input=>({width:800,height:400,barLayout:layout==='grouped'||layout==='stacked'?layout:'overlay',orientation:horizontal?'horizontal':'vertical',hitTesting:true,xAxis:{domain:[0,10000]},yAxis:{domain:[-10,100]},series:[{id:'a',kind:layout==='scatter'?'scatter':'bar',style:{barWidth:2,radius:2,fill:'red'},data:input}]});
   // Direct native extension with identity projections isolates row reads.
   const coordinates=Float64Array.from(rows.slice(0,initial).filter(p=>p.y!==null).flatMap(p=>layout==='scatter'?(horizontal?[p.y,p.x]:[p.x,p.y]):[0,0,1,1]));
   if(layout==='scatter'){
    const mark=Object.freeze({type:'dots',coordinates,color:'red',radius:2}),old={key:[source],markStart:0,markEnd:1,hitStart:0,hitEnd:0},previous={marks:[mark]};
    const saved=coordinates.slice();
    const result=withoutScalar(()=>tryExtendScatter(data,[data],old,previous,context,horizontal));
    assert.deepEqual(result[0].coordinates,Float64Array.from(expected.filter(p=>p.y!==null).flatMap(p=>horizontal?[p.y,p.x]:[p.x,p.y])));
    assert.deepEqual(mark.coordinates,saved);
   }
   let scene;
   const chart=createChartEngine(cfg(source),{render(s){scene=s;},destroy(){scene=undefined;}});
   try{
    const before=chart.getScene();chart.update(cfg(data));const fresh=buildScene(cfg(expected));
    assert.deepEqual(chart.getScene(),fresh);assert.deepEqual(before,buildScene(cfg(rows.slice(0,initial))));
    const p=fresh.plot,index=createHitIndex(fresh);
    for(const q of [[p.x,p.y,0],[p.x+p.width*.42,p.y+p.height*.64,6],[p.x+p.width/2,p.y+p.height/2,Number.MAX_VALUE]])assert.deepEqual(chart.hitTest(...q),index.hitTest(...q));
   }finally{chart.destroy();}
  }
 }
});
test('contiguous fragmented extension reads only the smallest count interval plus new geometry',()=>{
 const n=4099,ring=new RingBuffer(n),rows=Array.from({length:n+31},(_,i)=>row(i));ring.appendMany(columns(rows.slice(0,n)));const source=ring.snapshot();
 ring.appendMany(columns(rows.slice(n)));const data=ring.snapshot();
 const coordinates=Float64Array.from(rows.slice(0,n).filter(p=>p.y!==null).flatMap(p=>[p.x,p.y])),mark={type:'dots',coordinates,color:'red',radius:2};
 const old={key:[source],markStart:0,markEnd:1,hitStart:0,hitEnd:0},context={x:{map:x=>x},y:{map:y=>y},style:{fill:'red',radius:2}};
 const original=ColumnarData.prototype.yAt;let reads=0;
 try{
  ColumnarData.prototype.yAt=function(i){reads++;return original.call(this,i);};
  const result=tryExtendScatter(data,[data],old,{marks:[mark]},context,false);
  assert.deepEqual(result[0].coordinates,Float64Array.from(rows.slice(-n).filter(p=>p.y!==null).flatMap(p=>[p.x,p.y])));
 }finally{ColumnarData.prototype.yAt=original;}
 assert.equal(reads,62);
});
