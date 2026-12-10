import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildRadialScene,createHitIndex,createRadialChartEngine} from '../dist/index.js';
import {indexRadialTargets,indexTargets} from '../dist/hit.js';
import {arrayHits} from '../dist/hit-storage.js';

const tau=2*Math.PI;
function cfg(n,extra={}){
  return {kind:'donut',width:512,height:512,startAngle:0,hitTesting:true,data:Array.from({length:n},(_,i)=>({id:String(i),value:1})),...extra};
}
function scan(scene){return indexTargets(arrayHits(scene.hitTargets),scene.plot,0);}
function checked(scene){
  const specialized=indexRadialTargets(arrayHits(scene.hitTargets),scene.plot);
  assert.ok(specialized,'fixture must certify the logarithmic path');
  return specialized;
}
function compare(scene,queries){
  const optimized=checked(scene),reference=scan(scene),publicIndex=createHitIndex(scene);
  for(const q of queries){
    const expected=reference.hitTest(...q);
    assert.deepEqual(optimized.hitTest(...q),expected,JSON.stringify(q));
    assert.deepEqual(publicIndex.hitTest(...q),expected,JSON.stringify(q));
  }
}
test('certified radial searches agree with complete reverse scans across seams, holes and positive tolerances',()=>{
  let state=0xa98b1e;
  const random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32);
  for(const origin of [0,Math.PI/2,.27,Math.PI,4.1,tau-.3]){
    for(const kind of ['pie','donut']){
      const n=256,base=cfg(n,{kind,startAngle:origin}),data=base.data.map(d=>({...d,value:1+random()*9}));
      const scene=buildRadialScene({...base,data,hiddenIds:['2','99','251']});
      const {x:cx,y:cy,innerRadius:r,outerRadius:R}=scene.hitTargets[0].geometry;
      const queries=[[cx,cy,0],[cx,cy,r],[cx,cy,Number.MAX_VALUE],[-1,cy,6],[cx,513,6]];
      for(let i=0;i<64;i++){
        const a=random()*tau,radius=R*1.35*random();
        queries.push([cx+radius*Math.cos(a),cy+radius*Math.sin(a),[0,6,40,Number.MAX_VALUE][i%4]]);
      }
      for(const i of [0,1,63,127,scene.hitTargets.length-1]){
        const g=scene.hitTargets[i].geometry,rad=(r+R)/2;
        for(const a of [g.startAngle,g.startAngle+g.sweep/2,g.startAngle+g.sweep]){
          const x=cx+rad*Math.cos(a),y=cy+rad*Math.sin(a);
          queries.push([x,y,0],[x,y,6]);
        }
      }
      compare(scene,queries);
    }
  }
});
test('exact ray ordering distinguishes displacements hidden by atan2 rounding and keeps later closed ties',()=>{
  const R=2**53,m=Number.MIN_VALUE,source=buildRadialScene(cfg(128,{kind:'pie'}));
  const scene={...source,plot:{x:-2*R,y:-2*R,width:4*R,height:4*R},hitTargets:source.hitTargets.map(t=>({...t,geometry:{...t.geometry,x:0,y:0,outerRadius:2*R}}))};
  const index=checked(scene);
  assert.equal(Math.atan2(1,-R),Math.PI);
  const cases=[[-R,1,63],[-R,-1,64],[-R,0,64],[0,R,32],[R,0,127],[R,m,0],[R,-m,127]];
  for(const [x,y,ordinal] of cases){
    const wanted={...scene.hitTargets[ordinal],distance:0};
    assert.deepEqual(index.hitTest(x,y,0),wanted);
    assert.deepEqual(scan(scene).hitTest(x,y,0),wanted);
  }
});
test('logarithmic queries read only a bounded number of geometries and materialize one winning source',()=>{
  for(const n of [128,4096,32768]){
    const scene=buildRadialScene(cfg(n)),targets=arrayHits(scene.hitTargets);
    let reads=0,records=0;
    const range={...targets,geometryAt(i){reads++;return targets.geometryAt(i);},at(i){records++;return targets.at(i);}};
    const index=indexRadialTargets(range,scene.plot);
    assert.ok(index);
    assert.ok(reads<=n+2);assert.equal(records,0);
    const g=scene.hitTargets[Math.floor(n/3)].geometry,r=(g.innerRadius+g.outerRadius)/2,a=g.startAngle+g.sweep/2;
    reads=records=0;
    const hit=index.hitTest(g.x+r*Math.cos(a),g.y+r*Math.sin(a),6);
    assert.deepEqual(hit,{...scene.hitTargets[Math.floor(n/3)],distance:0});
    assert.ok(reads<=Math.ceil(Math.log2(n))+2,JSON.stringify({n,reads}));assert.equal(records,1);
    reads=records=0;
    assert.equal(index.hitTest(g.x+r/10,g.y,0),undefined);
    assert.ok(reads<=Math.ceil(Math.log2(n))+2);assert.equal(records,0);
    reads=records=0;
    assert.deepEqual(index.hitTest(g.x,g.y,g.innerRadius),{...scene.hitTargets[n-1],distance:g.innerRadius});
    assert.equal(reads,0);assert.equal(records,1);
  }
});
test('ineligible or altered geometry retains the general index; no unproved angular ordering',()=>{
  const scene=buildRadialScene(cfg(128)),p=scene.plot;
  const altered=(i,patch)=>scene.hitTargets.map((t,j)=>j===i?{...t,geometry:{...t.geometry,...patch}}:t);
  const g=scene.hitTargets[10].geometry;
  const overlap=altered(10,{startAngle:g.startAngle-g.sweep/4});
  const differentRing=altered(10,{outerRadius:g.outerRadius+1});
  const major=buildRadialScene(cfg(128,{data:Array.from({length:128},(_,i)=>({id:String(i),value:i===20?10000:1}))}));
  const reversed=scene.hitTargets.slice().reverse();
  for(const targets of [overlap,differentRing,major.hitTargets,reversed,scene.hitTargets.slice(0,10)]){
    assert.equal(indexRadialTargets(arrayHits(targets),p),undefined);
    const candidate={...scene,hitTargets:targets};
    const a=createHitIndex(candidate),b=scan(candidate);
    for(const q of [[256,256,500],[380,256,0],[420,420,6],[0,0,Number.MAX_VALUE]])assert.deepEqual(a.hitTest(...q),b.hitTest(...q));
  }
  const clipped={x:-20,y:-20,width:1,height:1};
  assert.equal(indexRadialTargets(arrayHits(scene.hitTargets),clipped),undefined);
});
test('radial engine lifecycle preserves lazy indexes, source order and previous standalone snapshots',()=>{
  const initial=cfg(256),old=buildRadialScene(initial),oldIndex=createHitIndex(old),oldOracle=scan(old);
  let fail=false,renders=0,updates=0;
  const rejection=Error('render rejected');
  const chart=createRadialChartEngine(initial,{render(){renders++;if(fail)throw rejection;},destroy(){}});
  chart.on('update',()=>updates++);
  const queries=[[400,256,0],[256,256,200],[256,256,0],[100,100,6],[200,200,Number.MAX_VALUE]];
  try{
    const frame=chart.getFrame();
    for(const q of queries)assert.deepEqual(chart.hitTest(...q),oldOracle.hitTest(...q));
    fail=true;assert.throws(()=>chart.update({...initial,startAngle:.3}),e=>e===rejection);
    assert.equal(chart.getFrame(),frame);assert.deepEqual(chart.getScene(),old);
    assert.deepEqual([renders,updates],[2,0]);
    for(const q of queries)assert.deepEqual(chart.hitTest(...q),oldOracle.hitTest(...q));
    fail=false;
    for(const spec of [{...initial,startAngle:.3,hiddenIds:['2','16']},cfg(1024,{kind:'pie'}),cfg(64,{hitTesting:false}),initial]){
      chart.update(spec);
      if(!spec.hitTesting){
        assert.throws(()=>chart.hitTest(256,256,0),{name:'Error',message:'Hit testing is disabled'});
        assert.equal(chart.getFrame().hitTesting,false);
        assert.equal(chart.getScene().hitTargets,undefined);
        for(const q of queries)assert.deepEqual(oldIndex.hitTest(...q),oldOracle.hitTest(...q));
        continue;
      }
      const fresh=scan(buildRadialScene(spec));
      for(const q of queries){
        assert.deepEqual(chart.hitTest(...q),fresh.hitTest(...q));
        assert.deepEqual(oldIndex.hitTest(...q),oldOracle.hitTest(...q));
      }
    }
    assert.deepEqual([renders,updates],[6,4]);
    for(const q of [[NaN,0,0],[0,Infinity,0],[0,0,-1],[0,0,Infinity]])
      assert.throws(()=>chart.hitTest(...q),{name:'RangeError',message:'Invalid hit query'});
  }finally{chart.destroy();}
});
