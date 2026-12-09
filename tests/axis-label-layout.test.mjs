import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,buildScene,createChartEngine} from '../dist/index.js';

const base={width:400,height:240,series:[{id:'a',kind:'line',data:[{x:0,y:0},{x:8,y:8}]}],
 xAxis:{domain:[0,8],ticks:9,format:v=>'X'+v},yAxis:{domain:[0,8],ticks:9,format:v=>'Y'+v}};
const visible=ticks=>ticks.filter(t=>t.labelVisible!==false);
const measure=()=>({width:64,height:24});
const plain=ticks=>ticks.map(({labelVisible,...t})=>t);
function check(ticks,dimension,measure,minGap){
 const boxes=visible(ticks).map(t=>[t.position-measure(t.label)[dimension]/2,t.position+measure(t.label)[dimension]/2]).sort((a,b)=>a[0]-b[0]);
 for(let i=1;i<boxes.length;i++)assert.ok(boxes[i][0]-boxes[i-1][1]>=minGap,JSON.stringify(boxes));
}
test('opt-in label layout preserves every tick, mark, axis and hit geometry; density follows available size',()=>{
 const original=buildScene({...base,hitTesting:true}),options={measure,minGap:6};
 const scene=buildScene({...base,hitTesting:true,axisLabelLayout:options});
 assert.deepEqual(plain(scene.xTicks),original.xTicks);assert.deepEqual(plain(scene.yTicks),original.yTicks);
 assert.deepEqual(scene.marks,original.marks);assert.deepEqual(scene.hitTargets,original.hitTargets);
 assert.deepEqual(scene.navigation,original.navigation);assert.deepEqual(scene.plot,original.plot);
 assert.equal(visible(scene.xTicks).length,5);assert.equal(visible(scene.yTicks).length,5);
 assert.equal(scene.valueAxes[0].ticks,scene.yTicks);
 check(scene.xTicks,'width',measure,6);check(scene.yTicks,'height',measure,6);
 assert.ok(scene.xTicks.every(Object.isFrozen)&&Object.isFrozen(scene.xTicks));
 assert.ok(original.xTicks.every(t=>!('labelVisible' in t)));
 const wide=buildScene({...base,width:1000,height:600,axisLabelLayout:options});
 assert.equal(visible(wide.xTicks).length,9);assert.equal(visible(wide.yTicks).length,9);
});
test('label layout respects physical orientation, secondary axes and independent font measurement',()=>{
 const seen=[],options={minGap:4,measure(label,font){assert.equal(this,options);seen.push([label,font]);return {width:64,height:24};}};
 const theme={font:'18px monospace'},yAxes=[{id:'other',domain:[0,8],ticks:9,format:v=>'A'+v}];
 for(const orientation of ['vertical','horizontal']){
  seen.length=0;
  const scene=buildScene({...base,width:640,height:400,orientation,yAxes,theme,axisLabelLayout:options});
  assert.equal(seen.length,27);assert.ok(seen.every(([,font])=>font===theme.font));
  const axis=scene.valueAxes[1];
  check(scene.xTicks,'width',measure,4);check(scene.yTicks,'height',measure,4);
  check(axis.ticks,orientation==='horizontal'?'width':'height',measure,4);
  assert.equal(scene.valueAxes[0].ticks,orientation==='horizontal'?scene.xTicks:scene.yTicks);
  assert.equal(axis.ticks.length,9);
 }
});
test('earliest-finish interval selection yields maximum label cardinality against exhaustive small-axis oracle',()=>{
 let state=17;
 const rand=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32);
 for(let trial=0;trial<150;trial++){
  const n=2+Math.floor(rand()*7),widths=Array.from({length:n},()=>Math.floor(rand()*180));
  const gap=Math.floor(rand()*15),measure=label=>({width:widths[Number(label)]??0,height:0});
  const scene=buildScene({...base,width:300,xAxis:{domain:[0,n-1],ticks:n},series:[],axisLabelLayout:{measure,minGap:gap}});
  const ticks=scene.xTicks,boxes=ticks.map((t,i)=>[t.position-widths[i]/2,t.position+widths[i]/2]);
  let best=0;
  for(let mask=0;mask<2**n;mask++){
   const selected=boxes.filter((_,i)=>mask&(1<<i)).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
   if(selected.every((b,i)=>!i||(b[0]>=selected[i-1][1]&&b[0]-selected[i-1][1]>=gap)))best=Math.max(best,selected.length);
  }
  assert.equal(visible(ticks).length,best);check(ticks,'width',measure,gap);
  assert.deepEqual(buildScene({...base,width:300,xAxis:{domain:[0,n-1],ticks:n},series:[],axisLabelLayout:{measure,minGap:gap}}).xTicks,ticks);
 }
});
test('measurement failures and reentrant callbacks preserve committed model and renderer state',()=>{
 let renders=0;
 const chart=createChartEngine(base,{render(){renders++;},destroy(){}});
 const old=chart.getScene();
 for(const axisLabelLayout of [null,{}, {measure:null},{measure,minGap:-1},{measure,minGap:Infinity},{measure,minGap:null},
  {measure:()=>null},{measure:()=>({width:-1,height:12})},{measure:()=>({width:10,height:NaN})},{measure:()=>({width:'10',height:12})}]){
  assert.throws(()=>chart.update({...base,axisLabelLayout}),/axis label|Axis label/);
  assert.equal(renders,1);assert.deepEqual(chart.getScene(),old);
 }
 const nested={measure(){chart.update(base);return {width:1,height:1};}};
 assert.throws(()=>chart.update({...base,axisLabelLayout:nested}),/busy/);
 assert.equal(renders,1);
 let reads=0,calls=0;
 const options={get measure(){assert.equal(++reads,1);return function(){assert.equal(this,options);calls++;return measure();};}};
 chart.update({...base,axisLabelLayout:options});assert.equal(calls,18);assert.equal(renders,2);
 chart.update(base);assert.deepEqual(chart.getScene(),old);chart.destroy();
});
test('empty tick arrays and zero-sized text are safe; measurement is not retained in scenes',()=>{
 const empty=buildScene({...base,series:[],xAxis:{scale:'category',categories:['A','B'],viewport:[.1,.2]},axisLabelLayout:{measure,minGap:0}});
 assert.equal(empty.xTicks.length,0);
 const zero=buildScene({...base,axisLabelLayout:{measure:()=>({width:0,height:0}),minGap:0}});
 assert.equal(visible(zero.xTicks).length,9);assert.equal(visible(zero.yTicks).length,9);
 assert.equal('axisLabelLayout' in zero,false);
});

