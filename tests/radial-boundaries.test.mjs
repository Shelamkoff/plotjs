import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildRadialScene,createHitIndex,createRadialChartEngine} from '../dist/index.js';

const tau=2*Math.PI;
function spec(values,startAngle=0,extra={}){
  return {kind:'donut',width:400,height:400,startAngle,hitTesting:true,data:values.map((value,i)=>({id:String(i),value})),...extra};
}
function contiguous(scene){
  let edge=scene.slices[0]?.startAngle??0,marks=0,full=0;
  const origin=edge,limit=origin+tau;
  for(const [i,s] of scene.slices.entries()){
    assert.equal(s.startAngle,edge,'all slices share the preceding encoded endpoint');
    assert.ok(s.sweep>=0&&s.sweep<=tau);
    if(!s.visible||s.value===0)assert.equal(s.sweep,0);
    if(s.sweep>0){
      const mark=scene.marks[marks],hit=scene.hitTargets[marks++];
      assert.equal(mark.type,'sector');
      assert.equal(mark.coordinates[4],s.startAngle);
      assert.equal(mark.coordinates[5],s.sweep);
      assert.equal(hit.geometry.startAngle,s.startAngle);
      assert.equal(hit.geometry.sweep,s.sweep);
      assert.deepEqual(hit.source,{kind:'radial',datumIndex:i,datum:{id:s.id,label:s.label,color:s.color,value:s.value}});
      assert.equal(mark.color,s.color);
      assert.deepEqual([...mark.coordinates.slice(0,4)],[hit.geometry.x,hit.geometry.y,hit.geometry.innerRadius,hit.geometry.outerRadius]);
      if(s.sweep===tau)full++;
      assert.ok(edge+s.sweep>edge);
    }
    edge+=s.sweep;
    assert.ok(edge<=limit,'never exceed the final rounded turn');
  }
  assert.equal(scene.marks.length,marks);
  assert.equal(scene.hitTargets.length,marks);
  if(full)assert.equal(marks,1,'a full ring cannot overlap a drawable sector');
  if(scene.slices.some(s=>s.visible&&s.value>0)){
    assert.ok(limit-edge<=2*Number.EPSILON*limit,'unreachable closing edge is within the encoding quantum');
  }else assert.equal(marks,0);
}
test('generated noncardinal radial sectors have identical stored internal boundaries',()=>{
  const values=[64.33040909469128,97.80513828154653,21.404888527467847,95.68298070225865];
  const s=buildRadialScene(spec(values,4.488436513122647));
  contiguous(s);
  assert.equal(s.slices[1].startAngle+s.slices[1].sweep,s.slices[2].startAngle);
  assert.equal(s.slices[2].startAngle,8.136868659068018);
  // A rounded-up subtraction at the last edge must not exceed the turn.
  const rounding=[1.4937466946439794e-8,1.0422257437826737e-10,0.003347644487389013,2.511630205527018,837096.6390626329,5.2275305108967646e-11,1.8805403753616594e-11,0.001032586366938569,305263490202.176,0];
  const end=buildRadialScene(spec(rounding,1.054243600060434));
  contiguous(end);
  assert.equal(end.slices.at(-1).sweep,0);
});
test('a tiny positive sector cannot coexist with a rounded full-ring sentinel',()=>{
  for(const tiny of [Number.MIN_VALUE,2**-60,2**-55]){
    for(const kind of ['pie','donut']){
      const s=buildRadialScene(spec([tiny,1,0],0,{kind}));
      assert.equal(s.marks.length,2);
      assert.ok(s.slices[0].sweep>0);
      assert.ok(s.slices[1].sweep<tau);
      contiguous(s);
      // The trailing zero records the actual endpoint, not an independently
      // rounded 2PI. No invisible slice is assigned the missing quantum.
      assert.equal(s.slices[2].startAngle,s.slices[1].startAngle+s.slices[1].sweep);
    }
  }
});
test('a sole drawable sector preserves the exact full-turn sentinel',()=>{
  for(const origin of [0,Number.MIN_VALUE,0.1,Math.PI,2*Math.PI-Number.EPSILON*4]){
    for(const values of [[1],[0,1,0],[Number.MIN_VALUE,Number.MAX_VALUE,0],[0,1,1]]){
      const hiddenIds=values.length===3&&values[2]===1?['2']:undefined;
      const s=buildRadialScene(spec(values,origin,hiddenIds?{hiddenIds}:{}));
      contiguous(s);
      assert.equal(s.marks.length,1);
      assert.equal(s.marks[0].coordinates[5],tau);
    }
  }
});
test('seeded extreme radial values preserve shared boundaries, hidden rows and total-turn limits',()=>{
  let state=0x9a1234;
  const rand=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/2**32;};
  for(let trial=0;trial<2000;trial++){
    const origin=trial%4===0?0:trial%4===1?10**(-323+rand()*323):(rand()*2-1)*tau;
    const values=Array.from({length:3+Math.floor(rand()*20)},()=>trial%3===0?(rand()<.2?0:10**(-323+rand()*631)):rand()*100);
    const hiddenIds=values.flatMap((_,i)=>rand()<.15?[String(i)]:[]);
    const cfg=spec(values,origin,{hiddenIds,kind:trial%2?'pie':'donut'});
    const s=buildRadialScene(cfg);
    contiguous(s);
    const total=s.slices.reduce((sum,v)=>sum+v.sweep,0);
    assert.ok(Math.abs(total-(s.marks.length?tau:0))<1e-12);
  }
});
test('radial engine updates and standalone picking share corrected sector geometry',()=>{
  const initial=spec([Number.MIN_VALUE,1,0],0);
  const chart=createRadialChartEngine(initial,{render(){},destroy(){}});
  try{
    for(const cfg of [initial,spec([1,0,1,1],.1),spec([1,1,1,1],0),spec([1,1,1,1],0,{hiddenIds:['1']})]){
      chart.update(cfg);
      const scene=buildRadialScene(cfg),standalone=createHitIndex(scene);
      contiguous(scene);assert.deepEqual(chart.getScene(),scene);
      for(const mark of scene.marks){
        const [cx,cy,r,R,a,sweep]=mark.coordinates,mid=a+sweep/2,radius=(r+R)/2;
        const x=cx+radius*Math.cos(mid),y=cy+radius*Math.sin(mid);
        for(const t of [0,6])assert.deepEqual(chart.hitTest(x,y,t),standalone.hitTest(x,y,t));
      }
    }
  }finally{chart.destroy();}
});

