import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildRadialScene,createHitIndex,createRadialChartEngine} from '../dist/index.js';
import {indexRadialTargets,indexTargets} from '../dist/hit.js';
import {arrayHits} from '../dist/hit-storage.js';

const tau=2*Math.PI,m=Number.MIN_VALUE,M=Number.MAX_VALUE;
function config(n,extra={}){
  return {kind:'donut',width:512,height:512,startAngle:0,hitTesting:true,data:Array.from({length:n},(_,i)=>({id:String(i),value:1})),...extra};
}
function pair(scene){
  const range=arrayHits(scene.hitTargets),optimized=indexRadialTargets(range,scene.plot);
  assert.ok(optimized,'fixture must certify the shared-edge path');
  return [optimized,indexTargets(range,scene.plot,0)];
}
function compare(scene,queries){
  const [optimized,reference]=pair(scene),publicIndex=createHitIndex(scene);
  for(const [x,y,t] of queries){
    const expected=reference.hitTest(x,y,t);
    assert.deepEqual(optimized.hitTest(x,y,t),expected,JSON.stringify([x,y,t]));
    assert.deepEqual(publicIndex.hitTest(x,y,t),expected);
  }
}
function next(value,delta){
  if(value===0)return delta>0?m:0;
  if(value===Infinity)return delta<0?M:Infinity;
  const bits=new DataView(new ArrayBuffer(8));bits.setFloat64(0,value);
  bits.setBigUint64(0,bits.getBigUint64(0)+BigInt(delta));
  return bits.getFloat64(0);
}
test('shared-edge nearest queries preserve complete scan distances and tolerance boundaries',()=>{
  let state=0x99a8f3;
  const random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32);
  for(const origin of [0,.37,Math.PI,4.1,tau-.3]){
    for(const n of [64,257]){
      const cfg=config(n,{startAngle:origin}),data=cfg.data.map(d=>({...d,value:1+9*random()}));
      const scene=buildRadialScene({...cfg,data}),[fast,oracle]=pair(scene);
      const {x:cx,y:cy,innerRadius:r,outerRadius:R}=scene.hitTargets[0].geometry;
      let positive=0,zero=0,outside=0;
      for(let i=0;i<100;i++){
        const a=random()*tau;
        const radius=i%2?r*random():R*(1+random()*.35);
        const x=cx+radius*Math.cos(a),y=cy+radius*Math.sin(a),expected=oracle.hitTest(x,y,M);
        assert.deepEqual(fast.hitTest(x,y,M),expected);
        if(!expected){
          outside++;
          for(const t of [0,6])assert.equal(fast.hitTest(x,y,t),undefined);
        }else if(expected.distance===0){
          zero++;
          for(const t of [0,6])assert.deepEqual(fast.hitTest(x,y,t),expected);
        }else{
          positive++;
          for(const t of [0,6,expected.distance,next(expected.distance,-1),next(expected.distance,1)]){
            assert.deepEqual(fast.hitTest(x,y,t),oracle.hitTest(x,y,t));
          }
        }
      }
      assert.equal(positive+zero+outside,100);assert.ok(positive>=30);
    }
  }
});
test('remote rounded ties and subnormal displacements retain later draw order',()=>{
  const base=buildRadialScene(config(128));
  const scene={...base,plot:{x:-2,y:-2,width:4,height:4},hitTargets:base.hitTargets.map(t=>({...t,geometry:{...t.geometry,x:0,y:0,innerRadius:1,outerRadius:2}}))};
  const [fast,oracle]=pair(scene);
  // Each subnormal diagonal displacement disappears in the ordinary
  // scaled edge-distance calculation. Across four well-separated
  // query directions at least one nearest tie must be remote. Do not
  // hard-code which trigonometric ray achieves the smallest rounded
  // norm: sin/cos/hypot results can differ between JS runtimes.
  let remote=false,tied=false;
  const individual=scene.hitTargets.map(t=>indexTargets(arrayHits([t]),scene.plot,0));
  for(const [x,y,angular] of [[m,m,16],[-m,m,48],[-m,-m,80],[m,-m,112]]){
    const expected=oracle.hitTest(x,y,M);
    assert.ok(expected.distance>0&&expected.distance<=1);
    const minima=[];
    for(const index of individual){
      const hit=index.hitTest(x,y,M);
      if(hit?.distance===expected.distance)minima.push(hit.source.datumIndex);
    }
    assert.equal(expected.source.datumIndex,minima.at(-1));
    tied||=minima.length>1;
    const separation=Math.abs(expected.source.datumIndex-angular);
    remote||=Math.min(separation,128-separation)>2;
    assert.deepEqual(fast.hitTest(x,y,M),expected);
  }
  assert.ok(remote,'at least one rounded nearest target is not angularly adjacent');
  assert.ok(tied,'at least one query must exercise an exact distance tie');
  for(const [x,y] of [[m,m],[m,0],[0,m],[-m,m],[-m,-m],[m,-m],[2**-54,0],[0,2**-54],[0,0]]){
    const hit=oracle.hitTest(x,y,M);
    for(const t of [0,next(hit.distance,-1),hit.distance,next(hit.distance,1),M]){
      assert.deepEqual(fast.hitTest(x,y,t),oracle.hitTest(x,y,t));
    }
  }
  assert.equal(fast.hitTest(0,0,1).source.datumIndex,127);
});
test('shared-edge sweep retains exact recovery at extreme radii and original-coordinate gaps',()=>{
  const base=buildRadialScene(config(128,{startAngle:.37}));
  for(const exponent of [-1066,-1020,-400,400,900]){
    const R=2**exponent,r=R/2,cx=R,cy=-R;
    const scene={...base,plot:{x:-2*R,y:-3*R,width:5*R,height:4*R},hitTargets:base.hitTargets.map(t=>({...t,geometry:{...t.geometry,x:cx,y:cy,innerRadius:r,outerRadius:R}}))};
    const queries=[];
    for(const i of [0,1,7,17,31,63,97,127]){
      const a=base.hitTargets[i].geometry.startAngle;
      for(const radius of [r/2,R*.99,R,next(R,1),R*1.1]){
        const x=cx+radius*Math.cos(a),y=cy+radius*Math.sin(a);
        for(const t of [0,r/16,r,M])queries.push([x,y,t]);
      }
    }
    compare(scene,queries);
  }
});
test('major terminal sectors and hidden rows preserve full distance semantics',()=>{
  for(const dominant of [0,127]){
    const cfg=config(128,{startAngle:.7}),data=cfg.data.map((d,i)=>({...d,value:i===dominant?10000:1}));
    const scene=buildRadialScene({...cfg,data,hiddenIds:['2','99']});
    const {x:cx,y:cy,innerRadius:r,outerRadius:R}=scene.hitTargets[0].geometry;
    assert.ok(scene.hitTargets[dominant===0?0:scene.hitTargets.length-1].geometry.sweep>Math.PI);
    const queries=[];
    for(let i=0;i<48;i++){
      const a=i*tau/48;
      for(const radius of [r*.3,(r+R)/2,R*1.05]){
        const x=cx+radius*Math.cos(a),y=cy+radius*Math.sin(a);
        for(const t of [0,6,100,M])queries.push([x,y,t]);
      }
    }
    compare(scene,queries);
  }
});
test('linear nearest sweep evaluates each shared segment at most once and materializes one result',()=>{
  const n=4096,scene=buildRadialScene(config(n,{startAngle:.37})),range=arrayHits(scene.hitTargets);
  let records=0,reads=0;
  const index=indexRadialTargets({...range,geometryAt(i){reads++;return range.geometryAt(i);},at(i){records++;return range.at(i);}},scene.plot);
  assert.ok(index);
  const {x:cx,y:cy,innerRadius:r}=scene.hitTargets[0].geometry,a=.7;
  // Near-center queries deliberately retain the full shared-edge
  // sweep so its operation-count regression remains independently tested.
  const q=[cx+r*2**-12*Math.cos(a),cy+r*2**-12*Math.sin(a),M];
  const expected=indexTargets(range,scene.plot,0).hitTest(...q);
  assert.ok(expected.distance>0);
  const originalHypot=Math.hypot,originalSin=Math.sin,originalCos=Math.cos;
  let hypot=0,sin=0,cos=0;
  Math.hypot=(...v)=>{hypot++;return originalHypot(...v);};
  Math.sin=v=>{sin++;return originalSin(v);};
  Math.cos=v=>{cos++;return originalCos(v);};
  let actual;reads=records=0;
  try{actual=index.hitTest(...q);}finally{Math.hypot=originalHypot;Math.sin=originalSin;Math.cos=originalCos;}
  assert.deepEqual(actual,expected);
  assert.ok(hypot<=n+20,JSON.stringify({n,hypot}));
  assert.ok(sin<=n+32&&cos<=n+32,JSON.stringify({n,sin,cos}));
  assert.ok(reads<=n+Math.ceil(Math.log2(n))+2);
  assert.equal(records,1);
});
test('nearest sweep keeps committed and standalone snapshots independent after render failure and update',()=>{
  const cfg=config(256),scene=buildRadialScene(cfg),old=createHitIndex(scene),oracle=indexTargets(arrayHits(scene.hitTargets),scene.plot,0);
  const queries=[[256,260,200],[256,200,200],[480,480,100],[32,32,1]];
  let fail=false;
  const c=createRadialChartEngine(cfg,{render(){if(fail)throw Error('rejected');},destroy(){}});
  try{
    for(const q of queries)assert.deepEqual(c.hitTest(...q),oracle.hitTest(...q));
    fail=true;assert.throws(()=>c.update({...cfg,startAngle:.37}),/rejected/);
    for(const q of queries)assert.deepEqual(c.hitTest(...q),oracle.hitTest(...q));
    fail=false;const next={...cfg,startAngle:.37,hiddenIds:['2','31','71']};c.update(next);
    const fresh=buildRadialScene(next),ref=indexTargets(arrayHits(fresh.hitTargets),fresh.plot,0);
    for(const q of queries){assert.deepEqual(c.hitTest(...q),ref.hitTest(...q));assert.deepEqual(old.hitTest(...q),oracle.hitTest(...q));}
  }finally{c.destroy();}
});

