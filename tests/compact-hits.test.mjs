import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RingBuffer,ColumnarData,createChartEngine,buildScene,createHitIndex,createRegistry} from '../dist/index.js';
const config=(data,extra={},series={})=>({width:800,height:400,hitTesting:true,xAxis:{domain:[0,100]},yAxis:{domain:[0,100]},series:[{id:'a',kind:'line',data,...series}],...extra});
const row=i=>({x:i%100,y:i%53===52?null:(i*17)%100,size:i});
function countReads(action){
 const original=ColumnarData.prototype.at;let count=0;
 ColumnarData.prototype.at=function(i){count++;return original.call(this,i);};
 try{action();return count;}finally{ColumnarData.prototype.at=original;}
}
function recorder(){return {scene:undefined,fail:false,render(scene){if(this.fail)throw Error('render failed');this.scene=scene;},destroy(){}};}
test('ring-backed native hit records are not materialized by initial build, frame updates, or index queries',()=>{
 const ring=new RingBuffer(4096);ring.appendMany(Array.from({length:4096},(_,i)=>row(i)));const initial=config(ring.snapshot()),r=recorder();let chart;
 assert.equal(countReads(()=>{chart=createChartEngine(initial,r);chart.getFrame();}),0);
 const query=[100,100,1000];assert.ok(countReads(()=>assert.ok(chart.hitTest(...query)))<=1);
 ring.appendMany([row(4096),row(4097),row(4098)]);const next=config(ring.snapshot());
 assert.equal(countReads(()=>{chart.update(next);chart.getFrame();}),0);
 assert.ok(countReads(()=>assert.ok(chart.hitTest(...query)))<=1);
 const expected=buildScene(next);assert.deepEqual(chart.hitTest(...query),createHitIndex(expected).hitTest(...query));
 assert.deepEqual(chart.getScene(),expected);chart.destroy();
});
test('compact public hit list is an ordinary stable frozen array of frozen records on demand',()=>{
 const rows=[{x:1,y:1,size:-0},{x:2,y:null},{x:3,y:3},{x:4,y:4},{x:5,y:null}];
 const ring=new RingBuffer(5);ring.appendMany(rows);
 const spec=()=>config(ring.snapshot(),{width:192,height:192,insets:{left:32,right:32,top:32,bottom:32},
  xAxis:{domain:[0,16],viewport:[0,16]},yAxis:{domain:[0,16],viewport:[0,16]}},{style:{radius:2}});
 const r=recorder(),chart=createChartEngine(spec(),r),old=r.scene;
 const record=(pointIndex,point,geometry)=>({source:{kind:'cartesian',seriesId:'a',pointIndex,point},geometry});
 const expected=[
  record(0,rows[0],{kind:'circle',x:40,y:152,radius:2}),
  record(2,rows[2],{kind:'point',x:56,y:136}),
  record(3,rows[3],{kind:'point',x:64,y:128})
 ];
 assert.equal(countReads(()=>assert.equal(chart.getHitTargetCount(),3)),0);
 for(let i=0;i<3;i++)assert.equal(countReads(()=>assert.deepEqual(chart.getHitTargetAt(i),expected[i])),1);
 assert.equal(countReads(()=>assert.equal(chart.getHitTargetAt(3),undefined)),0);
 let list;assert.equal(countReads(()=>{list=old.hitTargets;}),3);
 assert.equal(countReads(()=>assert.equal(old.hitTargets,list)),0);
 assert.ok(Array.isArray(list));assert.ok(Object.isFrozen(list));assert.ok(Object.keys(old).includes('hitTargets'));
 for(const t of list)for(const obj of [t,t.source,t.source.point,t.geometry])assert.ok(Object.isFrozen(obj));
 assert.deepEqual(list,expected);
 const oldIndex=createHitIndex(old),added={x:6,y:6};
 ring.append(added);chart.update(spec());
 const next=[
  record(1,rows[2],{kind:'point',x:56,y:136}),
  record(2,rows[3],{kind:'point',x:64,y:128}),
  record(4,added,{kind:'circle',x:80,y:112,radius:2})
 ];
 assert.equal(countReads(()=>assert.equal(chart.hitTest(40,152,0),undefined)),0);
 assert.equal(countReads(()=>assert.deepEqual(chart.hitTest(80,112,0),{...next[2],distance:0})),1);
 assert.equal(old.hitTargets,list);assert.deepEqual(list,expected);
 assert.deepEqual(oldIndex.hitTest(40,152,0),{...expected[0],distance:0});
 assert.deepEqual(chart.getScene().hitTargets,next);
 assert.deepEqual(chart.getScene(),buildScene(spec()));chart.destroy();
});
test('mixed ordinary and compact ranges, fallback partition limit, and renderer materialization agree with full builds',()=>{
 const ring=new RingBuffer(150);ring.appendMany(Array.from({length:150},(_,i)=>row(i)));const r=recorder();
 const spec=()=>({...config(ring.snapshot()),series:[{id:'row',kind:'scatter',data:[{x:10,y:20}]},...Array.from({length:18},(_,i)=>({id:'s'+i,kind:'line',data:ring.snapshot()})),{id:'last',kind:'bar',data:[{x:10,y:20}]}]});
 const chart=createChartEngine(spec(),r);ring.append(row(150));chart.update(spec());const expected=buildScene(spec()),fresh=createHitIndex(expected);
 for(const q of [[100,100,5],[200,200,100],[64,16,Number.MAX_VALUE]])assert.deepEqual(chart.hitTest(...q),fresh.hitTest(...q));
 assert.deepEqual(chart.getScene(),expected);chart.destroy();
});
test('late access to a failed or superseded scene does not change current query results',()=>{
 const ring=new RingBuffer(200);ring.appendMany(Array.from({length:200},(_,i)=>row(i)));const initial=config(ring.snapshot()),r=recorder(),chart=createChartEngine(initial,r),old=r.scene;
 const q=[150,150,Number.MAX_VALUE],before=chart.hitTest(...q);ring.append(row(200));const next=config(ring.snapshot());r.fail=true;assert.throws(()=>chart.update(next),/render failed/);assert.deepEqual(chart.hitTest(...q),before);
 r.fail=false;chart.update(next);assert.deepEqual(old.hitTargets,buildScene(initial).hitTargets);assert.deepEqual(chart.hitTest(...q),createHitIndex(buildScene(next)).hitTest(...q));chart.destroy();
});
test('fragmented packed spans and return to bounded hits do not carry stale geometry or source indices',()=>{
 const ring=new RingBuffer(2048),normal=Array.from({length:2048},(_,i)=>row(i));ring.appendMany(normal);
 const r=recorder(),chart=createChartEngine(config(ring.snapshot()),r),q=[100,100,Number.MAX_VALUE];chart.hitTest(...q);
 ring.appendMany(Array.from({length:1024},(_,i)=>i%2?{x:i%100,y:null}:row(i)));const fragmented=config(ring.snapshot());
 assert.equal(countReads(()=>chart.update(fragmented)),0);assert.deepEqual(chart.hitTest(...q),createHitIndex(buildScene(fragmented)).hitTest(...q));assert.deepEqual(chart.getScene(),buildScene(fragmented));
 ring.appendMany(normal);const compact=config(ring.snapshot());assert.equal(countReads(()=>chart.update(compact)),0);assert.deepEqual(chart.hitTest(...q),createHitIndex(buildScene(compact)).hitTest(...q));assert.deepEqual(chart.getScene(),buildScene(compact));chart.destroy();
});
test('sampling, culling, mutable rows and custom builders preserve their explicit hit mappings',()=>{
 const ring=new RingBuffer(150);ring.appendMany(Array.from({length:150},(_,i)=>row(i)));
 const r=recorder(),registry=createRegistry().register('custom',{build(s,c){return [{type:'dots',coordinates:new Float64Array([c.x.map(3),c.y.map(4)]),color:'red',radius:2,pointIndices:Uint32Array.of(1)}];}});
 const cfg=()=>({...config(ring.snapshot(),{}, {sampling:{algorithm:'min-max',maxPointsPerSegment:8}}),series:[{id:'sampled',kind:'line',data:ring.snapshot(),sampling:{algorithm:'min-max',maxPointsPerSegment:8}},{id:'culled',kind:'line',data:ring.snapshot(),viewportCulling:true},{id:'custom',kind:'custom',data:[{x:1,y:2},{x:3,y:4}]},{id:'mutable',kind:'scatter',data:[{x:8,y:9}]}]});
 const chart=createChartEngine(cfg(),r,registry);ring.append(row(150));const next=cfg();chart.update(next);const fresh=buildScene(next,registry);assert.deepEqual(chart.getScene(),fresh);assert.deepEqual(chart.hitTest(100,100,Number.MAX_VALUE),createHitIndex(fresh).hitTest(100,100,Number.MAX_VALUE));chart.destroy();
});
test('internal hit slices preserve ordering and row addresses across partially intersected ranges',async()=>{
 const {HitList,arrayHits,lineHits}=await import('../dist/hit-storage.js');
 const ring=new RingBuffer(4);ring.appendMany([{x:1,y:1},{x:2,y:null},{x:3,y:3},{x:4,y:4}]);const data=ring.snapshot(),scene=buildScene(config(data));
 const compact=lineHits(data,'a',[{start:0,end:1},{start:2,end:4}],scene.marks),ordinary=arrayHits(scene.hitTargets),all=new HitList([compact,ordinary]);
 assert.equal(all.length,6);assert.equal(all.rowAt(4),2);assert.equal(all.slice(0,0).length,0);
 const slice=all.slice(1,5);assert.equal(slice.length,4);assert.deepEqual(Array.from({length:4},(_,i)=>slice.at(i)),[...scene.hitTargets,...scene.hitTargets].slice(1,5));
 assert.equal(slice.rowAt(0),2);assert.deepEqual(slice.geometryAt(3),scene.hitTargets[1].geometry);
 assert.throws(()=>lineHits(data,'a',[],scene.marks),/Invalid native line run count/);
 assert.throws(()=>lineHits(data,'a',[{start:0,end:2},{start:2,end:4}],scene.marks),/Invalid native line run/);
});

