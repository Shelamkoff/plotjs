import test from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,LinearScale,createChartEngine,buildScene,createHitIndex,createRegistry} from '../dist/index.js';
import {columnarSummary} from '../dist/data.js';
import {buildCachedScene} from '../dist/scene.js';
import {fragmentedLineHits} from '../dist/hit-storage.js';
import {tryExtendLine} from '../dist/stream-geometry.js';
const kinds=[['line',{}],['step-line',{step:'before'}],['step-line',{step:'middle'}],['step-line',{step:'after'}],['area',{baseline:-3}]];
const row=i=>({x:i,y:i%13===2||i%13===4||i%13===9?null:i%2?-0:i%31,size:i%11===0?-0:i});
const cfg=(data,kind,options={},orientation='vertical',hitTesting=true)=>({width:800,height:450,xAxis:{domain:[0,20000]},yAxis:{domain:[-10,40]},orientation,hitTesting,series:[{id:'a',kind,data,...options}]});
function maps(fn){const original=LinearScale.prototype.map;let count=0;LinearScale.prototype.map=function(value){count++;return original.call(this,value);};try{fn();return count;}finally{LinearScale.prototype.map=original;}}
function compare(chart,config){
 const fresh=buildScene(config);assert.deepEqual(chart.getScene(),fresh);
 if(config.hitTesting){
  const p=fresh.plot,oracle=createHitIndex(fresh);
  for(const q of [[p.x,p.y,0],[p.x+p.width*.42,p.y+p.height*.64,6],[p.x+p.width/2,p.y+p.height/2,Number.MAX_VALUE]])assert.deepEqual(chart.hitTest(...q),oracle.hitTest(...q));
 }
}
test('fragmented FIFO contours retain unchanged marks and project only appended rows in all modes',()=>{
 for(const storage of ['contiguous','segmented'])for(const [kind,options] of kinds)for(const orientation of ['vertical','horizontal'])for(const hitTesting of [false,true]){
  const n=2051,ring=new RingBuffer(n,{snapshotStorage:storage});
  let rows=Array.from({length:1900},(_,i)=>row(i)),cursor=rows.length,scene;
  ring.appendMany(rows);
  const initial=ring.snapshot();assert.equal(columnarSummary(initial).runs,undefined);
  const config=data=>cfg(data,kind,options,orientation,hitTesting);
  const chart=createChartEngine(config(initial),{render(s){scene=s;},destroy(){scene=undefined;}});
  try{
   for(const batch of [1,31,151,257,7]){
    const old=scene,saved=old.marks.map(m=>m.coordinates.slice()),previousMarks=new Set(old.marks);
    const tail=Array.from({length:batch},(_,i)=>row(cursor+i));cursor+=batch;
    ring.appendMany(tail);rows=rows.concat(tail).slice(-n);
    const next=config(ring.snapshot());assert.equal(columnarSummary(next.series[0].data).runs,undefined);
    const incremental=maps(()=>chart.update(next)),full=maps(()=>buildScene(config(rows)));
    assert.ok(incremental<full/3,kind+' '+batch+' '+incremental+' vs '+full);
    assert.ok(scene.marks.filter(m=>previousMarks.has(m)).length>old.marks.length*.6);
    for(let i=0;i<saved.length;i++)assert.deepEqual(old.marks[i].coordinates,saved[i]);
    compare(chart,config(rows));
   }
  }finally{chart.destroy();}
 }
});
test('bounded and fragmented contour transitions, empty overlap and failures remain transactional',()=>{
 for(const [kind,options] of kinds){
  const n=2051,ring=new RingBuffer(n,{snapshotStorage:'segmented'}),full=i=>({x:i,y:i%31});
  let rows=Array.from({length:n},(_,i)=>full(i)),cursor=n,scene,fail=false;
  ring.appendMany(rows);
  const config=data=>cfg(data,kind,options);
  const chart=createChartEngine(config(ring.snapshot()),{render(s){if(fail)throw Error('device');scene=s;},destroy(){}});
  try{
   assert.ok(columnarSummary(ring.snapshot()).runs);
   for(const [batch,make] of [[1024,row],[n-32,full],[1,row],[n,()=>({x:0,y:null})],[1024,row],[32,row]]){
    const old=scene,oldConfig=config(rows),tail=Array.from({length:batch},(_,i)=>make(cursor+i));cursor+=batch;
    ring.appendMany(tail);
    const next=config(ring.snapshot()),expected=rows.concat(tail).slice(-n);
    if(batch===1024&&make===row){
     fail=true;assert.throws(()=>chart.update(next),/device/);assert.equal(scene,old);compare(chart,oldConfig);fail=false;
    }
    chart.update(next);compare(chart,config(expected));assert.deepEqual(old,buildScene(oldConfig));rows=expected;
   }
   if(kind==='area'){
    const old=scene;ring.appendMany([{x:10000,y:3},{x:1,y:2}]);assert.throws(()=>chart.update(config(ring.snapshot())),/nondecreasing/);assert.equal(scene,old);
   }
  }finally{chart.destroy();}
 }
});
test('direct fragmented matching rejects inconsistent prior mark layout and validates native hit strides',()=>{
 const n=1025,ring=new RingBuffer(n,{snapshotStorage:'segmented'});
 const rows=Array.from({length:n},(_,i)=>row(i));ring.appendMany(rows);
 const source=ring.snapshot(),spec=cfg(source,'line'),built=buildCachedScene(spec,createRegistry()),old=built.geometry.get('a');
 ring.append({x:n,y:null});const data=ring.snapshot(),context={x:{map:x=>x},y:{map:y=>y},style:{stroke:'red',fill:'red',radius:2,lineWidth:2}};
 const key=[data,...old.key.slice(1)];
 assert.equal(tryExtendLine(data,key,{...old,markEnd:old.markEnd-1},built.scene,context,false),undefined);
 assert.equal(tryExtendLine(data,key,old,{...built.scene,marks:[]},context,false),undefined);
 assert.equal(tryExtendLine(data,key,{...old,markEnd:old.markEnd+1},{...built.scene,marks:[...built.scene.marks,built.scene.marks[0]]},context,false),undefined);
 const marks=buildScene(cfg(rows,'line')).marks;
 assert.throws(()=>fragmentedLineHits(source,'a',marks.slice(1)),/fragmented contour/);
 assert.throws(()=>fragmentedLineHits(source,'a',marks,3),/fragmented contour/);
});

