import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,SeriesRegistry,createRegistry,buildScene,createChartEngine,createHitIndex,NO_POINT} from '../dist/index.js';
import {lineHits,mappedHits,ownedMappedHits} from '../dist/hit-storage.js';
import {adoptNativeMark,copyMark} from '../dist/series.js';

const rows=Array.from({length:90},(_,i)=>({x:i,y:i%19===1||i%19===18?null:i%7===0?-0:(i*17%90)/9-5,size:1+i%9}));
const columns=new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN),size:Float64Array.from(rows,p=>p.size)});
const config=(data,kind,extra={},seriesExtra={})=>({width:800,height:500,xAxis:{domain:[0,100]},yAxis:{domain:[-10,10]},hitTesting:true,series:[{id:'a',kind,data,...seriesExtra}],...extra});
const renderer=()=>({scene:undefined,fail:false,render(scene){if(this.fail)throw Error('device');this.scene=scene;},destroy(){}});
function traceArrays(name,action){
 const original=globalThis[name],allocations=[];
 globalThis[name]=new Proxy(original,{construct(target,args){
  const result=Reflect.construct(target,args,target);
  allocations.push({source:args[0],result});return result;
 }});
 try{return {value:action(),allocations};}finally{globalThis[name]=original;}
}

test('genuine native scene assembly transfers fresh geometry buffers without cloning them',()=>{
 for(const data of [rows,columns])for(const orientation of ['vertical','horizontal'])for(const kind of ['line','area','step-line','scatter','bar','bubble']){
  const cfg=config(data,kind,{orientation,hitTesting:false});
  const expected=buildScene(cfg);
  const {value:scene,allocations}=traceArrays('Float64Array',()=>buildScene(cfg));
  assert.deepEqual(scene,expected);
  assert.ok(scene.marks.length>0);
  assert.equal(allocations.filter(a=>ArrayBuffer.isView(a.source)).length,0,kind);
  for(const mark of scene.marks){
   assert.ok(allocations.some(a=>a.result===mark.coordinates),kind);
   assert.ok(Object.isFrozen(mark));assert.equal('pointIndices' in mark,false);
  }
 }
 for(const barLayout of ['grouped','stacked']){
  const cfg=config(columns,'bar',{barLayout,orientation:'horizontal',hitTesting:false});
  const {value:scene,allocations}=traceArrays('Float64Array',()=>buildScene(cfg));
  assert.equal(allocations.filter(a=>ArrayBuffer.isView(a.source)).length,0);
  assert.ok(scene.marks.every(mark=>allocations.some(a=>a.result===mark.coordinates)));
 }
});

test('native transfer keeps snapshots detached, even when current geometry is reused',()=>{
 const cfg=config(columns,'line'),r=renderer(),chart=createChartEngine(cfg,r),old=r.scene;
 const {value:snapshot,allocations}=traceArrays('Float64Array',()=>chart.getScene());
 assert.equal(allocations.filter(a=>ArrayBuffer.isView(a.source)).length,old.marks.length);
 assert.deepEqual(snapshot,buildScene(cfg));
 for(const mark of snapshot.marks)mark.coordinates.fill(0);
 chart.update({...cfg,series:[{...cfg.series[0],label:'renamed'}]});
 assert.equal(r.scene.marks[0],old.marks[0]);assert.deepEqual(chart.getScene(),buildScene({...cfg,series:[{...cfg.series[0],label:'renamed'}]}));
 const q=[400,250,100],before=chart.hitTest(...q),committed=chart.getScene();
 r.fail=true;assert.throws(()=>chart.update({...cfg,width:900}),/device/);
 assert.deepEqual(chart.getScene(),committed);assert.deepEqual(chart.hitTest(...q),before);
 chart.destroy();
});