test('certified radial nearest picks match literal cardinal seam ordinals and exact ring distances',()=>{
  // The chosen rays are exactly cardinal. Every other sector has
  // a strictly separated angular endpoint for these noncentral
  // queries. No scan or primitive distance implementation determines
  // the expected winner or tolerance. Exercise both the shared sweep
  // and large-ring branch-and-bound at normal and extreme scales.
  for(const [count,exponent] of [[64,-1060],[64,0],[64,900],[512,-1060],[512,0],[512,900],[4096,0]]){
    const scale=2**exponent,cx=2*scale,cy=-3*scale,r=4*scale,R=8*scale;
    const plot={x:cx-16*scale,y:cy-16*scale,width:32*scale,height:32*scale};
    const step=tau/count;
    const targets=Array.from({length:count},(_,i)=>({
      source:{kind:'radial',datumIndex:i,datum:{id:'s'+i,value:i+1}},
      geometry:{kind:'sector',x:cx,y:cy,innerRadius:r,outerRadius:R,startAngle:i*step,sweep:(i+1)*step-i*step}
    }));
    const scene={coordinateSystem:'radial',plot,hitTargets:targets};
    const [optimized,reference]=pair(scene),publicIndex=createHitIndex(scene);
    const directions=[[1,0,count-1],[0,1,count/4],[-1,0,count/2],[0,-1,3*count/4]];
    for(const [u,v,ordinal] of directions)for(const [radius,gap] of [
      [3.5*scale,.5*scale],[r,0],[6*scale,0],[R,0],[8.5*scale,.5*scale]
    ]){
      const x=cx+u*radius,y=cy+v*radius,wanted={...targets[ordinal],distance:gap};
      for(const index of [optimized,reference,publicIndex]){
        assert.deepEqual(index.hitTest(x,y,gap),wanted,JSON.stringify({count,exponent,u,v,radius}));
        if(gap){
          assert.equal(index.hitTest(x,y,next(gap,-1)),undefined);
          assert.equal(index.hitTest(x,y,0),undefined);
        }
      }
    }
    const center={...targets[count-1],distance:r};
    for(const index of [optimized,reference,publicIndex]){
      assert.deepEqual(index.hitTest(cx,cy,r),center);
      assert.equal(index.hitTest(cx,cy,next(r,-1)),undefined);
      assert.equal(index.hitTest(cx,cy,0),undefined);
      assert.equal(index.hitTest(plot.x-scale,cy,M),undefined);
    }
  }
});