// Enumerate the finite feasible sets, rather than reproduce the greedy
// production scheduler. For equal cardinality choose the lexicographically
// earliest sequence in the documented (end,start,ordinal) ordering.
function optimalLabels(boxes,minGap,excluded=new Set()){
 const order=boxes.map((b,i)=>({i,start:b.start,end:b.end})).sort((a,b)=>a.end-b.end||a.start-b.start||a.i-b.i);
 let best=[];
 for(let mask=0;mask<2**boxes.length;mask++){
  const chosen=order.filter(item=>mask&(1<<item.i));
  if(chosen.some(item=>excluded.has(item.i)))continue;
  if(chosen.some((item,i)=>i>0&&item.start-chosen[i-1].end<minGap))continue;
  const rank=chosen.map(item=>order.indexOf(item));
  const earlier=rank.some((r,i)=>r<best[i]&&rank.slice(0,i).every((v,k)=>v===best[k]));
  if(rank.length>best.length||rank.length===best.length&&earlier)best=rank;
 }
 return best.map(i=>order[i].i).sort((a,b)=>a-b);
}
const conflicts=(a,b,g)=>Math.max(a.left-b.right,b.left-a.right,a.top-b.bottom,b.top-a.bottom)<g;
function rectangle(side,position,along,outward){
 const half=along/2;
 switch(side){
  case 'bottom':return {start:position-half,end:position+half,left:position-half,right:position+half,top:390,bottom:390+outward};
  case 'top':return {start:position-half,end:position+half,left:position-half,right:position+half,top:122-outward,bottom:122};
  case 'left':return {start:position-half,end:position+half,left:122-outward,right:122,top:position-half,bottom:position+half};
  case 'right':return {start:position-half,end:position+half,left:390,right:390+outward,top:position-half,bottom:position+half};
 }
 throw new Error('Unexpected side');
}
function axisCollisionFixture(orientation,rotation,metrics,minGap){
 const horizontal=orientation==='horizontal';
 const side={X:horizontal?'left':'bottom',P:horizontal?'bottom':'left',A:horizontal?'top':'right'};
 const positions={X:[128,192,256,320,384],P:horizontal?[128,192,256,320,384]:[384,320,256,192,128],A:horizontal?[128,192,256,320,384]:[384,320,256,192,128]};
 const calls=[];
 const measure=label=>{
  calls.push(label);
  const prefix=label[0],value=Number(label.slice(1)),[along,outward]=metrics[prefix][value];
  const h=side[prefix]==='bottom'||side[prefix]==='top';
  const w=h?along:outward,height=h?outward:along;
  return rotation===0?{width:w,height}:{width:height,height:w};
 };
 const axis=prefix=>({domain:[0,4],ticks:5,format:v=>prefix+v,labelRotation:rotation});
 const spec={width:512,height:512,orientation,series:[],insets:{left:128,right:128,top:128,bottom:128},
  theme:{tickGap:6},xAxis:axis('X'),yAxis:axis('P'),yAxes:[{id:'alt',offset:0,...axis('A')}],
  axisLabelLayout:{measure,minGap,autoInsets:true,avoidCornerCollisions:true}};
 const scene=buildScene(spec);
 assert.deepEqual(scene.plot,{x:128,y:128,width:256,height:256});
 assert.deepEqual(calls, ['X','P','A'].flatMap(prefix=>Array.from({length:5},(_,i)=>prefix+i)));
 const ticks={X:horizontal?scene.yTicks:scene.xTicks,P:scene.valueAxes[0].ticks,A:scene.valueAxes[1].ticks};
 const boxes={};
 for(const prefix of ['X','P','A']){
  assert.deepEqual(ticks[prefix].map(t=>[t.value,t.position,t.label]),positions[prefix].map((p,i)=>[i,p,prefix+i]));
  assert.ok(Object.isFrozen(ticks[prefix])&&ticks[prefix].every(Object.isFrozen));
  boxes[prefix]=positions[prefix].map((p,i)=>rectangle(side[prefix],p,...metrics[prefix][i]));
  if(rotation!==0)for(let i=0;i<5;i++){
   const box=boxes[prefix][i];
   assert.deepEqual(ticks[prefix][i].labelPlacement,{x:(box.left+box.right)/2,y:(box.top+box.bottom)/2,rotation});
  }
 }
 const expectedX=optimalLabels(boxes.X,minGap);
 const indices=t=>t.flatMap((item,i)=>item.labelVisible===false?[]:[i]);
 assert.deepEqual(indices(ticks.X),expectedX);
 let blocked=0,hiddenXOnly=0,restored=0;
 for(const prefix of ['P','A']){
  const excluded=new Set();
  for(let i=0;i<5;i++){
   if(expectedX.some(x=>conflicts(boxes.X[x],boxes[prefix][i],minGap)))excluded.add(i);
   else if(boxes.X.some((b,x)=>!expectedX.includes(x)&&conflicts(b,boxes[prefix][i],minGap)))hiddenXOnly++;
  }
  blocked+=excluded.size;
  const expected=optimalLabels(boxes[prefix],minGap,excluded);
  assert.deepEqual(indices(ticks[prefix]),expected,JSON.stringify({orientation,rotation,minGap,prefix,metrics,excluded:[...excluded]}));
  const unfiltered=optimalLabels(boxes[prefix],minGap);
  restored+=expected.filter(i=>!unfiltered.includes(i)).length;
 }
 return {blocked,hiddenXOnly,restored};
}

