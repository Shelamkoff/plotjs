import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,NO_POINT,createChartEngine,createHitIndex} from '../dist/index.js';
import {RowMask,collectRowSelection} from '../dist/row-mask.js';
import {HitList,arrayHits,lineHits,BubbleHitRange,MaskedBarHitRange,mappedHits,rankHitRows} from '../dist/hit-storage.js';

function columns(rows){
 return new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN),
  size:Float64Array.from(rows,p=>p.size??NaN)});
}
function target(seriesId,pointIndex,point,geometry){
 return {source:{kind:'cartesian',seriesId,pointIndex,point},geometry};
}
function freezeRecord(t){
 return Object.freeze({source:Object.freeze({...t.source,point:Object.freeze({...t.source.point})}),geometry:Object.freeze({...t.geometry})});
}
function mixedRanges(){
 const rows=Array.from({length:12},(_,i)=>({x:i===1?-0:i,
  y:[0,4,5,9,11].includes(i)?null:i===1?-0:2*i,size:i===1?-0:i+1}));
 const data=columns(rows),groups=[];
 const lineRows=[1,2,3,6,7,8,10],runs=[{start:1,end:4},{start:6,end:9},{start:10,end:11}];
 const lineRecords=lineRows.map(i=>target('line',i,rows[i],i===10?
  {kind:'circle',x:2*i+1,y:3*i+2,radius:3}:{kind:'point',x:2*i+1,y:3*i+2}));
 const marks=runs.map(({start,end})=>{
  const coords=[];
  for(let i=start;i<end;i++){
   // Artificial step vertices have deliberately different geometry.
   if(i!==start)coords.push(-i,-i-1,-i-2,-i-3);
   coords.push(2*i+1,3*i+2);
  }
  return end-start===1?{type:'dots',coordinates:Float64Array.from(coords),radius:3,color:'red'}:
   {type:'polyline',coordinates:Float64Array.from(coords),lineWidth:1,color:'red'};
 });
 groups.push({name:'line',range:lineHits(data,'line',runs,marks,3),records:lineRecords,ordered:true});
 const bubbleRows=[2,8,10],bubbleRecords=bubbleRows.map((i,j)=>target('bubble',i,rows[i],
  {kind:'circle',x:50+i,y:100+i,radius:j+1}));
 const mask=RowMask.fromRows(rows.length,Uint32Array.from(bubbleRows));
 groups.push({name:'bubble',range:new BubbleHitRange(data,'bubble',
  {type:'circles',color:'blue',coordinates:Float64Array.from(bubbleRecords.flatMap(({geometry:g})=>[g.x,g.y,g.radius]))},mask),
  records:bubbleRecords,ordered:true});
 const barRows=[1,3,7,10],barRecords=barRows.map((i,j)=>target('bar',i,rows[i],
  {kind:'rect',x:70+i,y:80+i,width:3+j,height:j}));
 groups.push({name:'bar',range:new MaskedBarHitRange(data,'bar',
  {type:'rects',color:'green',coordinates:Float64Array.from(barRecords.flatMap(({geometry:g})=>[g.x,g.y,g.width,g.height]))},
  collectRowSelection(rows.length,barRows.length,add=>barRows.forEach(add))),records:barRecords,ordered:true});
 const mapping=Uint32Array.of(NO_POINT,10,1,NO_POINT,8,10),vertices=[1,2,4,5];
 const mappedRecords=vertices.map(i=>target('mapped',mapping[i],rows[mapping[i]],{kind:'point',x:200+i,y:300+i}));
 const mapped=mappedHits(data,'mapped',{type:'polyline',color:'orange',lineWidth:1,
  coordinates:Float64Array.from(Array.from({length:mapping.length},(_,i)=>[200+i,300+i]).flat())},mapping);
 mapping.fill(NO_POINT);
 groups.push({name:'mapped',range:mapped,records:mappedRecords,ordered:false});
 const eagerRecords=[target('eager',2,rows[2],{kind:'circle',x:99,y:98,radius:2}),
  target('eager',1,rows[1],{kind:'point',x:97,y:96})].map(freezeRecord);
 groups.push({name:'eager',range:arrayHits(eagerRecords),records:eagerRecords,ordered:false});
 return {groups,rows};
}
function observedFixture(){
 const {groups,rows}=mixedRanges(),calls=[],failure=Error('failed to materialize a later hit');
 let armed=false;
 const ranges=groups.map(({name,range})=>({
  length:range.length,
  at(i){calls.push([name,'at',i]);if(armed&&name==='bar'&&i===1)throw failure;return range.at(i);},
  geometryAt(i){calls.push([name,'geometry',i]);return range.geometryAt(i);},
  rowAt(i){calls.push([name,'row',i]);return range.rowAt(i);},
  ...(range.rowRank?{rowRank(row){calls.push([name,'rank',row]);return range.rowRank(row);}}:{})
 }));
 const empty=arrayHits([]),input=[empty,ranges[0],empty,ranges[1],ranges[2],empty,ranges[3],ranges[4],empty];
 const list=new HitList(input);
 input.fill(empty); // Constructor owns its range list.
 const entries=groups.flatMap(({name,records,ordered})=>records.map((record,local)=>({name,record,local,ordered})));
 return {list,ranges,entries,rows,calls,failure,arm(){armed=true;},disarm(){armed=false;}};
}
function route(entry,method){return [entry.name,method,entry.local];}
function verifyView(view,entries,f){
 assert.equal(view.length,entries.length);
 const ordinals=entries.map((_,i)=>i);
 const order=ordinals.flatMap(i=>[i,ordinals.length-i-1]);
 f.calls.length=0;
 for(const i of order){
  const wanted=entries[i];
  assert.deepEqual(view.geometryAt(i),wanted.record.geometry);
  assert.equal(view.rowAt(i),wanted.record.source.pointIndex);
 }
 assert.deepEqual(f.calls,order.flatMap(i=>[route(entries[i],'geometry'),route(entries[i],'row')]));
 if(entries.length&&entries.every(e=>e.name===entries[0].name&&e.ordered)){
  const rows=entries.map(e=>e.record.source.pointIndex);
  f.calls.length=0;
  for(let row=0;row<=f.rows.length;row++)assert.equal(rankHitRows(view,row),rows.filter(i=>i<row).length);
  if(view.rowRank!==undefined){
   assert.deepEqual(f.calls,Array.from({length:f.rows.length+1},(_,row)=>[entries[0].name,'rank',row]));
  }else{
   // A window of a multi-series list need not expose direct rank,
   // even when a nested subwindow happens to contain only one series.
   // Its ordered fallback must still address only that child's rows.
   assert.ok(f.calls.length>0);
   assert.ok(f.calls.every(([name,method,ordinal])=>name===entries[0].name&&method==='row'&&entries.some(e=>e.local===ordinal)));
  }
 }
 f.calls.length=0;
 for(const i of ordinals.slice().reverse()){
  const hit=view.at(i);assert.deepEqual(hit,entries[i].record);
  for(const obj of [hit,hit.source,hit.source.point,hit.geometry])assert.ok(Object.isFrozen(obj));
 }
 assert.deepEqual(f.calls,ordinals.slice().reverse().map(i=>route(entries[i],'at')));
}
test('mixed hit lists route every slice and nested window to the correct child ordinal without eager reads',()=>{
 const f=observedFixture(),{list,entries}=f,n=entries.length;
 assert.equal(n,20);assert.deepEqual(f.calls,[]);
 verifyView(list,entries,f);
 let slices=0,nested=0,crossing=0;
 for(let start=0;start<=n;start++)for(let end=start;end<=n;end++){
  f.calls.length=0;
  const slice=list.slice(start,end),wanted=entries.slice(start,end);
  assert.deepEqual(f.calls,[],'slicing must not read any hit record or geometry');
  if(wanted.length&&wanted.every(e=>e.name===wanted[0].name&&e.ordered))assert.equal(typeof slice.rowRank,'function');
  verifyView(slice,wanted,f);slices++;
  if(new Set(wanted.map(e=>e.name)).size>1)crossing++;
  if(wanted.length>=3){
   f.calls.length=0;
   // Rewrap a partial window as a new independent range list. Its
   // row-rank and geometry offsets must compose, not reset.
   const inner=new HitList([arrayHits([]),slice,arrayHits([])]).slice(1,wanted.length-1);
   assert.deepEqual(f.calls,[]);
   verifyView(inner,wanted.slice(1,-1),f);nested++;
  }
 }
 assert.equal(slices,231);assert.equal(nested,171);assert.ok(crossing>100);
 verifyView(list,entries,f);
});

