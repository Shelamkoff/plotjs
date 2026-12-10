import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,createChartEngine,createHitIndex,buildScene} from '../dist/index.js';
import {columnarBubbleSizes,columnarBubbleVisibility} from '../dist/bubble-size.js';

const m=Number.MIN_VALUE;
const insets={top:32,right:32,bottom:32,left:32};
function sources(rows){
 const column=new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN),size:Float64Array.from(rows,p=>p.size??NaN)});
 const result=[column];
 for(const snapshotStorage of ['contiguous','segmented']){
  const ring=new RingBuffer(rows.length,{snapshotStorage});ring.append({x:0,y:null});ring.appendMany(rows);
  const data=ring.snapshot();assert.deepEqual([...data],rows);result.push(data);
 }
 return result;
}
function config(data,orientation,hitTesting,style,sizeDomainMax){
 return {width:192,height:192,insets,orientation,hitTesting,xAxis:{domain:[0,16],viewport:[0,16]},yAxis:{domain:[0,16],viewport:[0,16]},
  series:[{id:'a',kind:'bubble',data,style,sizeDomainMax}]};
}
function center(point,orientation){return orientation==='horizontal'?[32+8*point.y,32+8*point.x]:[32+8*point.x,160-8*point.y];}
function expected(rows,radii,orientation){
 const hits=[],coordinates=[];
 for(const [pointIndex,point] of rows.entries()){
  const radius=radii[pointIndex];if(radius===0)continue;
  assert.ok(point.y!==null&&radius>0);
  const [x,y]=center(point,orientation);coordinates.push(x,y,radius);
  hits.push({source:{kind:'cartesian',seriesId:'a',pointIndex,point},geometry:{kind:'circle',x,y,radius}});
 }
 return {hits,marks:coordinates.length?[{type:'circles',color:'red',coordinates:Float64Array.from(coordinates)}]:[]};
}
function verify(scene,wanted,hitTesting){
 assert.deepEqual(scene.plot,{x:32,y:32,width:128,height:128});
 assert.deepEqual(scene.navigation.x,{kind:'linear',fullDomain:[0,16],domain:[0,16],range:[32,160]});
 assert.deepEqual(scene.marks,wanted.marks);
 assert.deepEqual(scene.hitTargets,hitTesting?wanted.hits:undefined);
}
function query(index,hits,queries){
 for(const [x,y] of queries){
  // The chosen queries are integer pixel centers or axis-aligned
  // offsets. Subnormal radii can only contain exact-center queries.
  const winner=hits.findLast(({geometry:g})=>g.x===x?Math.abs(g.y-y)<=g.radius:g.y===y&&Math.abs(g.x-x)<=g.radius);
  assert.deepEqual(index.hitTest(x,y,0),winner?{...winner,distance:0}:undefined);
 }
}
function current(chart,wanted,queries,hitTesting){
 verify(chart.getScene(),wanted,hitTesting);
 if(hitTesting){
  assert.equal(chart.getHitTargetCount(),wanted.hits.length);
  for(const [i,t] of wanted.hits.entries())assert.deepEqual(chart.getHitTargetAt(i),t);
  query(chart,wanted.hits,queries);
 }
}