test('native columnar line and area variants materialize no rows until public access or a winning query',()=>{
 const data=new ColumnarData({x:Float64Array.from({length:100},(_,i)=>i),y:Float64Array.from({length:100},(_,i)=>i%31===30?NaN:i%20),size:Float64Array.from({length:100},(_,i)=>i%2?-0:NaN)});
 for(const kind of ['line','area'])for(const orientation of ['vertical','horizontal'])for(const options of [{},{sampling:{algorithm:'min-max',maxPointsPerSegment:8}},{sampling:{algorithm:'lttb',maxPointsPerSegment:8},viewportCulling:true}]){
  const cfg=config(data,{orientation,xAxis:{domain:[0,100],viewport:[15,80]}},{kind,...options});
  const r=recorder();let chart;
  assert.equal(countReads(()=>{chart=createChartEngine(cfg,r);chart.getFrame();}),0);
  const old=r.scene,fresh=buildScene(cfg),expected=createHitIndex(fresh);
  for(const q of [[100,100,1000],[200,200,6],[350,150,Number.MAX_VALUE]])assert.ok(countReads(()=>assert.deepEqual(chart.hitTest(...q),expected.hitTest(...q)))<=1);
  let hits;assert.equal(countReads(()=>{hits=old.hitTargets;}),fresh.hitTargets.length);
  assert.deepEqual(hits,fresh.hitTargets);assert.equal(countReads(()=>assert.equal(old.hitTargets,hits)),0);
  chart.update({...cfg,width:900});assert.deepEqual(chart.getScene(),buildScene({...cfg,width:900}));assert.deepEqual(old.hitTargets,fresh.hitTargets);chart.destroy();
 }
});
test('all mapped built-ins preserve original row indices, physical geometry and tie order across updates',()=>{
 const columns=(ys)=>new ColumnarData({x:Float64Array.of(10,20,30,40,50,60,70),y:Float64Array.from(ys),size:Float64Array.of(1,2,0,3,4,0,5)});
 const data=columns([2,NaN,4,0,6,NaN,8]),next=columns([3,5,NaN,0,7,9,10]);
 for(const orientation of ['vertical','horizontal'])for(const [kind,options] of [['step-line',{step:'before'}],['step-line',{step:'after'}],['step-line',{step:'middle',viewportCulling:true}],['scatter',{}],['bar',{}],['bubble',{}]]){
  const cfg=d=>config(d,{orientation,xAxis:{domain:[0,100],viewport:[15,80]}},{kind,...options});
  const r=recorder(),chart=createChartEngine(cfg(data),r),old=r.scene;
  const prior=buildScene(cfg(data));
  chart.update(cfg(next));const fresh=buildScene(cfg(next)),expected=createHitIndex(fresh);
  for(const target of fresh.hitTargets){
   const {x,y}=target.geometry;assert.deepEqual(chart.hitTest(x,y,0),expected.hitTest(x,y,0));
  }
  assert.deepEqual(chart.getScene(),fresh);assert.deepEqual(old.hitTargets,prior.hitTargets);
  assert.deepEqual(r.scene.hitTargets.map(t=>t.source.pointIndex),fresh.hitTargets.map(t=>t.source.pointIndex));chart.destroy();
 }
});
test('grouped and stacked immutable bars keep explicit source order without retaining stale composed geometry',()=>{
 const columns=ys=>new ColumnarData({x:Float64Array.of(10,20,30,40),y:Float64Array.from(ys)});
 const a={id:'a',kind:'bar',data:columns([3,NaN,4,0])},b={id:'b',kind:'bar',data:columns([4,5,NaN,-1])};
 for(const barLayout of ['grouped','stacked'])for(const orientation of ['vertical','horizontal']){
  const cfg=series=>config(a.data,{series,barLayout,orientation,yAxis:{domain:[-10,20]}});
  const r=recorder(),chart=createChartEngine(cfg([a,b]),r),old=r.scene;
  const next=cfg([{...b,data:columns([5,2,3,0])},a]);chart.update(next);const fresh=buildScene(next),expected=createHitIndex(fresh);
  assert.equal(countReads(()=>{for(const t of fresh.hitTargets){const {x,y}=t.geometry;assert.deepEqual(chart.hitTest(x,y,5),expected.hitTest(x,y,5));}})<=fresh.hitTargets.length,true);
  assert.equal(countReads(()=>assert.deepEqual(r.scene.hitTargets,fresh.hitTargets)),fresh.hitTargets.length);
  assert.deepEqual(old.hitTargets,buildScene(cfg([a,b])).hitTargets);chart.destroy();
 }
});
test('mapped range copies mappings, drops only sentinel vertices, validates rows and agrees with eager collection',async()=>{
 const {mappedHits}=await import('../dist/hit-storage.js'),{collectCartesianHits}=await import('../dist/hit.js');
 const data=new ColumnarData({x:Float64Array.of(1,2,3),y:Float64Array.of(-0,NaN,3),size:Float64Array.of(NaN,1,-0)});
 const mark={type:'polyline',coordinates:Float64Array.of(0,0,1,1,2,2,3,3,4,4,5,5),color:'red',lineWidth:1};
 const mapping=Uint32Array.of(0xffffffff,2,0xffffffff,0,2,0xffffffff);
 const expected=[
  {source:{kind:'cartesian',seriesId:'x',pointIndex:2,point:{x:3,y:3,size:-0}},geometry:{kind:'point',x:1,y:1}},
  {source:{kind:'cartesian',seriesId:'x',pointIndex:0,point:{x:1,y:-0}},geometry:{kind:'point',x:3,y:3}},
  {source:{kind:'cartesian',seriesId:'x',pointIndex:2,point:{x:3,y:3,size:-0}},geometry:{kind:'point',x:4,y:4}}
 ];
 const eager=[];collectCartesianHits(eager,mark,mapping,{id:'x',kind:'step-line',data});
 assert.deepEqual(eager,expected);
 let range;assert.equal(countReads(()=>{range=mappedHits(data,'x',mark,mapping);}),0);
 mapping.fill(0xffffffff);
 assert.equal(range.length,3);assert.equal(countReads(()=>{for(let i=0;i<range.length;i++){assert.deepEqual(range.geometryAt(i),expected[i].geometry);assert.equal(range.rowAt(i),expected[i].source.pointIndex);}}),0);
 assert.deepEqual(Array.from({length:range.length},(_,i)=>range.at(i)),expected);
 for(const target of Array.from({length:range.length},(_,i)=>range.at(i)))for(const object of [target,target.source,target.source.point,target.geometry])assert.ok(Object.isFrozen(object));
 assert.equal(mappedHits(data,'x',mark,mapping),undefined);
 assert.throws(()=>mappedHits(data,'x',mark,Uint32Array.of(0)),/Invalid pointIndices/);
 for(const bad of [1,3]){const m=new Uint32Array(6).fill(0xffffffff);m[0]=bad;assert.throws(()=>mappedHits(data,'x',mark,m),/non-null point/);}
});
test('custom columnar mappings remain eager and detached, including mutable callback mappings',()=>{
 const data=new ColumnarData({x:Float64Array.of(1,2),y:Float64Array.of(3,4)});
 const mapping=Uint32Array.of(1),registry=createRegistry().register('custom-column',{build(s,c){return [{type:'dots',coordinates:Float64Array.of(c.x.map(1),c.y.map(3)),pointIndices:mapping,radius:2,color:'red'}];}});
 const r=recorder(),cfg=config(data,{}, {kind:'custom-column'});let chart;
 assert.ok(countReads(()=>{chart=createChartEngine(cfg,r,registry);})>=1);
 const old=r.scene;mapping[0]=0;
 assert.equal(old.hitTargets[0].source.pointIndex,1);chart.update(cfg);
 assert.equal(r.scene.hitTargets[0].source.pointIndex,0);assert.equal(old.hitTargets[0].source.pointIndex,1);chart.destroy();
});

