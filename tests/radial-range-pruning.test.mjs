import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildRadialScene,createHitIndex,createRadialChartEngine} from '../dist/index.js';
import {indexRadialTargets,indexTargets} from '../dist/hit.js';
import {arrayHits} from '../dist/hit-storage.js';

const tau=2*Math.PI,M=Number.MAX_VALUE,m=Number.MIN_VALUE;
function cfg(n,extra={}){
  return {kind:'donut',width:512,height:512,startAngle:.37,hitTesting:true,data:Array.from({length:n},(_,i)=>({id:String(i),value:1+i%7})),...extra};
}
function measured(scene){
  const range=arrayHits(scene.hitTargets),stats={geometry:0,records:0};
  const index=indexRadialTargets({...range,geometryAt(i){stats.geometry++;return range.geometryAt(i);},at(i){stats.records++;return range.at(i);}},scene.plot);
  assert.ok(index);
  const oracle=indexTargets(range,scene.plot,0);
  return {index,oracle,stats,reset(){stats.geometry=0;stats.records=0;}};
}
function remap(scene,plot,cx,cy,r,R){
  return {...scene,plot,hitTargets:scene.hitTargets.map(t=>({...t,geometry:{...t.geometry,x:cx,y:cy,innerRadius:r,outerRadius:R}}))};
}
function uniform(n){
  const base=buildRadialScene(cfg(n,{startAngle:0,data:Array.from({length:n},(_,i)=>({id:String(i),value:1}))}));
  return remap(base,{x:-2,y:-2,width:4,height:4},0,0,1,2);
}
function adjacent(value,step){
  if(value===0)return step<0?0:m;
  if(value===Infinity)return step<0?M:Infinity;
  const b=new DataView(new ArrayBuffer(8));b.setFloat64(0,value);b.setBigUint64(0,b.getBigUint64(0)+BigInt(step));return b.getFloat64(0);
}
function compare(scene,queries){
  const {index,oracle}=measured(scene),publicIndex=createHitIndex(scene);
  for(const q of queries){
    const expected=oracle.hitTest(...q);
    assert.deepEqual(index.hitTest(...q),expected,JSON.stringify(q));
    assert.deepEqual(publicIndex.hitTest(...q),expected);
  }
}
test('accepted hole and exterior nearest queries reject separated angular ranges',()=>{
  for(const n of [512,8192,32768]){
    const scene=buildRadialScene(cfg(n)),{index,oracle,stats,reset}=measured(scene);
    const {x:cx,y:cy,innerRadius:r,outerRadius:R}=scene.hitTargets[0].geometry;
    for(const [a,rad] of [[.7,r*.5],[3.1,r*.7],[Math.PI/4,R*1.1],[5*Math.PI/4,R*1.2]]){
      const q=[cx+rad*Math.cos(a),cy+rad*Math.sin(a),M],expected=oracle.hitTest(...q);
      assert.ok(expected?.distance>0);
      reset();assert.deepEqual(index.hitTest(...q),expected);
      assert.equal(stats.records,1);
      assert.ok(stats.geometry<=Math.min(n/2,256),JSON.stringify({n,q,stats}));
      for(const t of [adjacent(expected.distance,-1),expected.distance,adjacent(expected.distance,1)]){
        assert.deepEqual(index.hitTest(q[0],q[1],t),oracle.hitTest(q[0],q[1],t));
      }
    }
  }
});
test('a range containing the query direction must retain later nearly coincident rounded ties',()=>{
  const base=uniform(1024);
  const angles=Array.from({length:1025},(_,i)=>i*tau/1024);
  for(let i=257;i<=263;i++)angles[i]=Math.PI/2+(i-256)*2**-50;
  const scene={...base,hitTargets:base.hitTargets.map((t,i)=>({...t,geometry:{...t.geometry,startAngle:angles[i],sweep:angles[i+1]-angles[i]}}))};
  const {index,oracle}=measured(scene);
  const wanted={...scene.hitTargets[263],distance:.5};
  assert.deepEqual(oracle.hitTest(0,.5,M),wanted);
  for(const t of [adjacent(.5,-1),.5,adjacent(.5,1),M]){
    const expected=t<.5?undefined:wanted;
    assert.deepEqual(index.hitTest(0,.5,t),expected);
    assert.deepEqual(oracle.hitTest(0,.5,t),expected);
  }
});
test('the nearer of both range boundaries protects a later tie across a binary split',()=>{
  const scene=uniform(1024),{index,oracle}=measured(scene);
  const x=-.5,y=2**-50;
  const wanted={...scene.hitTargets[512],distance:.5};
  assert.deepEqual(oracle.hitTest(x,y,M),wanted);
  for(const t of [adjacent(.5,-1),.5,adjacent(.5,1),M]){
    const expected=t<.5?undefined:wanted;
    assert.deepEqual(index.hitTest(x,y,t),expected);
    assert.deepEqual(oracle.hitTest(x,y,t),expected);
  }
});
test('near-center and extreme-scale queries retain the complete shared-edge fallback',()=>{
  const base=uniform(1024);
  const {index,oracle,stats,reset}=measured(base);
  for(const [x,y] of [[2**-12,2**-13],[m,m],[-m,m]]){
    const q=[x,y,M];reset();assert.deepEqual(index.hitTest(...q),oracle.hitTest(...q));
    assert.ok(stats.geometry>=base.hitTargets.length-2);assert.equal(stats.records,1);
  }
  for(const e of [-1066,-1000,1000,1020]){
    const R=2**e,r=R/2,scene=remap(base,{x:-R,y:-R,width:2*R,height:2*R},0,0,r,R);
    const measuredIndex=measured(scene),q=[r/4,0,M];
    measuredIndex.reset();assert.deepEqual(measuredIndex.index.hitTest(...q),measuredIndex.oracle.hitTest(...q));
    assert.ok(measuredIndex.stats.geometry>=scene.hitTargets.length-2);
    compare(scene,[[r/4,0,r],[r/4,r/8,r],[r,0,m],[0,0,r],[R,0,0]]);
  }
});
test('range pruning agrees with reverse scans across exponent scales, skew and terminal sweeps',()=>{
  let state=0x101a100;const random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32);
  const n=769;
  for(const exponent of [-900,-200,0,200,900]){
    const R=2**exponent,cx=R/2,cy=-R/2;
    for(const dominant of [-1,0,n-1]){
      const kind=dominant===-1?'pie':'donut',base=cfg(n,{startAngle:random()*tau,kind});
      const data=base.data.map((d,i)=>({...d,value:i===dominant?1e6:1+9*random()}));
      const original=buildRadialScene({...base,data,hiddenIds:['2','8','99']});
      const r=kind==='pie'?0:R*(.2+.65*random());
      const scene=remap(original,{x:cx-2*R,y:cy-2*R,width:4*R,height:4*R},cx,cy,r,R);
      const {index,oracle}=measured(scene);
      for(let i=0;i<32;i++){
        const a=random()*tau;
        const rad=i%4===0?r*(1-2**-24):i%4===1?R*(1+2**-24):i%4===2?r*random():R*(1+.3*random());
        const x=cx+rad*Math.cos(a),y=cy+rad*Math.sin(a),best=oracle.hitTest(x,y,M),t=best?.distance??0;
        for(const tolerance of [0,t,adjacent(t,-1),adjacent(t,1),R*random()/8,M]){
          assert.deepEqual(index.hitTest(x,y,tolerance),oracle.hitTest(x,y,tolerance));
        }
      }
    }
  }
});
test('range search retains independent standalone and committed results across updates and failures',()=>{
  const initial=cfg(1024),scene=buildRadialScene(initial),old=createHitIndex(scene),oldScan=measured(scene).oracle;
  let fail=false;
  const chart=createRadialChartEngine(initial,{render(){if(fail)throw Error('rejected');},destroy(){}});
  const queries=[[256,260,200],[256,200,200],[450,450,100],[32,32,1],[256,256,200]];
  try{
    for(const q of queries)assert.deepEqual(chart.hitTest(...q),oldScan.hitTest(...q));
    fail=true;assert.throws(()=>chart.update({...initial,startAngle:1.3}),/rejected/);
    for(const q of queries)assert.deepEqual(chart.hitTest(...q),oldScan.hitTest(...q));
    fail=false;const next={...initial,startAngle:1.3,hiddenIds:['2','8','12']};chart.update(next);
    const nextScan=measured(buildRadialScene(next)).oracle;
    for(const q of queries){assert.deepEqual(chart.hitTest(...q),nextScan.hitTest(...q));assert.deepEqual(old.hitTest(...q),oldScan.hitTest(...q));}
  }finally{chart.destroy();}
});