test('changing only the effective size domain reclassifies subnormal radii on the same immutable source',()=>{
 const rows=[{x:2,y:4,size:1},{x:4,y:4,size:4},{x:6,y:4,size:9},{x:8,y:4,size:16},{x:10,y:4,size:-0},{x:12,y:null,size:-1},{x:14,y:4,size:0}];
 // With radius m and domain 16, sizes 1 and 4 round to zero
 // (the latter is exactly the half-quantum tie), while 9 and 16
 // round to m. Domain 36 instead makes size 9 the zero tie.
 // All four parameter pairs have both visible and invisible sizes.
 const cases=[{domain:16,radius:m,values:[0,0,m,m,0,0,0]},
  {domain:36,radius:m,values:[0,0,0,m,0,0,0]},
  {domain:36,radius:2*m,values:[0,m,m,m,0,0,0]},
  {domain:16,radius:2*m,values:[0,m,2*m,2*m,0,0,0]}];
 let checked=0;
 for(const data of sources(rows))for(const orientation of ['vertical','horizontal'])for(const hitTesting of [false,true]){
  const style={fill:'red',radius:m},make=c=>config(data,orientation,hitTesting,{...style,radius:c.radius},c.domain);
  const queries=rows.filter(p=>p.y!==null).map(p=>center(p,orientation));
  let renders=0,updates=0;
  const chart=createChartEngine(make(cases[0]),{render(){renders++;},destroy(){}});chart.on('update',()=>updates++);
  const saved=[];
  try{
   const order=[...cases,cases[0],cases[1]];
   for(const [i,c] of order.entries()){
    const wanted=expected(rows,c.values,orientation);
    // Observe the public update before the internal visibility probe.
    // Calling that probe first could warm the candidate's count cache.
    if(i)chart.update(make(c));
    current(chart,wanted,queries,hitTesting);verify(buildScene(make(c)),wanted,hitTesting);
    const plan=columnarBubbleVisibility(data,Math.sqrt(c.domain),c.radius);
    assert.equal(plan.count,wanted.hits.length);
    for(const [j,p] of rows.entries())if(p.y!==null)assert.equal(p.size>plan.skipThrough,c.values[j]>0);
    assert.deepEqual([renders,updates],[i+1,i]);
    saved.push([chart.getScene(),wanted]);
   }
   const frame=chart.getFrame(),prior=chart.getScene();
   assert.throws(()=>chart.update(make({...cases[1],domain:8})),{name:'RangeError',message:'Bubble size exceeds sizeDomainMax'});
   assert.equal(chart.getFrame(),frame);assert.deepEqual(chart.getScene(),prior);assert.deepEqual([renders,updates],[6,5]);
   chart.update(make(cases[0]));current(chart,expected(rows,cases[0].values,orientation),queries,hitTesting);
   for(const [scene,wanted] of saved){verify(scene,wanted,hitTesting);if(hitTesting)query(createHitIndex(scene),wanted.hits,queries);}
   checked++;
  }finally{chart.destroy();}
 }
 assert.equal(checked,12);
});

test('automatic maximum eviction and growth renormalize every retained FIFO disk and its closed hit boundary',()=>{
 const n=256,small=i=>i%2?{x:4,y:4,size:1}:{x:12,y:12,size:4};
 const steps=[{row:small(n),radii:{1:2,4:4}},
  {row:small(n+1),radii:{1:2,4:4}},
  {row:{x:8,y:8,size:64},radii:{1:.5,4:1,64:4}}];
 let checked=0;
 for(const snapshotStorage of ['contiguous','segmented'])for(const orientation of ['vertical','horizontal'])for(const hitTesting of [false,true]){
  let rows=Array.from({length:n},(_,i)=>i===0?{x:8,y:8,size:16}:small(i));
  const ring=new RingBuffer(n,{snapshotStorage});ring.appendMany(rows);
  const make=()=>config(ring.snapshot(),orientation,hitTesting,{fill:'red',radius:4},undefined);
  const queries=[{x:4,y:4},{x:8,y:8},{x:12,y:12}].flatMap(p=>{
   const [x,y]=center(p,orientation);return [0,.5,1,2,3,4,5].flatMap(d=>[[x+d,y],[x,y+d]]);
  });
  const chart=createChartEngine(make(),{render(){},destroy(){}}),saved=[];
  const check=radii=>{
   const wanted=expected(rows,rows.map(p=>radii[p.size]),orientation);
   current(chart,wanted,queries,hitTesting);verify(buildScene(make()),wanted,hitTesting);
   saved.push([chart.getScene(),wanted]);
  };
  try{
   check({1:1,4:2,16:4});
   for(const step of steps){ring.append(step.row);rows=rows.slice(1).concat(step.row);chart.update(make());check(step.radii);}
   for(const [scene,wanted] of saved){verify(scene,wanted,hitTesting);if(hitTesting)query(createHitIndex(scene),wanted.hits,queries);}
   checked++;
  }finally{chart.destroy();}
 }
 assert.equal(checked,8);
});