test('native hit ranks count source rows strictly before each cutoff without select',async()=>{
 const {HitList,arrayHits,lineHits,scatterHits,barHits,BubbleHitRange,MaskedScatterHitRange,MaskedBarHitRange,rankHitRows}=await import('../dist/hit-storage.js');
 const {RowMask,compactRowSelection}=await import('../dist/row-mask.js');
 const rows=[null,2,3,null,5,6,null,8,null,null,11,null];
 const data=new ColumnarData({x:Float64Array.from(rows,(_,i)=>i),y:Float64Array.from(rows,y=>y??NaN)});
 const indices=rows.flatMap((y,i)=>y===null?[]:[i]),runs=[{start:1,end:3},{start:4,end:6},{start:7,end:8},{start:10,end:11}];
 const lineMarks=runs.map(({start,end})=>end-start===1?{type:'dots',coordinates:new Float64Array(2),radius:3,color:'red'}:{type:'polyline',coordinates:new Float64Array((end-start)*2),lineWidth:1,color:'red'});
 const dots={type:'dots',coordinates:new Float64Array(indices.length*2),radius:3,color:'red'};
 const rects={type:'rects',coordinates:new Float64Array(indices.length*4),color:'red'};
 const circles={type:'circles',coordinates:new Float64Array(indices.length*3),color:'red'};
 const mask=RowMask.fromRows(data.length,Uint32Array.from(indices));
 const ranges=[lineHits(data,'a',runs,lineMarks),scatterHits(data,'a',runs,[dots]),barHits(data,'a',runs,[rects]),new BubbleHitRange(data,'a',circles,mask),new MaskedScatterHitRange(data,'a',dots,mask),new MaskedBarHitRange(data,'a',rects,mask)];
 for(const range of ranges){
  assert.equal(typeof range.rowRank,'function');
  const witness={length:range.length,rowAt(){throw Error('direct rank must not select');},rowRank:range.rowRank.bind(range)};
  const partial=new HitList([range]).slice(1,range.length-1);
  assert.equal(typeof partial.rowRank,'function');
  const fallback=arrayHits(Array.from({length:range.length},(_,i)=>range.at(i)));
  for(let row=0;row<=data.length;row++){
   const expected=indices.filter(i=>i<row).length;
   assert.equal(rankHitRows(witness,row),expected);
   assert.equal(rankHitRows(range,row),expected);
   assert.equal(rankHitRows(fallback,row),expected);
   assert.equal(rankHitRows(partial,row),indices.slice(1,-1).filter(i=>i<row).length);
  }
 }
 const sparseData=new ColumnarData({x:new Float64Array(1024),y:new Float64Array(1024).fill(1)});
 const sparse=compactRowSelection(RowMask.fromRows(1024,Uint32Array.of(0,31,1023)));
 assert.equal(sparse.byteLength,12);
 const sparseRange=new MaskedScatterHitRange(sparseData,'a',{type:'dots',coordinates:new Float64Array(6),radius:1,color:'red'},sparse);
 for(const row of [0,1,31,32,1023,1024])assert.equal(rankHitRows(sparseRange,row),[0,31,1023].filter(i=>i<row).length);
 assert.equal(rankHitRows(lineHits(data,'a',[],[]),data.length),0);
 assert.equal(rankHitRows(arrayHits([]),0),0);
});