test('large radial search preserves independently known cardinal winners while pruning separated angular ranges',()=>{
  for(const n of [512,8192]){
    const base=uniform(n),scene={...base,plot:{x:-4,y:-4,width:8,height:8}};
    const {index,oracle,stats,reset}=measured(scene);
    // Cardinal rays have exact unit norm. At radius 1/2 or 5/2
    // the nearest ring boundary is exactly 1/2 away. Adjacent
    // sectors share a closed boundary, so the later ordinal wins.
    for(const [u,v,ordinal] of [[1,0,n-1],[0,1,n/4],[-1,0,n/2],[0,-1,3*n/4]]){
      for(const radius of [.5,2.5]){
        const q=[u*radius,v*radius],wanted={...scene.hitTargets[ordinal],distance:.5};
        reset();assert.deepEqual(index.hitTest(...q,.5),wanted);
        assert.equal(stats.records,1);
        assert.ok(stats.geometry<=Math.min(n/2,256),JSON.stringify({n,q,stats}));
        assert.deepEqual(oracle.hitTest(...q,.5),wanted);
        for(const tolerance of [0,adjacent(.5,-1),adjacent(.5,1),M]){
          const expected=tolerance<.5?undefined:wanted;
          assert.deepEqual(index.hitTest(...q,tolerance),expected);
          assert.deepEqual(oracle.hitTest(...q,tolerance),expected);
        }
      }
    }
  }
});