// For exact square inputs k*k*2^e with even e, both square roots
// and their power-of-two ratio are exactly represented. In this
// fixture a radius of q*MIN_VALUE must round q*k/root to an integer
// quantum; integer division and ties-to-even give the independent
// result without sqrt, the production radius helper or a fresh build.
function radiusQuanta(k,q,root){
 const numerator=k*q,whole=Math.floor(numerator/root),remainder=numerator-whole*root;
 return whole+Number(2*remainder>root||2*remainder===root&&whole%2===1);
}
const roots=[0,1,2,3,4,7,8,15,16,17,21,31,32,33,42,47,48,63,64];
function squareRow(id,unit){
 const block=Math.floor(id/1024)%4;
 const options=block===0?[0,1,2,3,4,7,8]:block===1?[42,47,48,63,64]:block===2?roots:[0,31,32,33,64];
 const k=options[id%options.length],missing=id%97===0;
 return {k,point:{x:id%16,y:missing?null:Math.floor(id/16)%16,size:missing?-1:k===0&&id%2===0?-0:k*k*unit}};
}
function exactSummary(entries){
 const sizes=[];
 let invalid=false;
 for(const {point:p} of entries){
  if(p.y===null)continue;
  if(typeof p.size!=='number'||!Number.isFinite(p.size)||p.size<0){invalid=true;break;}
  if(p.size>0)sizes.push(p.size);
 }
 return {max:sizes.length?Math.max(...sizes):0,minPositive:sizes.length?Math.min(...sizes):Infinity,count:sizes.length,invalid};
}
test('blockwise Bubble visibility preserves exact half-quantum ties, selected row membership and FIFO rebasing',()=>{
 const n=4099,parameters=[[1,64],[3,64],[3,128],[7,64],[2,128],[1,128],[1,64]];
 let snapshots=0,frames=0,halfTies=0,visible=0,invisible=0;
 for(const exponent of [-1000,0,1000])for(const snapshotStorage of ['contiguous','segmented']){
  const unit=2**exponent,ring=new RingBuffer(n,{snapshotStorage});
  let end=n,entries=Array.from({length:n},(_,i)=>squareRow(i,unit));
  ring.appendMany(entries.map(e=>e.point));
  let data=ring.snapshot(),priorData,oldScene;
  for(const orientation of ['vertical','horizontal']){
   let candidate=data,chart,priorMark;
   try{
    // Use a separate chart per orientation. A summary is immutable;
    // visibility admission depends on the current radius and domain.
    const make=([q,root])=>config(candidate,orientation,true,{fill:'red',radius:q*m},root*root*unit);
    chart=createChartEngine(make(parameters[0]),{render(){},destroy(){}});
    for(const [i,param] of parameters.entries()){
     const [q,root]=param,rows=entries.map(e=>e.point);
     const radii=entries.map(({k,point})=>point.y===null?0:radiusQuanta(k,q,root)*m);
     if(i)chart.update(make(param));
     const wanted=expected(rows,radii,orientation);
     verify(chart.getScene(),wanted,true);
     assert.equal(chart.getHitTargetCount(),wanted.hits.length);
     for(const [j,t] of wanted.hits.entries())assert.deepEqual(chart.getHitTargetAt(j),t);
     // At every distinct source center, use the known later retained
     // row, independently of grid membership or row-mask rank.
     const queries=[{x:0,y:0},{x:7,y:8},{x:15,y:15},{x:8,y:4}].map(p=>center(p,orientation));
     query(chart,wanted.hits,queries);
     const plan=columnarBubbleVisibility(candidate,root*2**(exponent/2),q*m);
     assert.equal(plan.count,wanted.hits.length);
     for(const [j,{k,point}] of entries.entries())if(point.y!==null){
      assert.equal(point.size>plan.skipThrough,radii[j]>0);
      if(k>0&&(k*q)%root===root/2)halfTies++;
      if(radii[j]>0)visible++;else invisible++;
     }
     if(priorMark)assert.deepEqual(priorMark.scene.marks,priorMark.marks);
     const scene=chart.getScene();priorMark={scene,marks:structuredClone(scene.marks)};frames++;
    }
    assert.deepEqual(columnarBubbleSizes(candidate),exactSummary(entries));
    if(oldScene)assert.deepEqual(oldScene.scene.marks,oldScene.marks);
    oldScene=priorMark;
    // Exercise chronological growth and exact block-boundary eviction
    // using the public engine at a fixed normalization, not merely
    // changing parameters on the same immutable source.
    for(const batch of [1,31,992,1,1024]){
     const tail=Array.from({length:batch},(_,i)=>squareRow(end+i,unit));end+=batch;
     priorData=candidate;
     ring.appendMany(tail.map(e=>e.point));entries=entries.concat(tail).slice(-n);
     candidate=ring.snapshot();data=candidate;
     chart.update(make(parameters[0]));
     const radii=entries.map(({k,point})=>point.y===null?0:radiusQuanta(k,1,64)*m);
     const wanted=expected(entries.map(e=>e.point),radii,orientation);
     verify(chart.getScene(),wanted,true);
     assert.equal(chart.getHitTargetCount(),wanted.hits.length);
     for(const [j,t] of wanted.hits.entries())assert.deepEqual(chart.getHitTargetAt(j),t);
     assert.deepEqual(columnarBubbleSizes(candidate,priorData),exactSummary(entries));
     assert.deepEqual(priorMark.scene.marks,priorMark.marks);
     assert.deepEqual(oldScene.scene.marks,oldScene.marks);
     snapshots++;frames++;
    }
   }finally{chart?.destroy();}
  }
 }
 assert.equal(snapshots,60);assert.equal(frames,144);
 assert.ok(halfTies>0&&visible>0&&invisible>0);
});

