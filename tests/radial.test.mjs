import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildScene,buildRadialScene,createRadialChartEngine} from '../dist/index.js';
const base={width:400,height:300};
const radial=(extra={})=>({...base,kind:'donut',data:[{id:'a',value:1},{id:'b',value:3}],...extra});
const cart=(series,extra={})=>({...base,series:[{id:'a',...series}],...extra});
const tau=2*Math.PI;
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,`${a} != ${b}`);
test('step-line modes use the correct projected corners and retain gaps',()=>{
 const data=[{x:0,y:0},{x:2,y:4},{x:3,y:null},{x:4,y:2}];
 for(const step of ['before','after','middle']){
  const s=buildScene(cart({kind:'step-line',step,data})),x=s.xScale,y=s.yScale;
  const a=x.map(0),b=x.map(2),c=y.map(0),d=y.map(4),m=a+(b-a)/2;
  const expected=step==='before'?[a,c,a,d,b,d]:step==='after'?[a,c,b,c,b,d]:[a,c,m,c,m,d,b,d];
  assert.deepEqual([...s.marks[0].coordinates],expected);assert.equal(s.marks[1].type,'dots');
 }
 assert.throws(()=>buildScene(cart({kind:'step-line',step:'invalid',data})),/step/i);
});
test('bubble area ratio, common maximum, zero size, padding and transpose',()=>{
 const data=[{x:0,y:0,size:1},{x:1,y:4,size:4},{x:2,y:1,size:0},{x:3,y:null}];
 const series={kind:'bubble',data,style:{radius:20},sizeDomainMax:16};
 const v=buildScene(cart(series)),h=buildScene(cart(series,{orientation:'horizontal'}));
 assert.equal(v.marks[0].type,'circles');const [x0,y0,r0,x1,y1,r1]=v.marks[0].coordinates;
 assert.equal(r0,5);assert.equal(r1,10);assert.equal(v.marks[0].coordinates.length,6);
 assert.ok(x0-r0>=v.plot.x&&y1-r1>=v.plot.y);
 const hc=h.marks[0].coordinates;assert.equal(hc[2],r0);assert.equal(hc[5],r1);assert.equal(hc[0],h.xScale.map(0));assert.equal(hc[1],h.yScale.map(0));
 assert.ok(x1+r1<=v.plot.x+v.plot.width&&y0+r0<=v.plot.y+v.plot.height);
 const invalidSize={name:'RangeError',message:'Bubble size must be finite and nonnegative'},
  invalidPoint={name:'TypeError',message:'Invalid point in series a'};
 for(const [size,error] of [[undefined,invalidSize],[NaN,invalidPoint],[Infinity,invalidPoint],[-1,invalidSize],
  [17,{name:'RangeError',message:'Bubble size exceeds sizeDomainMax'}]])
  assert.throws(()=>buildScene(cart({...series,data:[{x:0,y:1,size}]})),error);
 assert.equal(buildScene(cart({kind:'bubble',data:[{x:0,y:0,size:0}]})).marks.length,0);
 const tiny=buildScene(cart({kind:'bubble',data:[{x:0,y:0,size:Number.MIN_VALUE},{x:1,y:1,size:Number.MAX_VALUE}]}));assert.ok(tiny.marks[0].coordinates[2]>0);
});
test('radial values and full revolution; no fake scales or axes',()=>{
 const s=buildRadialScene(radial());assert.equal(s.coordinateSystem,'radial');assert.equal(s.xScale,undefined);assert.equal(s.marks.length,2);
 const [a,b]=s.slices;close(a.sweep,Math.PI/2);close(b.sweep,3*Math.PI/2);close(a.startAngle+a.sweep,b.startAngle);close(a.sweep+b.sweep,tau);
 const [cx,cy,inner,outer,start,sweep]=s.marks[0].coordinates;assert.equal(cx,200);assert.equal(cy,150);close(inner,outer*.6);assert.equal(start,a.startAngle);assert.equal(sweep,a.sweep);
 assert.equal(buildRadialScene(radial({kind:'pie'})).marks[0].coordinates[2],0);
 assert.equal(buildRadialScene(radial({data:[{id:'a',value:0}]})).marks.length,0);
 assert.equal(buildRadialScene(radial({data:[]})).marks.length,0);
});
test('radial overflow and tiny contributions remain explicit; full circle exact',()=>{
 const s=buildRadialScene(radial({data:[{id:'tiny',value:Number.MIN_VALUE},{id:'a',value:Number.MAX_VALUE},{id:'b',value:Number.MAX_VALUE},{id:'zero',value:0}]}));
 assert.equal(s.slices[0].value,Number.MIN_VALUE);assert.equal(s.slices[0].sweep,0);assert.equal(s.slices[3].sweep,0);assert.equal(s.marks.length,2);
 close(s.slices[1].sweep,Math.PI);close(s.slices[2].sweep,Math.PI);
 const full=buildRadialScene(radial({data:[{id:'a',value:Number.MAX_VALUE}]}));assert.equal(full.marks[0].coordinates[5],tau);
});
test('radial validation rejects the invalid field and immutable metadata stays detached',()=>{
 for(const value of [-1,NaN,Infinity])assert.throws(()=>buildRadialScene(radial({data:[{id:'a',value}]})),{name:'RangeError',message:/Radial value/});
 for(const innerRadiusRatio of [0,1,-1,NaN])assert.throws(()=>buildRadialScene(radial({innerRadiusRatio})),{name:'RangeError',message:/inner radius ratio/});
 assert.throws(()=>buildRadialScene(radial({kind:'pie',innerRadiusRatio:.2})),{name:'TypeError',message:/Pie does not accept an inner radius/});
 assert.throws(()=>buildRadialScene(radial({kind:'other'})),{name:'TypeError',message:/Unknown radial kind/});
 assert.throws(()=>buildRadialScene(radial({data:[{id:'a',value:1},{id:'a',value:2}]})),{name:'TypeError',message:/Duplicate radial datum ID/});
 assert.throws(()=>buildRadialScene(radial({startAngle:Infinity})),{name:'RangeError',message:/Start angle/});
 const data=[{id:'a',label:'A',value:1}];const scene=buildRadialScene(radial({data}));data[0].value=3;
 assert.equal(scene.slices[0].value,1);assert.throws(()=>{scene.slices[0].value=3;},TypeError);assert.equal(scene.slices[0].value,1);
});
test('radial validation failures leave frame, geometry, hits and renderer untouched and allow recovery',()=>{
 const initial=radial({startAngle:0,hitTesting:true});let renders=0,disposed=0;
 const c=createRadialChartEngine(initial,{render(){renders++;},destroy(){disposed++;}});
 const updates=[];c.on('update',e=>updates.push(e.frame));
 try{
  const frame=c.getFrame(),scene=c.getScene(),detached=c.getScene(),query=[270,220,0];
  detached.marks[0].coordinates[0]=0;assert.equal(c.getScene().marks[0].coordinates[0],200);
  const hit=c.hitTest(...query),target=c.getHitTargetAt(0);
  assert.equal(hit.source.datum.id,'a');assert.equal(hit.distance,0);assert.equal(c.getHitTargetCount(),2);
  for(const [patch,matcher] of [
   [{data:[{id:'a',value:1},{id:'b',value:-1}]},{name:'RangeError',message:/Radial value/}],
   [{data:[{id:'a',value:1},{id:'a',value:2}]},{name:'TypeError',message:/Duplicate radial datum ID/}],
   [{innerRadiusRatio:1},{name:'RangeError',message:/inner radius ratio/}],
   [{startAngle:Infinity},{name:'RangeError',message:/Start angle/}],
   [{kind:'pie',innerRadiusRatio:.2},{name:'TypeError',message:/Pie does not accept an inner radius/}]
  ]){
   assert.throws(()=>c.update({...initial,width:600,...patch}),matcher);
   assert.equal(renders,1,'invalid candidate must not render');assert.equal(disposed,0);assert.deepEqual(updates,[]);
   assert.equal(c.getFrame(),frame);assert.deepEqual(c.getScene(),scene);
   assert.equal(c.getHitTargetCount(),2);assert.deepEqual(c.getHitTargetAt(0),target);assert.deepEqual(c.hitTest(...query),hit);
  }
  c.update({...initial,data:[{id:'c',value:2},{id:'d',value:2}]});
  assert.equal(renders,2);assert.deepEqual(updates,[c.getFrame()]);assert.notEqual(c.getFrame(),frame);
  assert.equal(c.hitTest(...query).source.datum.id,'c');assert.equal(c.getHitTargetAt(0).source.datum.value,2);
  c.update({...initial,data:[]});assert.equal(renders,3);assert.equal(c.getScene().marks.length,0);assert.equal(c.getHitTargetCount(),0);assert.equal(c.hitTest(...query),undefined);
 }finally{c.destroy();}
 c.destroy();assert.equal(disposed,1);assert.throws(()=>c.getScene(),/destroyed/);
});
test('seeded extreme radial proportions never overflow and remain monotone',()=>{
 let seed=9421;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
 for(let trial=0;trial<1000;trial++){
  const data=Array.from({length:1+Math.floor(random()*20)},(_,i)=>({id:String(i),value:random()<.2?0:10**(-323+random()*631)}));
  const s=buildRadialScene(radial({data,startAngle:(random()-.5)*100}));
  assert.equal(s.slices.length,data.length);
  let sum=0,previous=-Infinity;
  for(const [i,slice] of s.slices.entries()){
   assert.equal(slice.value,data[i].value);assert.ok(slice.sweep>=0&&slice.sweep<=tau);assert.ok(slice.startAngle>=previous);previous=slice.startAngle;sum+=slice.sweep;
   if(slice.value===0)assert.equal(slice.sweep,0);
  }
  close(sum,data.some(p=>p.value>0)?tau:0);
 }
});
test('radial normalization, too-small layout and empty cases',()=>{
 const s=buildRadialScene(radial({startAngle:-Number.MIN_VALUE}));assert.equal(s.slices[0].startAngle,0);
 assert.throws(()=>buildRadialScene(radial({width:Number.MIN_VALUE,height:Number.MIN_VALUE,insets:{top:0,bottom:0,left:0,right:0}})),/layout/);
 assert.throws(()=>buildRadialScene(radial({innerRadiusRatio:Number.MIN_VALUE,width:33,height:33})),/layout/);
 assert.throws(()=>buildRadialScene(radial({data:[{id:'a',value:1,label:3}]})),/label/);
 assert.throws(()=>buildRadialScene(radial({data:{}})),/array/);
});
test('custom Y padding validation and bubble padding exhaustion',async()=>{
 const {createRegistry}=await import('../dist/index.js');
 const spec=cart({kind:'custom',data:[]});
 for(const yPadding of [-1,NaN,Infinity])assert.throws(()=>buildScene(spec,createRegistry().register('custom',{measure:()=>({yPadding}),build:()=>[]})),/Y padding/);
 assert.throws(()=>buildScene(cart({kind:'bubble',data:[{x:0,y:1,size:1}],style:{radius:130}})),/padding/);
});

