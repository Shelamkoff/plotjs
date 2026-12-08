import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,createChartEngine} from '../dist/index.js';
import {DenseCells} from '../dist/hit-dense.js';

if(typeof globalThis.gc!=='function')throw Error('Run with --expose-gc');
const originalRecord=DenseCells.prototype.record,originalGet=DenseCells.prototype.get;
let recording;
const observed=new WeakSet();
DenseCells.prototype.record=function(id,bucket,start,end,base,targets){
 originalRecord.call(this,id,bucket,start,end,base,targets);
 const tree=originalGet.call(this,id);
 if(recording&&tree&&!observed.has(tree)){
  observed.add(tree);
  recording.push({tree:new WeakRef(tree),cache:new WeakRef(this),range:new WeakRef(targets)});
 }
};
async function collect(){
 // Do not dereference weak handles during collection. A deref keeps its
 // target alive until the current job ends.
 for(let i=0;i<8;i++){await new Promise(resolve=>setImmediate(resolve));globalThis.gc();}
 await new Promise(resolve=>setImmediate(resolve));
}
const memory=()=>{
 const {heapUsed,arrayBuffers,rss}=process.memoryUsage();
 return {heapMiB:heapUsed/2**20,arrayBufferMiB:arrayBuffers/2**20,rssMiB:rss/2**20};
};
const row=i=>({x:.61+(i%997)*1e-8,y:.63+(i%991)*1e-8,size:i});
function start(capacity){
 const ring=new RingBuffer(capacity),sources=[],frames=[],marks=[],trees=[];
 ring.appendMany(Array.from({length:capacity},(_,i)=>row(i)));
 let rendered,fail=false,ordinal=capacity;
 const renderer={render(scene){if(fail)throw Error('device');rendered=scene;},destroy(){rendered=undefined;}};
 function spec(){
  const data=ring.snapshot();
  sources.push(new WeakRef(data));
  return {width:1000,height:500,xAxis:{domain:[0,1]},yAxis:{domain:[0,1]},hitTesting:true,series:[{id:'a',kind:'line',data}]};
 }
 const chart=createChartEngine(spec(),renderer);
 function trackFrame(){
  frames.push(new WeakRef(rendered));marks.push(new WeakRef(rendered.marks[0]));
 }
 trackFrame();
 const p=chart.getFrame().plot,q=[p.x+p.width*.1,p.y+p.height*.1,Number.MAX_VALUE];
 function warm(){
  const before=trees.length;
  recording=trees;
  try{
   const first=chart.hitTest(...q);
   assert.ok(first&&first.distance>0,'Expected a positive-distance cluster hit');
   assert.deepEqual(chart.hitTest(...q),first);
   assert.deepEqual(chart.hitTest(...q),first);
  }finally{recording=undefined;}
  assert.equal(trees.length,before+1,'Expected a real warmed refinement');
 }
 function advance(batch){
  ring.appendMany(Array.from({length:batch},(_,i)=>row(ordinal+i)));ordinal+=batch;
  chart.update(spec());trackFrame();
 }
 function failUpdate(){
  const old=chart.hitTest(...q),frame=rendered;
  ring.append(row(ordinal++));
  fail=true;
  try{assert.throws(()=>chart.update(spec()),/device/);}
  finally{fail=false;}
  assert.equal(rendered,frame);
  assert.deepEqual(chart.hitTest(...q),old);
  // Commit that exact snapshot, without claiming the rejected frame.
  chart.update(spec());trackFrame();
 }
 return {chart,ring,sources,frames,marks,trees,warm,advance,failUpdate};
}
function liveRefs(refs){return refs.reduce((n,ref)=>n+(ref.deref()===undefined?0:1),0);}
function oldTreeRefs(trees){return trees.slice(0,-1).flatMap(t=>[t.tree,t.cache,t.range]);}
async function phase(capacity){
 const state=start(capacity);
 state.warm();
 await collect();const initial=memory();
 const steps=24;
 for(let i=1;i<=steps;i++){
  if(i===12)state.failUpdate();else state.advance(1+i%13);
  // Large grids detach the seed across an unqueried frame. The old
  // query-local tree/range must be collectable even before the next query.
  if(i===1&&capacity>=65536){
   await collect();
   assert.equal(liveRefs(state.trees.flatMap(t=>[t.tree,t.cache,t.range])),0,'Detached seed retained the previous query tree');
   assert.equal(liveRefs(state.sources.slice(0,-1)),0,'Detached seed retained the previous source');
  }
  if(i%3===0)state.warm();
 }
 await collect();
 const historical={sources:liveRefs(state.sources.slice(0,-1)),frames:liveRefs(state.frames.slice(0,-1)),marks:liveRefs(state.marks.slice(0,-1)),treeObjects:liveRefs(oldTreeRefs(state.trees))};
 assert.deepEqual(historical,{sources:0,frames:0,marks:0,treeObjects:0},'Historical frame/index retained');
 const active=memory(),treeCount=state.trees.length;
 assert.equal(treeCount,1+steps/3);
 assert.equal(liveRefs([state.trees.at(-1).tree]),1,'Current tree must remain active');
 state.chart.destroy();state.ring.clear();
 await collect();
 const afterDestroy={sources:liveRefs(state.sources),frames:liveRefs(state.frames),marks:liveRefs(state.marks),treeObjects:liveRefs(state.trees.flatMap(t=>[t.tree,t.cache,t.range]))};
 assert.deepEqual(afterDestroy,{sources:0,frames:0,marks:0,treeObjects:0},'Destroyed retained chart still owns state');
 assert.throws(()=>state.chart.getFrame(),/destroyed/);
 console.log('PLOTJS_DENSE_RELEASE '+JSON.stringify({node:process.version,capacity,steps,treeCount,historical,afterDestroy,initial,active,released:memory(),allCollected:true}));
}
try{for(const capacity of [16384,70000])await phase(capacity);}
finally{DenseCells.prototype.record=originalRecord;recording=undefined;}