test('fragmented contour matcher projects precisely the appended real rows in either retained-count lane',()=>{
 const n=2051;
 for(const snapshotStorage of ['contiguous','segmented'])for(const horizontal of [false,true])for(const batch of [31,1061]){
  const ring=new RingBuffer(n,{snapshotStorage}),rows=Array.from({length:n},(_,i)=>row(i));
  ring.appendMany(rows);const source=ring.snapshot();
  assert.equal(columnarSummary(source).runs,undefined);
  const built=buildCachedScene(cfg(source,'line',{},horizontal?'horizontal':'vertical'),createRegistry()),old=built.geometry.get('a');
  // Identity projections use an independently constructed prior mark
  // sequence, not the coordinates from the native scene builder.
  function marks(input){
   const result=[];let run=[];
   function flush(){
    if(!run.length)return;
    const coordinates=Float64Array.from(run.flatMap(p=>horizontal?[p.y,p.x]:[p.x,p.y]));
    result.push(run.length===1?{type:'dots',coordinates,color:'red',radius:2}:
     {type:'polyline',coordinates,color:'blue',lineWidth:1});run=[];
   }
   for(const p of input){if(p.y===null)flush();else run.push(p);}
   flush();return result;
  }
  const prior=marks(rows),saved=prior.map(m=>m.coordinates.slice());
  assert.equal(old.markStart,0);assert.equal(old.markEnd,prior.length);
  const tail=Array.from({length:batch},(_,i)=>row(n+i));
  ring.appendMany(tail);const data=ring.snapshot(),expected=rows.slice(batch).concat(tail);
  const xs=[],ys=[],context={x:{map(x){xs.push(x);return x;}},y:{map(y){ys.push(y);return y;}},
   style:{stroke:'blue',fill:'red',radius:2,lineWidth:1}};
  const actual=tryExtendLine(data,[data,...old.key.slice(1)],old,{...built.scene,marks:prior},context,horizontal);
  assert.deepEqual(actual,marks(expected));
  const visible=tail.filter(p=>p.y!==null);
  assert.deepEqual(xs,visible.map(p=>p.x));assert.deepEqual(ys,visible.map(p=>p.y));
  assert.deepEqual(prior.map(m=>m.coordinates),saved);
 }
});