test('extension buffers and pick mappings remain defensive even under a native name or wrapped native callback',()=>{
 const backing=new SharedArrayBuffer(32),coordinates=new Float64Array(backing,8,2),mapping=Uint32Array.of(2);
 coordinates.set([120,180]);
 const registry=new SeriesRegistry().register('line',{build(){return [{type:'dots',coordinates,color:'red',radius:2,pointIndices:mapping}];}});
 const cfg=config(columns,'line',{orientation:'horizontal'}),r=renderer(),chart=createChartEngine(cfg,r,registry),old=r.scene;
 assert.notEqual(old.marks[0].coordinates.buffer,backing);
 assert.deepEqual([...old.marks[0].coordinates],[180,120]);
 assert.deepEqual([...coordinates],[120,180]);
 const wanted={source:{kind:'cartesian',seriesId:'a',pointIndex:2,point:rows[2]},geometry:{kind:'circle',x:180,y:120,radius:2}};
 const before=old.hitTargets[0],snapshot=chart.getScene();
 assert.deepEqual(before,wanted);
 assert.deepEqual(chart.hitTest(180,120,0),{...wanted,distance:0});
 coordinates.fill(0);mapping[0]=0;
 assert.deepEqual(old.hitTargets[0],wanted);
 assert.deepEqual(snapshot.hitTargets,[wanted]);
 assert.deepEqual(old.marks[0].coordinates,Float64Array.of(180,120));
 assert.deepEqual(chart.hitTest(180,120,0),{...wanted,distance:0});
 snapshot.marks[0].coordinates.fill(999);
 assert.deepEqual(chart.getScene().marks[0].coordinates,Float64Array.of(180,120));
 chart.destroy();
 const native=createRegistry().get('scatter'),custom=new SeriesRegistry();let borrowed;
 custom.register('scatter',{build(s,c){borrowed=native.build(s,c);return borrowed;}});
 const scene=buildScene(config(columns,'scatter'),custom);
 const first=scene.marks[0].coordinates[0];borrowed[0].coordinates.fill(999);
 assert.equal(scene.marks[0].coordinates[0],first);
});

test('exact owned numeric mappings avoid another copy while borrowed and partial mappings are detached',()=>{
 const data=new ColumnarData({x:Float64Array.of(1,2,3),y:Float64Array.of(4,5,6)});
 const raw={type:'dots',coordinates:Float64Array.of(10,20,30,40),color:'red',radius:3,pointIndices:Uint32Array.of(0,2)};
 const mark=adoptNativeMark(raw);assert.equal(mark.coordinates,raw.coordinates);assert.equal('pointIndices' in mark,false);
 assert.notEqual(copyMark(raw).coordinates,raw.coordinates);
 const {value:range,allocations}=traceArrays('Uint32Array',()=>ownedMappedHits(data,'a',mark,raw.pointIndices));
 assert.equal(allocations.length,0);assert.equal(range.rowAt(1),2);
 const borrowed=Uint32Array.of(0,2),safe=mappedHits(data,'a',mark,borrowed);borrowed.fill(1);
 assert.equal(safe.rowAt(0),0);assert.equal(safe.rowAt(1),2);
 const full=Uint32Array.of(0,2,1),partial=full.subarray(0,2);
 const {value:packed,allocations:copies}=traceArrays('Uint32Array',()=>ownedMappedHits(data,'a',mark,partial));
 assert.equal(copies.length,1);full.fill(1);assert.equal(packed.rowAt(0),0);assert.equal(packed.rowAt(1),2);
 assert.throws(()=>ownedMappedHits(data,'a',mark,Uint32Array.of(0,3)),/non-null point/);
 assert.equal(ownedMappedHits(data,'a',mark,Uint32Array.of(NO_POINT,NO_POINT)),undefined);
 assert.throws(()=>ownedMappedHits(data,'a',mark,Uint32Array.of(0)),/Invalid pointIndices/);
});

test('unculled step lines allocate no per-vertex pick buffers and preserve every real hit',()=>{
 for(const mode of [undefined,'before','after','middle'])for(const orientation of ['vertical','horizontal']){
  const cfg=config(columns,'step-line',{orientation},{...(mode?{step:mode}:{})}),r=renderer();
  const {value:chart,allocations}=traceArrays('Uint32Array',()=>createChartEngine(cfg,r));
  assert.equal(allocations.length,0,mode??'default');
  const expected=buildScene(config(rows,'step-line',{orientation},{...(mode?{step:mode}:{})}));
  const index=createHitIndex(expected);
  assert.deepEqual(chart.getScene(),expected);
  assert.deepEqual(expected.hitTargets.map(t=>t.source.pointIndex),rows.flatMap((p,i)=>p.y===null?[]:[i]));
  for(const t of expected.hitTargets){const {x,y}=t.geometry;assert.deepEqual(chart.hitTest(x,y,0),index.hitTest(x,y,0));}
  for(const mark of expected.marks.filter(m=>m.type==='polyline')){
   const x=mark.coordinates[2],y=mark.coordinates[3];assert.deepEqual(chart.hitTest(x,y,0),index.hitTest(x,y,0));
  }
  const old=r.scene,next={...cfg,width:900};
  const rebuilt=traceArrays('Uint32Array',()=>chart.update(next));assert.equal(rebuilt.allocations.length,0);
  assert.deepEqual(chart.getScene(),buildScene(next));assert.deepEqual(old,expected);chart.destroy();
 }
});

