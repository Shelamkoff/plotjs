import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,buildScene,createChartEngine,createHitIndex,createRegistry} from '../dist/index.js';
import {prepareBars} from '../dist/bar-layout.js';
import {resolveTheme,resolveStyle} from '../dist/theme.js';

const insets={left:64,right:64,top:64,bottom:64};
const rows={
 a:[{x:16,y:1,size:9},{x:0,y:16,size:8},{x:8,y:4,size:7}],
 b:[{x:0,y:8},{x:8,y:0},{x:16,y:-8}],
 c:[{x:8,y:8},{x:16,y:16},{x:0,y:0}],
 empty:[{x:0,y:null},{x:8,y:null},{x:16,y:null}]
};
const definitions=[
 {id:'a',baseline:4,style:{barWidth:3.5,fill:'red'}},
 {id:'empty',baseline:-999,style:{barWidth:6,fill:'gray'},yAxis:'linear'},
 {id:'b',baseline:2,style:{barWidth:5,fill:'blue'},yAxis:'linear'},
 {id:'c',baseline:4,style:{barWidth:7.5,fill:'green'},yAxis:'clock'}
];
function source(values,storage){
 if(storage==='rows')return values.map(p=>({...p}));
 if(storage==='columns')return new ColumnarData({x:Float64Array.from(values,p=>p.x),
  y:Float64Array.from(values,p=>p.y??NaN),size:Float64Array.from(values,p=>p.size??NaN)});
 const ring=new RingBuffer(values.length,{snapshotStorage:storage});
 ring.append({x:-1,y:null});ring.appendMany(values);
 const data=ring.snapshot();assert.deepEqual([...data],values);return data;
}
function config(series,orientation,gap,viewport,hiddenIds=[]){
 return {width:320,height:320,insets,orientation,hitTesting:true,barLayout:'grouped',
  theme:{barGap:gap},xAxis:{domain:[0,16],...(viewport?{viewport:[0,16]}:{})},
  yAxis:{scale:'log',domain:[1,16],viewport:[1,16]},
  yAxes:[{id:'linear',domain:[-8,8],viewport:[-8,8]},
   {id:'clock',scale:'time',domain:[0,16],viewport:[0,16]}],series,hiddenIds};
}
// All category positions are the two range endpoints or their exact
// midpoint. All widths, gaps and offsets are binary fractions.
// Log coordinates use exact endpoints and the geometric midpoint;
// linear and time coordinates use the independently known slopes.
function oracle(cfg){
 const visible=cfg.series.filter(s=>!cfg.hiddenIds.includes(s.id));
 const span=visible.reduce((sum,s)=>sum+s.style.barWidth,0)+Math.max(0,visible.length-1)*cfg.theme.barGap;
 const half=span/2,pad=cfg.xAxis.viewport?0:half;
 const range=[64+pad,256-pad],horizontal=cfg.orientation==='horizontal';
 const category=x=>x===0?range[0]:x===8?160:range[1];
 function value(axis,v){
  let y;
  if(axis==='linear')y=160-12*v;
  else if(axis==='clock')y=256-12*v;
  else{
   assert.ok([1,4,16].includes(v),'unexpected log fixture value');
   y=v===1?256:v===4?160:64;
  }
  return horizontal?320-y:y;
 }
 const marks=[],hits=[];let left=-half;
 for(const s of visible){
  const coords=[],width=s.style.barWidth;
  for(const [pointIndex,point] of rows[s.id].entries()){
   if(point.y===null)continue;
   const a=value(s.yAxis,s.baseline),b=value(s.yAxis,point.y),x=category(point.x)+left;
   const lo=Math.min(a,b),extent=Math.abs(a-b);
   const tuple=horizontal?[lo,x,extent,width]:[x,lo,width,extent];
   const [px,py,w,h]=tuple;coords.push(...tuple);
   hits.push({source:{kind:'cartesian',seriesId:s.id,pointIndex,point},geometry:{kind:'rect',x:px,y:py,width:w,height:h}});
  }
  if(coords.length)marks.push({type:'rects',color:s.style.fill,coordinates:Float64Array.from(coords)});
  left+=width+cfg.theme.barGap;
 }
 return {marks,hits,range};
}
function verify(scene,index,cfg){
 const wanted=oracle(cfg);
 assert.deepEqual(scene.plot,{x:64,y:64,width:192,height:192});
 assert.deepEqual(scene.navigation.x,{kind:'linear',fullDomain:[0,16],domain:[0,16],range:wanted.range});
 assert.deepEqual(scene.marks,wanted.marks);
 assert.deepEqual(scene.hitTargets,wanted.hits);
 // Include closed edges, zero-length bars, points just outside slots,
 // and outside-plot queries. A clipped rectangle cannot admit a hit
 // outside the actual plot even when it extends beyond a viewport.
 for(const {geometry:g} of wanted.hits){
  for(const x of [g.x-.25,g.x,g.x+g.width/2,g.x+g.width,g.x+g.width+.25])
   for(const y of [g.y-.25,g.y,g.y+g.height/2,g.y+g.height,g.y+g.height+.25]){
    const winner=x>=64&&x<=256&&y>=64&&y<=256?
     wanted.hits.findLast(({geometry:r})=>x>=r.x&&x<=r.x+r.width&&y>=r.y&&y<=r.y+r.height):undefined;
    assert.deepEqual(index.hitTest(x,y,0),winner?{...winner,distance:0}:undefined);
   }
 }
 return wanted;
}
test('heterogeneous grouped slots preserve exact geometry across value axes, baseline changes and viewport padding',()=>{
 let frames=0;
 for(const storage of ['rows','columns','contiguous','segmented'])for(const orientation of ['vertical','horizontal']){
  const series=definitions.map(s=>({...s,kind:'bar',data:source(rows[s.id],storage)}));
  const [a,e,b,c]=series;
  const first=config(series,orientation,1.25,false),failure=new Error('renderer refused grouped update');
  let fail=false,renders=0,updates=0;
  const chart=createChartEngine(first,{render(){renders++;if(fail)throw failure;},destroy(){}});
  chart.on('update',()=>updates++);
  const old=chart.getScene(),oldIndex=createHitIndex(old),oldFrame=chart.getFrame();
  try{
   verify(old,chart,first);frames++;
   const changed=config([{...a,baseline:16},e,{...b,baseline:-4},{...c,baseline:16}],orientation,1.25,false);
   fail=true;assert.throws(()=>chart.update(changed),e=>e===failure);
   assert.equal(chart.getFrame(),oldFrame);assert.equal(updates,0);verify(chart.getScene(),chart,first);
   fail=false;
   for(const next of [changed,config([c,b,e,a],orientation,0,false),
    config([a,e,{...b,style:{...b.style,barWidth:9.25}},c],orientation,2.5,false),
    config(series,orientation,1.25,true),config(series,orientation,1.25,false,['empty']),first]){
    chart.update(next);const wanted=verify(chart.getScene(),chart,next);
    assert.equal(chart.getHitTargetCount(),wanted.hits.length);
    for(const [i,t] of wanted.hits.entries())assert.deepEqual(chart.getHitTargetAt(i),t);
    const fresh=buildScene(next);verify(fresh,createHitIndex(fresh),next);
    verify(old,oldIndex,first);frames++;
   }
   const frame=chart.getFrame();
   const bad={...first,series:[{...a,baseline:0},e,b,c]};
   assert.throws(()=>chart.update(bad),{name:'RangeError',message:'Log axis values must be positive'});
   assert.equal(chart.getFrame(),frame);verify(chart.getScene(),chart,first);
   assert.deepEqual([renders,updates],[8,6]);
  }finally{chart.destroy();}
 }
 assert.equal(frames,56);
});