test('extreme start angles do not create a sector beyond the representable final boundary',()=>{
 for(const angle of [2*Math.PI-Number.EPSILON*4,2*Math.PI-Number.EPSILON*8,Math.PI,-Math.PI/2]){
  for(const value of [Number.EPSILON/2,Number.EPSILON,Number.EPSILON*2,Number.EPSILON*4]){
   const s=buildRadialScene(radial({startAngle:angle,data:[{id:'large',value:1},{id:'small',value}]}));
   for(const m of s.marks)assert.ok(m.coordinates[4]<4*Math.PI&&m.coordinates[5]>0);
   close(s.slices.reduce((total,x)=>total+x.sweep,0),tau);
  }
 }
});

test('radial datum capture uses one observed value for proportions and immutable hit metadata',()=>{
 for(const kind of ['pie','donut']){
  const reads=new Map();
  function observed(id,values){return {id,get value(){const n=reads.get(id)??0;reads.set(id,n+1);return values[Math.min(n,values.length-1)];}};}
  const cfg={kind,width:400,height:300,startAngle:0,hitTesting:true,hiddenIds:['hidden']};
  const source=[{id:'steady',value:2},observed('reactive',[2,2,0,2]),observed('hidden',[7,11]),observed('zero',[-0,0,0,5])];
  const plain=[{id:'steady',value:2},{id:'reactive',value:2},{id:'hidden',value:7},{id:'zero',value:0}];
  const scene=buildRadialScene({...cfg,data:source});
  assert.deepEqual(scene,buildRadialScene({...cfg,data:plain}));
  assert.deepEqual([...reads],[['reactive',1],['hidden',1],['zero',1]]);
  assert.deepEqual(scene.slices.map(s=>[s.value,s.sweep]),[[2,Math.PI],[2,Math.PI],[7,0],[0,0]]);
  assert.equal(scene.hitTargets.length,2);
  assert.deepEqual(scene.hitTargets.map(hit=>[hit.source.datum.id,hit.source.datum.value]),[['steady',2],['reactive',2]]);
 }
});