test('unreachable tiny sector endpoint rounds down by an exact encoding step',()=>{
  const a=Number.MIN_VALUE,b=1.4165260133039123e-308;
  const planned=(a+b)*tau,first=a*tau,rounded=planned-first;
  assert.ok(first+rounded>planned);
  assert.equal(rounded-Math.max(Number.MIN_VALUE,rounded*2**-53),rounded,'arithmetic predecessor stalls at the normal/subnormal transition');
  const s=buildRadialScene(spec([a,b,1],0));
  contiguous(s);
  assert.equal(s.slices[1].startAngle,first);
  const buffer=new DataView(new ArrayBuffer(8));
  buffer.setFloat64(0,rounded);buffer.setBigUint64(0,buffer.getBigUint64(0)-1n);
  const predecessor=buffer.getFloat64(0);
  assert.equal(s.slices[1].sweep,predecessor);
  assert.ok(s.slices[2].startAngle<planned);
});

test('equal visible weights with interleaved hidden and zero rows retain literal quarter turns and source order',()=>{
  // The actual slice source order includes omitted rows, but only
  // the four visible unit weights contribute to the angular total.
  const values=[1,99,0,1,0,1,101,1],hiddenIds=['1','6'],quarter=Math.PI/2;
  for(const kind of ['pie','donut'])for(const origin of [0,quarter]){
    const data=values.map((value,i)=>({id:String(i),label:'row '+i,color:['red','blue'][i%2],value}));
    const config=spec(values,origin,{kind,hiddenIds,data,width:32,height:32,insets:{left:0,right:0,top:0,bottom:0},...(kind==='donut'?{innerRadiusRatio:.5}:{})});
    const scene=buildRadialScene(config),inner=kind==='donut'?8:0,ids=[0,3,5,7];
    const starts=[0,1,1,1,2,2,3,3].map(i=>origin+i*quarter);
    const sweeps=[quarter,0,0,quarter,0,quarter,0,quarter];
    assert.deepEqual(scene.slices.map(s=>s.startAngle),starts);
    assert.deepEqual(scene.slices.map(s=>s.sweep),sweeps);
    assert.deepEqual(scene.slices.map(s=>s.visible),[true,false,true,true,true,true,false,true]);
    const wanted=ids.map(i=>({source:{kind:'radial',datumIndex:i,datum:data[i]},
      geometry:{kind:'sector',x:16,y:16,innerRadius:inner,outerRadius:16,startAngle:starts[i],sweep:quarter}}));
    assert.deepEqual(scene.hitTargets,wanted);
    assert.deepEqual(scene.marks,wanted.map(t=>({type:'sector',color:t.source.datum.color,
      coordinates:Float64Array.of(16,16,inner,16,t.geometry.startAngle,quarter)})));
    const cardinal=[[28,16],[16,28],[4,16],[16,4]],index=createHitIndex(scene);
    for(let i=0;i<4;i++){
      const point=cardinal[(i+(origin===0?0:1))%4],ordinal=i===0?3:i;
      assert.deepEqual(index.hitTest(...point,0),{...wanted[ordinal],distance:0});
    }
    contiguous(scene);
  }
});