test('axis label scheduling follows earliest finish then earliest start even on a reversed physical axis',()=>{
 // Two labels have the same finish: [8,248] and [192,192] are
 // deliberately NOT the tie used here. On the 64px lattice the
 // first two intervals are [64,192] and [192,192].
 // At zero gap both fit when the longer interval is ordered first.
 const metrics={X:[[128,24],[0,24],[0,24],[0,24],[0,24]],
  P:[[0,0],[128,0],[0,0],[0,0],[0,0]],A:Array.from({length:5},()=>[0,0])};
 for(const orientation of ['vertical','horizontal'])for(const rotation of [0,90,-90]){
  axisCollisionFixture(orientation,rotation,metrics,0);
 }
});

test('corner filtering and per-axis label scheduling match independent exhaustive subsets on all sides',()=>{
 let seed=0x5c29f;const next=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed>>>16;};
 const sizes=[0,12,24,64,80,112,128,160,192,224,240],outward=[0,12,24,48,80,112];
 let checked=0,blocked=0,hiddenXOnly=0,restored=0;
 // An oversized first X label finishes after its narrower neighbor.
 // It is hidden before corner filtering and must not hide Y labels.
 const hiddenCorner={X:[[240,112],[0,12],[0,12],[0,12],[0,12]],
  P:Array.from({length:5},()=>[48,48]),A:Array.from({length:5},()=>[48,48])};
 for(const orientation of ['vertical','horizontal'])for(const rotation of [0,90,-90]){
  const result=axisCollisionFixture(orientation,rotation,hiddenCorner,6);
  assert.ok(result.hiddenXOnly>0);
  blocked+=result.blocked;hiddenXOnly+=result.hiddenXOnly;restored+=result.restored;checked++;
  for(let trial=0;trial<48;trial++){
   const metrics=Object.fromEntries(['X','P','A'].map(prefix=>[prefix,Array.from({length:5},()=>[sizes[next()%sizes.length],outward[next()%outward.length]])]));
   const result=axisCollisionFixture(orientation,rotation,metrics,[0,4,8][trial%3]);
   blocked+=result.blocked;hiddenXOnly+=result.hiddenXOnly;restored+=result.restored;checked++;
  }
 }
 assert.equal(checked,294);assert.ok(blocked>0);assert.ok(hiddenXOnly>0);assert.ok(restored>0);
});