test('failed hit-list materialization publishes no partial array and retry reads the full ordered list exactly once',()=>{
 const f=observedFixture(),{list,entries,calls,failure}=f;
 f.arm();
 assert.throws(()=>list.materialize(),error=>error===failure);
 const rejected=entries.findIndex(e=>e.name==='bar'&&e.local===1);
 assert.ok(rejected>0);
 assert.deepEqual(calls,entries.slice(0,rejected+1).map(e=>route(e,'at')));
 // Slices can still read geometry/rows without materializing the
 // failed parent, including ranges after the throwing child.
 const tail=list.slice(rejected+1,list.length);verifyView(tail,entries.slice(rejected+1),f);
 f.disarm();calls.length=0;
 const actual=list.materialize();
 assert.deepEqual(actual,entries.map(e=>e.record));
 assert.ok(Array.isArray(actual)&&Object.isFrozen(actual));
 assert.deepEqual(calls,entries.map(e=>route(e,'at')));
 for(const hit of actual)for(const obj of [hit,hit.source,hit.source.point,hit.geometry])assert.ok(Object.isFrozen(obj));
 calls.length=0;
 assert.equal(list.materialize(),actual);
 assert.equal(list.materialize(),actual);
 assert.deepEqual(calls,[],'successful materialization must cache the exact frozen array');
 // Materialization is local to the list. A newly sliced list must
 // not expose a borrowed full parent array or alter its contents.
 const subset=new HitList([list.slice(2,list.length-2)]),records=subset.materialize();
 assert.notEqual(records,actual);assert.ok(Object.isFrozen(records));
 assert.deepEqual(records,entries.slice(2,-2).map(e=>e.record));
 assert.deepEqual(calls,entries.slice(2,-2).map(e=>route(e,'at')));
 calls.length=0;assert.equal(subset.materialize(),records);assert.equal(list.materialize(),actual);
 assert.deepEqual(calls,[]);
});

