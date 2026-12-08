import test from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,createRegistry,createChartEngine,buildScene,createHitIndex} from '../dist/index.js';
import {columnarSummary} from '../dist/data.js';
import {buildCachedScene} from '../dist/scene.js';
import {FragmentedContourHitRange,fragmentedLineHits,HitList,rankHitRows} from '../dist/hit-storage.js';
import {createCachedHitIndex,carryStreamGrids} from '../dist/hit.js';

const kinds=[['line',{}],['step-line',{step:'before'}],['step-line',{step:'middle'}],['step-line',{step:'after'}],['area',{baseline:-3}]];
const row=i=>({x:i%100,y:i%13===2||i%13===4||i%13===9?null:i%2?-0:i%31,...(i%11===0?{}:{size:i%7===0?-0:i})});
const ascending=i=>({...row(i),x:i});
const cfg=(data,kind,options={},orientation='vertical')=>({width:800,height:450,xAxis:{domain:[0,20000]},yAxis:{domain:[-10,40]},orientation,hitTesting:true,series:[{id:'a',kind,data,...options}]});
function instrument(fn){
 const at=ColumnarData.prototype.at,Native=globalThis.Uint32Array,allocations=[];
 let reads=0;
 ColumnarData.prototype.at=function(i){reads++;return at.call(this,i);};
 globalThis.Uint32Array=new Proxy(Native,{construct(target,args){const a=Reflect.construct(target,args,target);allocations.push(a.length);return a;}});
 try{return {value:fn(),reads,allocations};}
 finally{ColumnarData.prototype.at=at;globalThis.Uint32Array=Native;}
}
function verify(range,expected,rows,marks){
 assert.ok(range instanceof FragmentedContourHitRange);
 assert.equal(range.length,expected.length);
 const runs=marks.filter(m=>m.type!=='polygon').length;
 assert.equal(range.descriptorBytes,runs*8);
 for(const i of [-1,.5,range.length,NaN])assert.throws(()=>range.rowAt(i),RangeError);
 for(const i of [-1,.5,rows.length+1,NaN])assert.throws(()=>range.rowRank(i),RangeError);
 // Sequential, reverse and random ordinals exercise the locality hint
 // and the independent source/geometry address calculations.
 for(const order of [Array.from({length:range.length},(_,i)=>i),Array.from({length:range.length},(_,i)=>range.length-1-i),Array.from({length:range.length},(_,i)=>(i*997)%range.length)]){
  for(const i of order){
   assert.equal(range.rowAt(i),expected[i].source.pointIndex);
   assert.deepEqual(range.geometryAt(i),expected[i].geometry);
   assert.deepEqual(range.at(i),expected[i]);
  }
 }
 let count=0;
 for(let row=0;row<=rows.length;row++){
  assert.equal(rankHitRows(range,row),count);
  if(rows[row]?.y!==null&&row<rows.length)count++;
 }
 const slice=new HitList([range]).slice(1,range.length-1);
 assert.equal(slice.length,range.length-2);
 for(const row of [0,1,rows.length>>1,rows.length])assert.equal(rankHitRows(slice,row),expected.slice(1,-1).filter(t=>t.source.pointIndex<row).length);
}
test('fragmented native contours allocate two numeric descriptors per run and defer all source records',()=>{
 const n=2051;
 for(const storage of ['contiguous','segmented','ordinary'])for(const [kind,options] of kinds)for(const orientation of ['vertical','horizontal']){
  const rows=Array.from({length:n},(_,i)=>ascending(i));
  let data;
  if(storage==='ordinary')data=new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN),size:Float64Array.from(rows,p=>p.size??NaN)});
  else{const ring=new RingBuffer(n,{snapshotStorage:storage});ring.appendMany(rows);data=ring.snapshot();}
  // Ordinary column summaries admit more runs than ring-local summaries:
  // test their direct range as well, but keep the bounded engine path.
  const spec=cfg(data,kind,options,orientation),expected=buildScene(cfg(rows,kind,options,orientation)),registry=createRegistry();
  const measured=instrument(()=>buildCachedScene(spec,registry)),built=measured.value;
  assert.equal(measured.reads,0);
  assert.deepEqual(built.scene.marks,expected.marks);
  const range=columnarSummary(data).runs===undefined?built.hits.slice(0,built.hits.length):fragmentedLineHits(data,'a',built.scene.marks,kind==='step-line'?(options.step==='middle'?3:2):1,kind==='area');
  verify(range,expected.hitTargets,rows,built.scene.marks);
  if(columnarSummary(data).runs===undefined){
   const runs=expected.marks.filter(m=>m.type!=='polygon').length;
   assert.deepEqual(measured.allocations,[runs,runs],'no per-point or synthetic vertex mapping');
  }
  const index=instrument(()=>createCachedHitIndex(built,new WeakMap()));
  assert.equal(index.reads,0);
  const p=built.scene.plot,q=[p.x+p.width*.42,p.y+p.height*.64,Number.MAX_VALUE],hit=instrument(()=>index.value.hitTest(...q));
  assert.ok(hit.reads<=1);
  assert.deepEqual(hit.value,createHitIndex(expected).hitTest(...q));
  const all=instrument(()=>built.scene.hitTargets);
  assert.equal(all.reads,expected.hitTargets.length);assert.deepEqual(all.value,expected.hitTargets);
  assert.equal(instrument(()=>built.scene.hitTargets).reads,0);assert.equal(built.scene.hitTargets,all.value);
  for(const obj of [all.value,all.value[0],all.value[0].source,all.value[0].source.point,all.value[0].geometry])assert.ok(Object.isFrozen(obj));
 }
});
test('fragmented hit spans survive bounded transitions, skips, failed renders and old-index access',()=>{
 const n=4099;
 for(const [kind,options] of kinds){
  const ring=new RingBuffer(n,{snapshotStorage:'segmented'}),registry=createRegistry(),cache=new WeakMap();
  let rows=Array.from({length:n},(_,i)=>({x:i,y:i%31,size:i})),cursor=n;
  ring.appendMany(rows);
  const spec=data=>cfg(data,kind,options),first=buildCachedScene(spec(ring.snapshot()),registry);
  let b=first;
  const oldIndex=createCachedHitIndex(first,cache),oldScene=buildScene(spec(rows));
  for(const [batch,pattern,query] of [[1024,'fragmented',true],[31,'fragmented',false],[33,'fragmented',true],[n-32,'full',true]]){
   const before=b,tail=Array.from({length:batch},(_,i)=>pattern==='full'?{x:cursor+i,y:i%31,size:i}:ascending(cursor+i));cursor+=batch;
   ring.appendMany(tail);rows=rows.concat(tail).slice(-n);
   const next=spec(ring.snapshot()),built=instrument(()=>buildCachedScene(next,registry,before));
   assert.equal(built.reads,0);b=built.value;carryStreamGrids(before,b,cache);
   const oracle=buildScene(spec(rows));assert.deepEqual(b.scene,oracle);
   const range=b.hits.slice(0,b.hits.length);
   if(columnarSummary(next.series[0].data).runs===undefined)assert.ok(range instanceof FragmentedContourHitRange);
   if(query){const p=b.scene.plot,q=[p.x+p.width*.42,p.y+p.height*.64,Number.MAX_VALUE];assert.deepEqual(createCachedHitIndex(b,cache).hitTest(...q),createHitIndex(oracle).hitTest(...q));}
  }
  const p=oldScene.plot,q=[p.x+p.width*.42,p.y+p.height*.64,Number.MAX_VALUE];
  assert.deepEqual(oldIndex.hitTest(...q),createHitIndex(oldScene).hitTest(...q));assert.deepEqual(first.scene,oldScene);
  let fail=false;
  const chart=createChartEngine(spec(ring.snapshot()),{render(){if(fail)throw Error('device');},destroy(){}});
  try{
   const saved=chart.getScene();ring.appendMany(Array.from({length:1024},(_,i)=>ascending(cursor+i)));
   fail=true;assert.throws(()=>chart.update(spec(ring.snapshot())),/device/);assert.deepEqual(chart.getScene(),saved);
   fail=false;assert.equal(instrument(()=>chart.update(spec(ring.snapshot()))).reads,0);
   assert.deepEqual(chart.getScene(),buildScene(spec(ring.snapshot())));
  }finally{chart.destroy();}
 }
});
test('packed spans reject inconsistent contours and preserve explicit mapping paths',()=>{
 const n=2051,rows=Array.from({length:n},(_,i)=>ascending(i)),ring=new RingBuffer(n,{snapshotStorage:'segmented'});
 ring.appendMany(rows);const data=ring.snapshot();
 const area=buildScene(cfg(rows,'area'));
 for(const marks of [area.marks.slice(1),[...area.marks,area.marks[0]],area.marks.map(m=>m.type==='polygon'?{...m,coordinates:Float64Array.of(0,0)}:m)]){
  assert.throws(()=>fragmentedLineHits(data,'a',marks,1,true),/fragmented/);
 }
 const line=cfg(data,'line'),registry=createRegistry();
 for(const series of [{sampling:{algorithm:'min-max',maxPointsPerSegment:8}},{viewportCulling:true}]){
  const spec={...line,xAxis:{domain:[0,20000],viewport:[300,1500]},series:[{...line.series[0],...series}]};
  const b=buildCachedScene(spec,registry);
  assert.ok(!(b.hits.slice(0,b.hits.length) instanceof FragmentedContourHitRange));
  assert.deepEqual(b.scene,buildScene(spec));
 }
});
