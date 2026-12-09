import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,createChartEngine,createHitIndex} from '../dist/index.js';

const rows=[{x:0,y:0},{x:2,y:2},{x:3,y:4}];
const axisIds=['x','primary','alt'];
const values=(category,id)=>category&&id==='x'?[0,1,2,3]:[0,1,2,3,4];
function sources(){
 const result=[['columns',new ColumnarData({x:Float64Array.of(0,2,3),y:Float64Array.of(0,2,4)})]];
 for(const snapshotStorage of ['contiguous','segmented']){
  const ring=new RingBuffer(rows.length,{snapshotStorage});ring.append({x:9,y:null});ring.appendMany(rows);
  const data=ring.snapshot();assert.deepEqual([...data],rows);result.push([snapshotStorage,data]);
 }
 return result;
}
function fixture(data,orientation,category){
 // The same formatter objects remain in the same spec for every update.
 // Only their captured state changes. Duplicate labels are intentional.
 const state={prefix:'old',repeated:false,failure:undefined};
 const calls=Object.fromEntries(axisIds.map(id=>[id,[]]));
 const format=id=>value=>{
  calls[id].push(value);
  if(state.failure?.id===id&&value===values(category,id).at(-1)){
   if(state.failure.error)throw state.failure.error;
   return 42;
  }
  return state.repeated?state.prefix+' '+id:state.prefix+' '+id+' '+value;
 };
 const numeric=id=>({domain:[0,4],viewport:[0,4],ticks:5,format:format(id)});
 const spec={width:192,height:192,insets:{top:32,right:32,bottom:32,left:32},orientation,hitTesting:true,
  xAxis:category?{scale:'category',categories:['A','B','C','D'],ticks:4,format:format('x')}:numeric('x'),
  yAxis:numeric('primary'),yAxes:[{id:'alt',...numeric('alt')}],series:[{id:'a',kind:'scatter',data,yAxis:'alt',style:{radius:2,fill:'red'}}]};
 let scene,renders=0,updates=0,disposed=0;
 const chart=createChartEngine(spec,{render(s){scene=s;renders++;},destroy(){disposed++;}});chart.on('update',()=>updates++);
 return {chart,spec,state,calls,get scene(){return scene;},counts:()=>[renders,updates,disposed]};
}
function reset(f){for(const id of axisIds)f.calls[id].length=0;}
function verifyCalls(f,category){for(const id of axisIds)assert.deepEqual(f.calls[id],values(category,id),id+' formatter inputs');}
function verify(scene,index,orientation,category,prefix,repeated=false){
 const horizontal=orientation==='horizontal';
 const tickPositions=id=>id==='x'?(category?[48,80,112,144]:[32,64,96,128,160]):horizontal?[32,64,96,128,160]:[160,128,96,64,32];
 const expectedTicks=id=>values(category,id).map((value,i)=>({value,position:tickPositions(id)[i],label:prefix+' '+id+(repeated?'':' '+value)}));
 assert.deepEqual(scene.plot,{x:32,y:32,width:128,height:128});
 assert.deepEqual(scene[horizontal?'yTicks':'xTicks'],expectedTicks('x'));
 assert.deepEqual(scene[horizontal?'xTicks':'yTicks'],expectedTicks('primary'));
 assert.deepEqual(scene.valueAxes.map(({id,ticks})=>[id,ticks]),[['primary',expectedTicks('primary')],['alt',expectedTicks('alt')]]);
 const expected=rows.map((point,pointIndex)=>{
  const along=tickPositions('x')[point.x],value=tickPositions('alt')[point.y];
  const [x,y]=horizontal?[value,along]:[along,value];
  return {source:{kind:'cartesian',seriesId:'a',pointIndex,point},geometry:{kind:'circle',x,y,radius:2}};
 });
 assert.deepEqual(scene.marks.map(m=>[m.type,m.color,m.radius,m.coordinates]),[['dots','red',2,Float64Array.from(expected.flatMap(t=>[t.geometry.x,t.geometry.y]))]]);
 assert.deepEqual(scene.hitTargets,expected);
 for(const t of expected)assert.deepEqual(index.hitTest(t.geometry.x,t.geometry.y,0),{...t,distance:0});
 return expected;
}

test('unchanged geometry reruns custom formatters and preserves intentional duplicate labels on every logical axis',()=>{
 let checked=0;
 for(const [,data] of sources())for(const orientation of ['vertical','horizontal'])for(const category of [false,true]){
  const f=fixture(data,orientation,category),{chart,state,spec}=f;
  try{
   const first=chart.getScene(),oldIndex=createHitIndex(first),mark=f.scene.marks[0];
   verify(first,chart,orientation,category,'old');verifyCalls(f,category);
   for(const [prefix,repeated] of [['shared',true],['again',false],['last',true]]){
    reset(f);state.prefix=prefix;state.repeated=repeated;chart.update(spec);
    verifyCalls(f,category);verify(chart.getScene(),chart,orientation,category,prefix,repeated);
    assert.equal(f.scene.marks[0],mark,'formatting alone does not invalidate geometry');
    verify(first,oldIndex,orientation,category,'old');
   }
   assert.deepEqual(f.counts(),[4,3,0]);checked++;
  }finally{chart.destroy();}
  assert.equal(f.counts()[2],1);
 }
 assert.equal(checked,12);
});

test('a non-string result or thrown error at the final tick of any formatter rejects a same-geometry update atomically',()=>{
 let checked=0;
 for(const [,data] of sources())for(const orientation of ['vertical','horizontal'])for(const category of [false,true]){
  const f=fixture(data,orientation,category),{chart,state,spec}=f;
  try{
   const frame=chart.getFrame(),scene=chart.getScene(),mark=f.scene.marks[0],targets=verify(scene,chart,orientation,category,'old');
   const originalIndex=createHitIndex(scene);
   for(const id of axisIds)for(const throws of [false,true]){
    const error=new Error('formatter rejected '+id);reset(f);state.failure={id,...(throws?{error}:{})};
    const matches=throws?e=>e===error:{name:'TypeError',message:'Axis formatter must return a string'};
    assert.throws(()=>chart.update(spec),matches);
    assert.deepEqual(f.calls[id],values(category,id),'failure is reached at the last tick');
    assert.deepEqual(f.counts(),[1,0,0]);assert.equal(chart.getFrame(),frame);assert.deepEqual(chart.getScene(),scene);
    assert.equal(f.scene.marks[0],mark);assert.equal(chart.getHitTargetCount(),targets.length);
    for(const [i,t] of targets.entries()){
     assert.deepEqual(chart.getHitTargetAt(i),t);
     assert.deepEqual(chart.hitTest(t.geometry.x,t.geometry.y,0),{...t,distance:0});
    }
    checked++;
   }
   reset(f);state.failure=undefined;state.prefix='recovered';chart.update(spec);
   verifyCalls(f,category);verify(chart.getScene(),chart,orientation,category,'recovered');verify(scene,originalIndex,orientation,category,'old');
   assert.deepEqual(f.counts(),[2,1,0]);assert.notEqual(chart.getFrame(),frame);assert.equal(f.scene.marks[0],mark);
  }finally{chart.destroy();}
  assert.equal(f.counts()[2],1);
 }
 assert.equal(checked,72);
});
