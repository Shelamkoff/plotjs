import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RingBuffer,createRegistry,createChartEngine,buildScene,createHitIndex} from '../dist/index.js';
import {indexTargets} from '../dist/hit.js';
import {arrayHits} from '../dist/hit-storage.js';

// The origin is a plot corner. These three eligible primitives are all
// exactly one unit away: a point, a disk at distance 5 with radius 4,
// and a rectangle touching the plot only at x=0. The disk's nearest
// point lies outside the plot, so clipping its actual shape would give
// a different distance. The public contract tests the original shape.
const tied=[{kind:'point',x:0,y:1},{kind:'circle',x:-3,y:4,radius:4},{kind:'rect',x:-4,y:1,width:4,height:2}];
// These wholly clipped primitives are closer than every eligible one.
const excluded=[{kind:'point',x:-.5,y:0},{kind:'circle',x:-3,y:0,radius:2.75},{kind:'rect',x:-2,y:-.5,width:1.75,height:1}];
const farther={kind:'point',x:0,y:2};
const orders=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
function transform(g,flipX,flipY,unit,origin,side){
 const x=origin+(flipX?side-g.x-(g.kind==='rect'?g.width:0):g.x)*unit;
 const y=origin+(flipY?side-g.y-(g.kind==='rect'?g.height:0):g.y)*unit;
 return {...g,x,y,...(g.kind==='circle'?{radius:g.radius*unit}:g.kind==='rect'?{width:g.width*unit,height:g.height*unit}:{})};
}
function target(geometry,i,offset=0){return {source:{kind:'cartesian',seriesId:'a',pointIndex:i,point:{x:i+offset,y:0}},geometry};}
function check(index,x,y,unit,wanted,label){
 for(const tolerance of [0,unit/2])assert.equal(index.hitTest(x,y,tolerance),undefined,label+' smaller tolerance');
 for(const tolerance of [unit,unit*2,Number.MAX_VALUE])assert.deepEqual(index.hitTest(x,y,tolerance),wanted,label+' inclusive tolerance');
}
// Check the actual geometry and winner, not merely equality to another
// index sharing the same distance and bounding-box predicates.
test('closed clipping and mixed-shape positive ties hold at all four corners in ordinary, packed and scan indexes',()=>{
 let checks=0;
 for(const exponent of [-1066,-1020,0,500,900]){
  const unit=2**exponent,origin=-128*unit,side=256,plot={x:origin,y:origin,width:side*unit,height:side*unit};
  for(const transpose of [false,true])for(const flipX of [false,true])for(const flipY of [false,true])for(const order of orders)for(const n of [8,4096]){
   const x=origin+(flipX?side*unit:0),y=origin+(flipY?side*unit:0);
   const map=g=>transform(transpose?{...g,x:g.y,y:g.x,...(g.kind==='rect'?{width:g.height,height:g.width}:{})}:g,flipX,flipY,unit,origin,side);
   const items=Array.from({length:n-7},(_,i)=>target(map({kind:'point',x:128,y:128}),i));
   items.push(...[...order.map(i=>tied[i]),...excluded,farther].map((g,i)=>target(map(g),n-7+i)));
   const range=arrayHits(items),wanted={...items[n-5],distance:unit};
   for(const [name,index] of [['grid',indexTargets(range,plot)],['scan',indexTargets(range,plot,0)]]){
    const label=JSON.stringify({name,exponent,transpose,flipX,flipY,order,n});check(index,x,y,unit,wanted,label);checks++;
   }
  }
 }
 assert.equal(checks,960);
});

for(const snapshotStorage of ['contiguous','segmented'])test('native FIFO scatter and other paint partitions retain mixed-shape ties and clipping ('+snapshotStorage+')',()=>{
 const n=4096,ring=new RingBuffer(n,{snapshotStorage});
 const near={x:-3,y:252,size:n-3},clipped={x:-4.25,y:256,size:n-2},far={x:0,y:250,size:n-1};
 let rows=Array.from({length:n-3},(_,i)=>({x:128,y:128,size:i})).concat(near,clipped,far);
 ring.appendMany(rows);
 const pointRows=[{x:0,y:255},{x:128,y:128},{x:-.5,y:256}];
 const rectRows=[{x:0,y:1},{x:1,y:0}];
 const point={id:'point',kind:'line',data:pointRows};
 const rect={id:'rect',kind:'custom',data:rectRows};
 const fartherSeries={id:'farther',kind:'line',data:[{x:0,y:254},{x:128,y:128}]};
 const registry=createRegistry().register('custom',{build(){return [{type:'rects',coordinates:Float64Array.of(-4,1,4,2,-2,-.5,1.75,1),pointIndices:Uint32Array.of(0,1),color:'red'}];}});
 function config(order){
  const series=[point,{id:'scatter',kind:'scatter',data:ring.snapshot(),style:{radius:4}},rect];
  return {width:256,height:256,insets:{top:0,bottom:0,left:0,right:0},hitTesting:true,
   xAxis:{domain:[-128,384],viewport:[0,256]},yAxis:{domain:[-128,384],viewport:[0,256]},
   series:[...order.map(i=>series[i]),fartherSeries]};
 }
 function wanted(i){
  const id=['point','scatter','rect'][i],pointIndex=i===1?rows.findLastIndex(row=>row.x===-3&&row.y===252):0;
  assert.ok(pointIndex>=0);
  return {source:{kind:'cartesian',seriesId:id,pointIndex,point:i===0?pointRows[0]:i===1?rows[pointIndex]:rectRows[0]},geometry:tied[i],distance:1};
 }
 const failure=Error('renderer rejected');let fail=false,renders=0,updates=0;
 const chart=createChartEngine(config(orders[0]),{render(){renders++;if(fail)throw failure;},destroy(){}},registry);
 chart.on('update',()=>updates++);
 try{
  const old=chart.getScene(),oldIndex=createHitIndex(old),oldWinner=wanted(2),oldFrame=chart.getFrame();
  check(chart,0,0,1,oldWinner,'initial chart');
  check(oldIndex,0,0,1,oldWinner,'initial standalone');
  const appended={...near,size:n};ring.append(appended);rows=rows.slice(1).concat(appended);
  const candidate=config([0,2,1]);fail=true;assert.throws(()=>chart.update(candidate),e=>e===failure);
  assert.equal(chart.getFrame(),oldFrame);assert.deepEqual(chart.getScene(),old);assert.equal(renders,2);assert.equal(updates,0);
  check(chart,0,0,1,oldWinner,'rejected chart');fail=false;
  for(const order of orders){
   chart.update(config(order));const expected=wanted(order.at(-1));
   const scene=chart.getScene(),fresh=buildScene(config(order),registry);
   assert.deepEqual(scene,fresh);
   assert.deepEqual(scene.plot,{x:0,y:0,width:256,height:256});
   check(chart,0,0,1,expected,'chart '+order);
   check(createHitIndex(fresh),0,0,1,expected,'fresh '+order);
   check(oldIndex,0,0,1,oldWinner,'previous standalone '+order);
  }
  // Hiding the earlier tied series must not change the remaining winner;
  // the wholly clipped primitives remain excluded even with wide tolerance.
  chart.update({...config([2,0,1]),hiddenIds:['scatter']});
  check(chart,0,0,1,wanted(0),'hidden scatter');
  chart.update({...config([2,0,1]),hiddenIds:['scatter','point']});
  check(chart,0,0,1,wanted(2),'hidden scatter and point');
  assert.equal(renders,10);assert.equal(updates,8);
 }finally{chart.destroy();}
});