test('failed radial render retains the committed frame and retries a freshly captured datum snapshot',()=>{
 const cfg={kind:'donut',width:400,height:300,startAngle:0,hitTesting:true};
 const initial={...cfg,data:[{id:'initial',value:1}]};
 let failing=false,renders=0,updates=0;
 const failure=Error('render refused');
 const chart=createRadialChartEngine(initial,{
  render(){renders++;if(failing)throw failure;},
  destroy(){}
 });
 chart.on('update',()=>updates++);
 const frame=chart.getFrame(),scene=chart.getScene(),hit=chart.hitTest(300,150,0),target=chart.getHitTargetAt(0);
 function candidate(){
  let reads=0;
  const spec={...cfg,data:[{id:'steady',value:2},{id:'reactive',get value(){return ++reads===3?0:2;}}]};
  return {spec,reads:()=>reads};
 }
 try{
  let invalidReads=0;
  assert.throws(()=>chart.update({...cfg,data:[{id:'invalid',get value(){return ++invalidReads===1?-1:2;}}]}),/Radial value/);
  assert.equal(invalidReads,1);
  assert.equal(renders,1);
  assert.equal(chart.getFrame(),frame);
  failing=true;
  const rejected=candidate();
  assert.throws(()=>chart.update(rejected.spec),error=>error===failure);
  assert.equal(rejected.reads(),1);
  assert.equal(chart.getFrame(),frame);
  assert.deepEqual(chart.getScene(),scene);
  assert.deepEqual(chart.getHitTargetAt(0),target);
  assert.deepEqual(chart.hitTest(300,150,0),hit);
  assert.equal(updates,0);
  failing=false;
  const accepted=candidate();
  chart.update(accepted.spec);
  assert.equal(accepted.reads(),1);
  assert.equal(updates,1);
  assert.equal(renders,3);
  assert.deepEqual(chart.getScene(),buildRadialScene({...cfg,data:[{id:'steady',value:2},{id:'reactive',value:2}]}));
  assert.equal(chart.getHitTargetCount(),2);
  assert.equal(chart.getHitTargetAt(1).source.datum.id,'reactive');
  assert.equal(chart.hitTest(200,50,0).source.datum.id,'reactive');
 }finally{chart.destroy();}
});
