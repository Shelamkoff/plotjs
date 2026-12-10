import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildRadialScene,createHitIndex,createRadialChartEngine} from '../dist/index.js';
import {indexRadialTargets,indexTargets} from '../dist/hit.js';
import {arrayHits} from '../dist/hit-storage.js';

const M=Number.MAX_VALUE,m=Number.MIN_VALUE,tau=2*Math.PI;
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
function neighbor(value,step){
  if(value===0)return step<0?0:m;
  if(value===Infinity)return step<0?M:Infinity;
  const b=new DataView(new ArrayBuffer(8));b.setFloat64(0,value);b.setBigUint64(0,b.getBigUint64(0)+BigInt(step));return b.getFloat64(0);
}
test('certified annular misses require no geometry reads even with positive tolerance',()=>{
  for(const n of [128,8192,32768]){
    const scene=buildRadialScene(cfg(n)),{index,oracle,stats,reset}=measured(scene);
    const {x:cx,y:cy,innerRadius:r,outerRadius:R}=scene.hitTargets[0].geometry;
    const q=[[cx+r/4,cy,6],[cx-r/3,cy+r/4,10],[cx+R*.85,cy+R*.85,6],[cx-R*.9,cy-R*.9,10]];
    for(const args of q){
      assert.equal(oracle.hitTest(...args),undefined);reset();
      assert.equal(index.hitTest(...args),undefined);
      assert.deepEqual(stats,{geometry:0,records:0});
    }
    const accepted=[cx+r/4,cy,M];reset();
    assert.deepEqual(index.hitTest(...accepted),oracle.hitTest(...accepted));
    if(n>=8192)assert.ok(stats.geometry<n/4,'separated angular ranges may be rejected for accepted queries');
    else assert.ok(stats.geometry>=n-2,'small certified runs still use the shared-edge sweep');
    assert.equal(stats.records,1);
  }
});
test('radial miss guard never replaces the rounded primitive tolerance boundary',()=>{
  // Equal weights fix the negative cardinal seam at ordinal 64.
  const base=buildRadialScene(cfg(128,{startAngle:0,data:Array.from({length:128},(_,i)=>({id:String(i),value:1}))}));
  const P=2**53;
  // The rounded center subtraction loses a half-unit. The exact
  // radial boundary is still within the original tolerance.
  const outer=remap(base,{x:0,y:-P,width:2*P,height:2*P},P,0,P/2,P-1);
  const inner=remap(base,{x:0,y:-2*P,width:4*P,height:4*P},P,0,P-1,2*P);
  for(const [scene,x] of [[outer,.5],[inner,1.5]]){
    const {index,oracle,stats,reset}=measured(scene);
    // Exact X-axis clearance is 1/2 for either band. The negative
    // cardinal direction is the common seam of ordinals 63 and 64.
    const expected={...scene.hitTargets[64],distance:.5};
    assert.deepEqual(oracle.hitTest(x,0,.5),expected);
    reset();assert.deepEqual(index.hitTest(x,0,.5),expected);
    assert.ok(stats.geometry>0);
    for(const t of [0,.25,neighbor(.5,-1),neighbor(.5,1),M]){
      const wanted=t<.5?undefined:expected;
      assert.deepEqual(index.hitTest(x,0,t),wanted);
      assert.deepEqual(oracle.hitTest(x,0,t),wanted);
    }
  }
});
test('extreme scales bypass annular pruning and preserve the original scan',()=>{
  const base=buildRadialScene(cfg(64,{startAngle:0}));
  for(const exponent of [-1066,-1000,1000,1020]){
    const R=2**exponent,r=R/2,scene=remap(base,{x:-R,y:-R,width:2*R,height:2*R},0,0,r,R);
    const {index,oracle,stats,reset}=measured(scene);
    const q=[r/4,0,r/16];reset();
    assert.equal(oracle.hitTest(...q),undefined);
    assert.equal(index.hitTest(...q),undefined);
    assert.ok(stats.geometry>=scene.hitTargets.length-2);
    for(const x of [m,r/4,r,R,neighbor(R,-1)])for(const t of [0,r/16,r,M]){
      assert.deepEqual(index.hitTest(x,0,t),oracle.hitTest(x,0,t));
    }
  }
});
test('annular guard agrees with forced scans across normal scales, angles and exact tolerance neighbors',()=>{
  let state=0x100a99;const random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32);
  for(const exponent of [-900,-200,0,200,900]){
    const R=2**exponent;
    for(const kind of ['pie','donut']){
      const original=cfg(97,{startAngle:random()*tau,kind}),base=buildRadialScene({...original,hiddenIds:['2','8']});
      const r=kind==='pie'?0:R*(.1+.8*random()),cx=R/2,cy=-R/2;
      const scene=remap(base,{x:cx-2*R,y:cy-2*R,width:4*R,height:4*R},cx,cy,r,R);
      const {index,oracle}=measured(scene),publicIndex=createHitIndex(scene);
      for(let i=0;i<80;i++){
        const a=random()*tau;
        const radius=i%4===0?r*(1-2**-24):i%4===1?R*(1+2**-24):R*1.6*random();
        const x=cx+radius*Math.cos(a),y=cy+radius*Math.sin(a),best=oracle.hitTest(x,y,M);
        const t=best?.distance??0;
        for(const tolerance of [0,t,neighbor(t,-1),neighbor(t,1),R*random()/8,M]){
          const expected=oracle.hitTest(x,y,tolerance);
          assert.deepEqual(index.hitTest(x,y,tolerance),expected);
          assert.deepEqual(publicIndex.hitTest(x,y,tolerance),expected);
        }
      }
    }
  }
});
test('large terminal sectors and hidden rows preserve annular miss behavior on update',()=>{
  const original=cfg(128),old=buildRadialScene(original),standalone=createHitIndex(old),oldOracle=indexTargets(arrayHits(old.hitTargets),old.plot,0);
  let fail=false;const chart=createRadialChartEngine(original,{render(){if(fail)throw Error('rejected');},destroy(){}});
  const queries=[[256,260,6],[256,260,M],[460,460,6],[460,460,M],[380,256,6]];
  try{
    fail=true;assert.throws(()=>chart.update({...original,startAngle:1.2}),/rejected/);
    for(const q of queries)assert.deepEqual(chart.hitTest(...q),oldOracle.hitTest(...q));
    fail=false;
    for(const terminal of [0,127]){
      const spec={...original,hiddenIds:['2','8'],data:original.data.map((d,i)=>({...d,value:i===terminal?1e6:1}))};
      chart.update(spec);const fresh=buildRadialScene(spec),{index,oracle,stats,reset}=measured(fresh);
      for(const q of queries){
        const expected=oracle.hitTest(...q);reset();
        assert.deepEqual(index.hitTest(...q),expected);
        assert.deepEqual(chart.hitTest(...q),expected);
        assert.deepEqual(standalone.hitTest(...q),oldOracle.hitTest(...q));
        if(q[2]===6&&expected===undefined)assert.equal(stats.geometry,0);
      }
    }
  }finally{chart.destroy();}
});
