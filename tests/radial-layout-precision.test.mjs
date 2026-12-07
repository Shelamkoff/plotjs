import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildRadialScene,createHitIndex,createRadialChartEngine} from '../dist/index.js';
import {exactFittingRadius} from '../dist/affine-fallback.js';

const m=Number.MIN_VALUE,tau=2*Math.PI;
const zeroInsets={left:0,right:0,top:0,bottom:0};
const cfg=extra=>({kind:'pie',width:4,height:4,insets:zeroInsets,hitTesting:true,data:[{id:'one',value:1}],...extra});
const bits=new DataView(new ArrayBuffer(8)),mask=(1n<<52n)-1n;
// Independent integer representation on the binary64 subnormal lattice.
// This avoids the production dyadic alignment/quotient implementation.
function units(x){
 bits.setFloat64(0,x);
 const b=bits.getBigUint64(0),e=Number((b>>52n)&2047n),n=(b&mask)|(e===0?0n:1n<<52n);
 return (b>>63n?-n:n)<<BigInt(e===0?0:e-1);
}
function adjacent(x,step){bits.setFloat64(0,x);bits.setBigUint64(0,bits.getBigUint64(0)+BigInt(step));return bits.getFloat64(0);}
const min=(...values)=>values.reduce((a,b)=>a<b?a:b);
function allowed(plot,cx,cy){
 const bound=(origin,span,center)=>{
  const o=units(origin),c=units(center),far=o+units(span),rounded=origin+span;
  return min(c-o,(Number.isFinite(rounded)?min(far,units(rounded)):far)-c);
 };
 return min(bound(plot.x,plot.width,cx),bound(plot.y,plot.height,cy),units(Math.min(plot.width,plot.height)/2));
}
function maximal(scene){
 const [cx,cy,,r]=scene.marks[0].coordinates,limit=allowed(scene.plot,cx,cy);
 assert.ok(units(r)<=limit,'exact circle fits both exact and rounded plot edges');
 assert.ok(units(adjacent(r,1))>limit,'radius is the largest fitting binary64 encoding');
 for(const mark of scene.marks)assert.equal(mark.coordinates[3],r);
 for(const target of scene.hitTargets)assert.equal(target.geometry.outerRadius,r);
}
test('subnormal odd plot spans cannot round the inscribed circle outside the plot',()=>{
 for(const size of [3,5,7,9,11,15,17,31]){
  for(const [w,h] of [[size*m,64*m],[64*m,size*m],[size*m,size*m]]){
   const scene=buildRadialScene(cfg({width:w,height:h}));
   const [cx,cy,,r]=scene.marks[0].coordinates;
   assert.equal(r,Math.floor(size/2)*m);
   maximal(scene);
   assert.equal(createHitIndex(scene).hitTest(cx+r,cy,0)?.distance,0);
   assert.equal(createHitIndex(scene).hitTest(cx,cy+r,0)?.distance,0);
  }
 }
 const donut={kind:'donut',width:3*m,height:3*m};
 assert.throws(()=>buildRadialScene(cfg(donut)),/radial layout/);
 const ring=buildRadialScene(cfg({...donut,width:7*m,height:7*m}));
 assert.equal(ring.marks[0].coordinates[3],3*m);assert.equal(ring.marks[0].coordinates[2],2*m);
 maximal(ring);
});
test('rounded center and rounded far plot edge cannot admit an oversized circle',()=>{
 const cases=[
  [2,2**-54,1-2**-53],
  [2.1,.1,1-2**-53],
  [.7,2**-54,.7-(2**-54+.7/2)],
  [2+2**-51,2**-53,1]
 ];
 for(const [width,left,expected] of cases){
  for(const transpose of [false,true]){
   const scene=buildRadialScene(cfg(transpose?{width:8,height:width,insets:{...zeroInsets,top:left}}:{width,height:8,insets:{...zeroInsets,left}}));
   assert.equal(scene.marks[0].coordinates[3],expected,JSON.stringify({width,left,transpose}));
   maximal(scene);
  }
 }
 // The exact remaining clearance rounds upward if it is rounded to
 // nearest instead of rounded down.
 assert.equal(exactFittingRadius(2**-54,0,2,4,1,2,1),1-2**-53);
});
test('ordinary radial radii retain their original values, source order and full-turn sentinel',()=>{
 for(const kind of ['pie','donut']){
  const scene=buildRadialScene(cfg({kind,width:400,height:300,insets:{left:16,right:16,top:16,bottom:16}}));
  assert.deepEqual([...scene.marks[0].coordinates],[200,150,kind==='donut'?134*.6:0,134,3*Math.PI/2,tau]);
  maximal(scene);
 }
 const cfg2=cfg({width:2.1,height:4,insets:{...zeroInsets,left:.1},data:[{id:'a',value:1},{id:'zero',value:0},{id:'b',value:3},{id:'hidden',value:1}],hiddenIds:['hidden']});
 const scene=buildRadialScene(cfg2);
 assert.deepEqual(scene.hitTargets.map(t=>t.source.datum.id),['a','b']);
 assert.equal(scene.slices[1].sweep,0);assert.equal(scene.slices[3].sweep,0);
 assert.equal(scene.slices[0].startAngle+scene.slices[0].sweep,scene.slices[2].startAngle);
 maximal(scene);
});
test('represented circle fitting agrees with an independent lattice oracle for varied finite layouts',()=>{
 let seed=0x106105;const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
 let accepted=0,corrected=0;
 for(let i=0;i<2400;i++){
  const scale=2**(Math.floor(rand()*2000)-1000),width=scale*(1+rand()),height=scale*(1+rand()*2);
  const left=i%3===0?width*2**-54:width*rand()/4,top=i%5===0?height*2**-53:height*rand()/4;
  const right=width*rand()/8,bottom=height*rand()/8;
  const scene=buildRadialScene(cfg({width,height,insets:{left,right,top,bottom}}));
  maximal(scene);accepted++;
  if(scene.marks[0].coordinates[3]!==Math.min(scene.plot.width,scene.plot.height)/2)corrected++;
 }
 assert.equal(accepted,2400);assert.ok(corrected>100);
});
test('unrepresentable fitted rings reject atomically and old standalone picking stays detached',()=>{
 const first=cfg({width:7*m,height:7*m,kind:'donut'});
 let renders=0;
 const chart=createRadialChartEngine(first,{render(){renders++;},destroy(){}});
 try{
  const old=chart.getScene(),index=createHitIndex(old),[cx,cy,,r]=old.marks[0].coordinates;
  assert.equal(index.hitTest(cx+r,cy,0)?.distance,0);
  assert.throws(()=>chart.update({...first,width:3*m,height:3*m}),/radial layout/);
  assert.equal(renders,1);assert.deepEqual(chart.getScene(),old);
  chart.update(cfg({width:2.1,height:4,insets:{...zeroInsets,left:.1}}));
  assert.equal(renders,2);maximal(chart.getScene());
  assert.equal(index.hitTest(cx+r,cy,0)?.distance,0);
 }finally{chart.destroy();}
});