test('step culling and fragmented run fallback preserve explicit mapping and validation',()=>{
 const cfg=config(columns,'step-line',{xAxis:{domain:[0,100],viewport:[30,45]}},{viewportCulling:true,step:'middle'});
 const {value:chart,allocations}=traceArrays('Uint32Array',()=>createChartEngine(cfg,renderer()));
 assert.ok(allocations.length>0);assert.deepEqual(chart.getScene(),buildScene(cfg));chart.destroy();
 const n=33000,fragmented=new ColumnarData({x:Float64Array.from({length:n},(_,i)=>i),y:Float64Array.from({length:n},(_,i)=>i%2?NaN:1)});
 const fragmentedCfg=config(fragmented,'step-line',{xAxis:{domain:[0,n]},yAxis:{domain:[0,2]}},{step:'middle'});
 const c=createChartEngine(fragmentedCfg,renderer());assert.deepEqual(c.getScene(),buildScene(fragmentedCfg));c.destroy();
 const invalid=config(columns,'step-line',{}, {step:'invalid'});
 assert.throws(()=>createChartEngine(invalid,renderer()),/Unknown step mode/);
 const mark={type:'polyline',coordinates:Float64Array.of(1,2,3,4),color:'red',lineWidth:1};
 assert.throws(()=>lineHits(columns,'a',[{start:2,end:4}],[mark],2),/Invalid native line run/);
});

test('sparse pick mappings detach offset views, preserve vertex ordinals and retain repeated source rows',()=>{
 const points=[{x:-0,y:1,size:-0},{x:1,y:null},{x:2,y:3,size:7}];
 const data=new ColumnarData({x:Float64Array.from(points,p=>p.x),y:Float64Array.from(points,p=>p.y??NaN),size:Float64Array.from(points,p=>p.size??NaN)});
 const mark={type:'polyline',coordinates:Float64Array.of(10,20,30,40,50,60,70,80,90,100),color:'red',lineWidth:1};
 const rowIds=[2,0,2],vertices=[[30,40],[70,80],[90,100]];
 const expected=rowIds.map((pointIndex,i)=>({source:{kind:'cartesian',seriesId:'a',pointIndex,point:points[pointIndex]},
  geometry:{kind:'point',x:vertices[i][0],y:vertices[i][1]}}));
 for(const make of [mappedHits,ownedMappedHits]){
  const backing=Uint32Array.of(17,NO_POINT,2,NO_POINT,0,2,19),mapping=backing.subarray(1,6);
  const range=make(data,'a',mark,mapping);
  assert.equal(range.length,3);
  assert.deepEqual(Array.from({length:3},(_,i)=>range.rowAt(i)),rowIds);
  assert.deepEqual(Array.from({length:3},(_,i)=>range.geometryAt(i)),expected.map(t=>t.geometry));
  assert.deepEqual(Array.from({length:3},(_,i)=>range.at(i)),expected);
  backing.fill(1);
  structuredClone(backing.buffer,{transfer:[backing.buffer]});
  assert.equal(backing.byteLength,0);
  assert.deepEqual(Array.from({length:3},(_,i)=>range.at(i)),expected);
  for(let i=0;i<range.length;i++){
   const t=range.at(i);
   for(const obj of [t,t.source,t.source.point,t.geometry])assert.ok(Object.isFrozen(obj));
  }
  assert.throws(()=>make(data,'a',mark,Uint32Array.of(NO_POINT,2,NO_POINT,1,2)),
   {name:'RangeError',message:'Pick mapping must reference a non-null point'});
 }
});