test('grouped baseline extrema and all-empty slots participate only when a real observation exists',()=>{
 for(const storage of ['rows','columns','contiguous','segmented'])for(const orientation of ['vertical','horizontal']){
  const actual=[{x:0,y:4},{x:8,y:null},{x:16,y:16}];
  const empty=[{x:0,y:null},{x:8,y:null},{x:16,y:null}];
  const a={id:'a',kind:'bar',data:source(actual,storage),baseline:1,style:{barWidth:8,fill:'red'}};
  const b={id:'b',kind:'bar',data:source(empty,storage),baseline:0,style:{barWidth:4,fill:'blue'}};
  const cfg=(base,data=a.data)=>({width:320,height:320,insets,orientation,hitTesting:true,
   barLayout:'grouped',theme:{barGap:4},xAxis:{domain:[0,16]},yAxis:{scale:'log'},
   series:[{...a,baseline:base,data},b]});
  const chart=createChartEngine(cfg(1),{render(){},destroy(){}});
  const horizontal=orientation==='horizontal';
  function verify(base,low,firstY,lastY){
   const scene=chart.getScene(),axis=scene.navigation.yAxes[0];
   assert.deepEqual(axis.fullDomain,[low,16]);assert.deepEqual(axis.domain,[low,16]);
   const baseline=base===1?256:base===4?256:160;
   const tuple=(x,y)=>horizontal?[320-Math.max(baseline,y),x,Math.abs(baseline-y),8]:
    [x,Math.min(baseline,y),8,Math.abs(baseline-y)];
   const coords=[...tuple(64,firstY),...tuple(240,lastY)];
   assert.deepEqual(scene.marks,[{type:'rects',color:'red',coordinates:Float64Array.from(coords)}]);
   assert.deepEqual(scene.navigation.x.range,[72,248]);
   assert.equal(chart.getHitTargetCount(),2);
   for(const [ordinal,pointIndex] of [0,2].entries()){
    const [x,y,width,height]=coords.slice(4*ordinal,4*ordinal+4);
    const wanted={source:{kind:'cartesian',seriesId:'a',pointIndex,point:actual[pointIndex]},geometry:{kind:'rect',x,y,width,height}};
    assert.deepEqual(chart.getHitTargetAt(ordinal),wanted);
    assert.deepEqual(chart.hitTest(x+width/2,y+height/2,0),{...wanted,distance:0});
   }
  }
  try{
   verify(1,1,160,64);
   const old=chart.getScene(),index=createHitIndex(old),hit=index.hitTest(horizontal?112:68,horizontal?68:208,0);
   assert.ok(hit);assert.equal(hit.source.pointIndex,0);
   chart.update(cfg(4));verify(4,4,256,64);
   chart.update(cfg(1));verify(1,1,160,64);
   chart.update(cfg(0,b.data));
   assert.deepEqual(chart.getScene().marks,[]);assert.equal(chart.getHitTargetCount(),0);
   assert.deepEqual(chart.getScene().navigation.x.range,[64,256]);
   assert.deepEqual(chart.getScene().navigation.yAxes[0].fullDomain,[1,10]);
   assert.deepEqual(index.hitTest(horizontal?112:68,horizontal?68:208,0),hit);
  }finally{chart.destroy();}
 }
});

test('grouped preparation rejects lost gap and width before publishing a malformed span',()=>{
 const registry=createRegistry(),theme=resolveTheme(),definition=registry.get('bar');
 const values=[{x:0,y:1}],data=source(values,'columns');
 function prepare(widths,gap){
  const series=widths.map((barWidth,i)=>({id:String(i),kind:'bar',data,style:{barWidth}}));
  return prepareBars(series.map((s,i)=>({series:s,definition,style:resolveStyle(theme,i,s.style)})),'grouped',gap,()=> 'linear');
 }
 const exact=prepare([2**53,2],2);
 assert.equal(exact.xPadding,2**52+2);
 assert.deepEqual([...exact.bars.values()].map(b=>b.slot.offset),[-(2**52+2),2**52]);
 assert.throws(()=>prepare([2**53,2],1),{name:'RangeError',message:'Unrepresentable bar gap'});
 assert.throws(()=>prepare([2**53,1],0),{name:'RangeError',message:'Unrepresentable bar span'});
 assert.throws(()=>prepare([Number.MAX_VALUE,Number.MAX_VALUE],0),{name:'RangeError',message:'Unrepresentable bar span'});
});
