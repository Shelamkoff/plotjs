// Small, deterministic witnesses for mutation jobs previously interrupted
// by runner shutdowns during broad suites. Broad oracle and engine
// integration suites remain part of the normal test gate.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,createRegistry,buildScene,createChartEngine} from '../dist/index.js';
import {orderedStack,INDEPENDENT_X} from '../dist/ordered-stack.js';
import {buildCachedScene} from '../dist/scene.js';
import {sameGeometryKey} from '../dist/geometry-cache.js';
import {columnarSummary,countColumnarVisibleRange} from '../dist/data.js';

test('ordered stack assigns a shared ordinal even to a category present in exactly two members',()=>{
 const n=16384;
 const a=new ColumnarData({x:Float64Array.from({length:n},(_,i)=>i-n+1),y:new Float64Array(n).fill(1)});
 const b=new ColumnarData({x:Float64Array.from({length:n},(_,i)=>i===0?-0:i),y:Float64Array.from({length:n},(_,i)=>i===0?NaN:2)});
 const c=new ColumnarData({x:Float64Array.of(-1,0,1),y:Float64Array.of(3,3,3)});
 // Signed zeros compare as one X category, including missing Y.
 // With only two members, the single shared category must have ordinal 0.
 const p=orderedStack([{id:'a',data:a},{id:'b',data:b}]);
 assert.ok(p);assert.equal(p.shared,1);
 assert.equal(p.rows.get(a)[n-1],0);assert.equal(p.rows.get(b)[0],0);
 assert.equal(p.rows.get(a)[n-2],INDEPENDENT_X);assert.equal(p.rows.get(b)[1],INDEPENDENT_X);
 const q=orderedStack([{id:'a',data:a},{id:'b',data:b},{id:'c',data:c}]);
 assert.ok(q);assert.equal(q.shared,3);
 assert.equal(q.rows.get(a)[n-2],0);assert.equal(q.rows.get(c)[0],0);
 assert.equal(q.rows.get(a)[n-1],1);assert.equal(q.rows.get(b)[0],1);assert.equal(q.rows.get(c)[1],1);
 assert.equal(q.rows.get(b)[1],2);assert.equal(q.rows.get(c)[2],2);
});
test('exact geometry cache rejects changed stack lineage when the member source and projection are identical',()=>{
 const data=y=>new ColumnarData({x:Float64Array.of(1),y:Float64Array.of(y)});
 const a=data(2),changed=data(4),b=data(3),registry=createRegistry();
 const spec=first=>({width:800,height:450,xAxis:{domain:[0,2]},yAxis:{domain:[-10,10]},barLayout:'stacked',hitTesting:true,series:[{id:'a',kind:'bar',data:first},{id:'b',kind:'bar',data:b}]});
 const prior=buildCachedScene(spec(a),registry),nextSpec=spec(changed);
 const next=buildCachedScene(nextSpec,registry,prior),oldKey=prior.geometry.get('b').key,newKey=next.geometry.get('b').key;
 assert.equal(oldKey[0],newKey[0]);
 assert.equal(oldKey.length,newKey.length);
 for(let i=0;i<oldKey.length-1;i++)assert.ok(Object.is(oldKey[i],newKey[i]));
 assert.notEqual(prior.stacks.get('a').members[1].lineage,next.stacks.get('a').members[1].lineage);
 assert.equal(sameGeometryKey(oldKey,newKey),false);
 assert.notEqual(next.scene.marks[1],prior.scene.marks[1]);
 assert.deepEqual(next.scene,buildScene(nextSpec,registry));
});

test('column summary counts missing-row X and equal X in a nondecreasing run',()=>{
 const data=new ColumnarData({x:Float64Array.of(-12,2,2,3,99),y:Float64Array.of(NaN,1,0,2,NaN)});
 const summary=columnarSummary(data);
 assert.deepEqual(summary.x.bounds,[-12,99]);
 assert.deepEqual(summary.y.bounds,[0,2]);
 assert.equal(summary.visibleCount,3);
 assert.deepEqual(summary.runs,[{start:1,end:4,ascending:true}]);
});