test('Bubble radii retain the documented arithmetic order across intermediate underflow and first-invalid blocks',()=>{
 // The exact square-root ratios are powers of two. Forming size/domain
 // first loses a positive radius; multiplying radius*sqrt(size) first
 // loses the smallest representable radius at the other extreme.
 const cases=[
  {domain:2**1000,radius:4,sizes:[2**-1000,2**-500,1,2**1000],radii:[2**-998,2**-748,2**-498,4]},
  {domain:2**-1000,radius:m,sizes:[2**-1004,2**-1002,2**-1000],radii:[0,0,m]},
  {domain:2**1000,radius:m,sizes:[2**996,2**998,2**1000],radii:[0,0,m]}
 ];
 for(const {domain,radius,sizes,radii} of cases){
  const rows=sizes.map((size,i)=>({x:2+4*i,y:4,size}));
  for(const data of [rows,...sources(rows)])for(const orientation of ['vertical','horizontal']){
   const cfg=config(data,orientation,true,{fill:'red',radius},domain),wanted=expected(rows,radii,orientation);
   const chart=createChartEngine(cfg,{render(){},destroy(){}});
   try{
    current(chart,wanted,rows.map(p=>center(p,orientation)),true);
    verify(buildScene(cfg),wanted,true);
   }finally{chart.destroy();}
  }
 }
 // The first invalid observation is in a later block, after a valid
 // minimum and a maximum that may expire. Later invalid or enormous
 // values must not enter the valid-prefix summary.
 for(const snapshotStorage of ['contiguous','segmented']){
  const invalidRing=new RingBuffer(4099,{snapshotStorage});
  const invalidRows=Array.from({length:4099},(_,i)=>({point:{x:i%16,y:4,size:i===1025?-1:i>1025?Number.MAX_VALUE:4}}));
  invalidRing.appendMany(invalidRows.map(e=>e.point));
  assert.deepEqual(columnarBubbleSizes(invalidRing.snapshot()),{max:4,minPositive:4,count:1025,invalid:true});
  const ring=new RingBuffer(4099,{snapshotStorage});
  let entries=Array.from({length:4099},(_,i)=>({point:{x:i%16,y:4,size:i===0?64:i===1024?1:16}}));
  ring.appendMany(entries.map(e=>e.point));const first=ring.snapshot(),initial=columnarBubbleSizes(first);
  assert.deepEqual(initial,{max:64,minPositive:1,count:4099,invalid:false});
  const bad=[{point:{x:1,y:null,size:-1}},{point:{x:2,y:4,size:36}},
   {point:{x:3,y:4}},{point:{x:4,y:4,size:Number.MAX_VALUE}}];
  ring.appendMany(bad.map(e=>e.point));entries=entries.concat(bad).slice(-4099);
  const next=ring.snapshot(),summary=columnarBubbleSizes(next,first);
  assert.deepEqual(summary,exactSummary(entries));
  assert.deepEqual(summary,{max:36,minPositive:1,count:4096,invalid:true});
  assert.equal(columnarBubbleSizes(next),summary);
  assert.deepEqual(columnarBubbleSizes(first),initial);
  const chart=createChartEngine(config(first,'vertical',true,{fill:'red',radius:4},64),{render(){},destroy(){}});
  try{
   const frame=chart.getFrame(),scene=chart.getScene();
   assert.throws(()=>chart.update(config(next,'vertical',true,{fill:'red',radius:4},35)),
    {name:'RangeError',message:'Bubble size exceeds sizeDomainMax'});
   assert.throws(()=>chart.update(config(next,'vertical',true,{fill:'red',radius:4},64)),
    {name:'RangeError',message:'Bubble size must be finite and nonnegative'});
   assert.equal(chart.getFrame(),frame);assert.deepEqual(chart.getScene(),scene);
   ring.appendMany(Array.from({length:4099},(_,i)=>({x:i%16,y:4,size:4})));
   const recovered=ring.snapshot();
   assert.deepEqual(columnarBubbleSizes(recovered,next),{max:4,minPositive:4,count:4099,invalid:false});
   chart.update(config(recovered,'vertical',true,{fill:'red',radius:4},64));
   assert.equal(chart.getHitTargetCount(),4099);
   assert.equal(chart.getHitTargetAt(0).geometry.radius,1);
   assert.deepEqual(columnarBubbleSizes(next),summary);
  }finally{chart.destroy();}
 }
});