test('indexed inspection and lazy renderer records remain bound to their own committed or rejected mixed frame',()=>{
 const insets={left:32,right:32,top:32,bottom:32},n=5;
 const initial=[{x:2,y:2,size:10},{x:4,y:4,size:11},{x:6,y:null,size:12},{x:8,y:8,size:13},{x:10,y:10,size:14}];
 const bubbles=[{x:4,y:4,size:4},{x:6,y:6,size:0},{x:8,y:null,size:-1},{x:10,y:10,size:16}];
 const lead=[{x:4,y:4,size:100}],tail=[{x:10,y:10,size:200}];
 for(const snapshotStorage of ['contiguous','segmented']){
  const ring=new RingBuffer(n,{snapshotStorage});ring.appendMany(initial);
  const bubbleData=columns(bubbles),initialData=ring.snapshot();
  const series={
   lead:{id:'lead',kind:'scatter',data:lead,style:{radius:1,fill:'red'}},
   line:{id:'line',kind:'line',data:initialData,style:{radius:2,stroke:'blue',fill:'blue'}},
   bubble:{id:'bubble',kind:'bubble',data:bubbleData,sizeDomainMax:16,style:{radius:4,fill:'green'}},
   tail:{id:'tail',kind:'scatter',data:tail,style:{radius:1,fill:'orange'}}
  };
  const make=(order,data,hiddenIds=[],hitTesting=true)=>({width:192,height:192,insets,
   xAxis:{domain:[0,16],viewport:[0,16]},yAxis:{domain:[0,16],viewport:[0,16]},hitTesting,hiddenIds,
   series:order.map(id=>id==='line'?{...series[id],data}:series[id])});
  function expected(order,lineRows,hidden=[]){
   const rows={lead,line:lineRows,bubble:bubbles,tail},hits=[];
   for(const id of order)if(!hidden.includes(id)){
    for(const [i,p] of rows[id].entries()){
     if(p.y===null||id==='bubble'&&p.size===0)continue;
     const x=32+8*p.x,y=160-8*p.y;
     const singleton=id==='line'&&(i===0||rows[id][i-1].y===null)&&(i===rows[id].length-1||rows[id][i+1].y===null);
     const geometry=id==='line'&&!singleton?{kind:'point',x,y}:
      {kind:'circle',x,y,radius:id==='line'?2:id==='bubble'?(p.size===4?2:4):1};
     hits.push(target(id,i,p,geometry));
    }
   }
   return hits;
  }
  const firstOrder=['lead','line','bubble','tail'],nextOrder=['tail','bubble','lead','line'];
  const first=make(firstOrder,initialData),oldExpected=expected(firstOrder,initial),failure=Error('renderer rejected mixed candidate');
  const nativeAt=ColumnarData.prototype.at,reads=[],rendered=[];
  let chart,fail=false,updates=0,committedFrame,expectedInRender=oldExpected,observedCandidate;
  ColumnarData.prototype.at=function(i){reads.push([this,i]);return nativeAt.call(this,i);};
  try{
   chart=createChartEngine(first,{render(scene){
    rendered.push(scene);
    if(!chart)return;
    const before=reads.length;
    assert.equal(chart.getFrame(),committedFrame);
    assert.equal(chart.getHitTargetCount(),expectedInRender.length);
    assert.equal(reads.length,before);
    if(expectedInRender.length)assert.deepEqual(chart.getHitTargetAt(0),expectedInRender[0]);
    if(fail){observedCandidate=scene.hitTargets;throw failure;}
   },destroy(){}});
   const oldScene=rendered[0];
   assert.equal(reads.length,0);committedFrame=chart.getFrame();
   assert.ok(Object.keys(oldScene).includes('hitTargets'));
   assert.equal(chart.getHitTargetCount(),oldExpected.length);assert.equal(reads.length,0);
   for(const i of [-1,.5,NaN,Infinity,'0',null,oldExpected.length,Number.MAX_SAFE_INTEGER+1])
    assert.equal(chart.getHitTargetAt(i),undefined);
   assert.equal(reads.length,0);
   function inspect(wanted,lineData){
    for(const [i,t] of wanted.entries()){
     reads.length=0;assert.deepEqual(chart.getHitTargetAt(i),t);
     const source=t.source.seriesId==='line'?lineData:t.source.seriesId==='bubble'?bubbleData:undefined;
     assert.deepEqual(reads,source?[[source,t.source.pointIndex]]:[]);
    }
   }
   inspect(oldExpected,initialData);
   chart.on('update',()=>updates++);
   ring.append({x:12,y:12,size:15});const nextData=ring.snapshot(),nextRows=initial.slice(1).concat({x:12,y:12,size:15});
   const candidate=make(nextOrder,nextData),wanted=expected(nextOrder,nextRows);
   reads.length=0;fail=true;
   assert.throws(()=>chart.update(candidate),e=>e===failure);
   assert.equal(chart.getFrame(),committedFrame);assert.equal(updates,0);
   assert.deepEqual(observedCandidate,wanted);assert.ok(Object.isFrozen(observedCandidate));
   const rejectedScene=rendered.at(-1);
   assert.equal(rejectedScene.hitTargets,observedCandidate);
   inspect(oldExpected,initialData);
   const historical=oldScene.hitTargets;
   assert.deepEqual(historical,oldExpected);
   fail=false;reads.length=0;chart.update(candidate);
   assert.equal(updates,1);assert.equal(reads.length,0,'retry must not eagerly materialize new compact records');
   const committed=rendered.at(-1);assert.notEqual(committed,rejectedScene);
   inspect(wanted,nextData);
   const q=[112,80,0],winner=wanted.findLast(t=>t.geometry.x===q[0]&&t.geometry.y===q[1]);
   assert.deepEqual(chart.hitTest(...q),{...winner,distance:0});
   reads.length=0;
   const snapshot=chart.getScene();
   assert.deepEqual(snapshot.hitTargets,wanted);
   assert.deepEqual(reads,wanted.flatMap(t=>t.source.seriesId==='line'?[[nextData,t.source.pointIndex]]:
    t.source.seriesId==='bubble'?[[bubbleData,t.source.pointIndex]]:[]));
   reads.length=0;assert.equal(committed.hitTargets,snapshot.hitTargets);
   const firstCoordinate=committed.marks[0].coordinates[0];
   snapshot.marks[0].coordinates[0]=-999;
   assert.equal(committed.marks[0].coordinates[0],firstCoordinate);
   assert.equal(reads.length,0);
   assert.equal(oldScene.hitTargets,historical);assert.equal(rejectedScene.hitTargets,observedCandidate);
   const oldIndex=createHitIndex(oldScene),oldWinner=oldExpected.findLast(t=>t.geometry.x===q[0]&&t.geometry.y===q[1]);
   assert.deepEqual(oldIndex.hitTest(...q),{...oldWinner,distance:0});
   committedFrame=chart.getFrame();expectedInRender=wanted;
   const hidden=['line'],hiddenExpected=expected(nextOrder,nextRows,hidden);
   chart.update(make(nextOrder,nextData,hidden));assert.equal(updates,2);inspect(hiddenExpected,nextData);
   committedFrame=chart.getFrame();expectedInRender=hiddenExpected;
   chart.update(make(nextOrder,nextData,hidden,false));assert.equal(updates,3);
   assert.throws(()=>chart.getHitTargetCount(),{name:'Error',message:'Hit testing is disabled'});
   assert.throws(()=>chart.getHitTargetAt(-1),{name:'Error',message:'Hit testing is disabled'});
   assert.deepEqual(oldScene.hitTargets,oldExpected);assert.deepEqual(rejectedScene.hitTargets,wanted);
   chart.destroy();
   assert.throws(()=>chart.getHitTargetCount(),{name:'Error',message:'Chart has been destroyed'});
   assert.throws(()=>chart.getHitTargetAt(-1),{name:'Error',message:'Chart has been destroyed'});
  }finally{ColumnarData.prototype.at=nativeAt;chart?.destroy();}
 }
});