test('column summary keeps exactly the documented run-table limit before discarding only runs',()=>{
 const limit=16384;
 for(const count of [limit,limit+1]){
  const n=2*count-1;
  const data=new ColumnarData({x:Float64Array.from({length:n},(_,i)=>i),y:Float64Array.from({length:n},(_,i)=>i%2?NaN:1)});
  const s=columnarSummary(data);
  assert.equal(s.visibleCount,count);assert.deepEqual(s.x.bounds,[0,n-1]);
  if(count===limit){
   assert.equal(s.runs?.length,limit);
   for(let i=0;i<limit;i++)assert.deepEqual(s.runs[i],{start:i*2,end:i*2+1,ascending:true});
  }else assert.equal(s.runs,undefined);
 }
});

const literalConfig=(kind,data,options={})=>({width:192,height:192,insets:{left:32,right:32,top:32,bottom:32},
 xAxis:{domain:[0,16],viewport:[0,16]},yAxis:{domain:[0,16],viewport:[0,16]},hitTesting:true,
 series:[{id:'a',kind,data,style:{radius:4,fill:'red'},...options}]});
const literalTarget=(point,pointIndex,radius)=>({source:{kind:'cartesian',seriesId:'a',pointIndex,point},
 geometry:{kind:'circle',x:32+8*point.x,y:160-8*point.y,radius}});

test('compact and explicit native Bubble mappings preserve source indices across missing and zero rows',()=>{
 const points=[{x:2,y:4,size:16},{x:4,y:null,size:-1},{x:6,y:8,size:0},{x:8,y:10,size:4}];
 const data=new ColumnarData({x:Float64Array.from(points,p=>p.x),y:Float64Array.from(points,p=>p.y??NaN),size:Float64Array.from(points,p=>p.size)});
 const cfg=literalConfig('bubble',data,{sizeDomainMax:16});
 const wanted=[literalTarget(points[0],0,4),literalTarget(points[3],3,2)];
 const chart=createChartEngine(cfg,{render(){},destroy(){}});
 try{
  assert.equal(chart.getHitTargetCount(),2);
  assert.deepEqual(chart.getHitTargetAt(0),wanted[0]);assert.deepEqual(chart.getHitTargetAt(1),wanted[1]);
  assert.deepEqual(chart.getScene().hitTargets,wanted);
  assert.deepEqual(chart.hitTest(96,80,0),{...wanted[1],distance:0});
  assert.deepEqual(buildScene(cfg).hitTargets,wanted);
 }finally{chart.destroy();}
});

test('segmented visible range includes the last visible row of each physical fragment',()=>{
 const ring=new RingBuffer(5,{snapshotStorage:'segmented'});
 ring.appendMany([{x:1,y:1},{x:2,y:null},{x:3,y:-0},{x:4,y:null},{x:5,y:2}]);
 ring.append({x:6,y:null});
 const data=ring.snapshot();
 assert.deepEqual([...data].map(p=>p.y),[null,-0,null,2,null]);
 for(const [a,b,count] of [[0,2,1],[1,4,2],[3,5,1],[3,4,1],[4,5,0],[0,0,0],[0,5,2]])
  assert.equal(countColumnarVisibleRange(data,a,b),count,'range ['+a+','+b+')');
});

test('dense scatter FIFO cannot reuse a mark solely because the visible count is unchanged',()=>{
 const ring=new RingBuffer(4),rows=Array.from({length:5},(_,i)=>({x:i+1,y:2*i+1}));
 ring.appendMany(rows.slice(0,4));
 const chart=createChartEngine(literalConfig('scatter',ring.snapshot()),{render(){},destroy(){}});
 try{
  const old=rows.slice(0,4).map((p,i)=>literalTarget(p,i,4));
  const saved=chart.getScene();assert.deepEqual(saved.hitTargets,old);
  ring.append(rows[4]);chart.update(literalConfig('scatter',ring.snapshot()));
  const wanted=rows.slice(1).map((p,i)=>literalTarget(p,i,4));
  const scene=chart.getScene();
  assert.deepEqual(scene.marks,[{type:'dots',color:'red',radius:4,coordinates:Float64Array.from(wanted.flatMap(({geometry:g})=>[g.x,g.y]))}]);
  assert.deepEqual(scene.hitTargets,wanted);assert.deepEqual(saved.hitTargets,old);
  assert.equal(chart.hitTest(40,152,0),undefined);
  assert.deepEqual(chart.hitTest(72,88,0),{...wanted[3],distance:0});
 }finally{chart.destroy();}
});
