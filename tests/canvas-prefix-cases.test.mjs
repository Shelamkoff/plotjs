import test from 'node:test';
import assert from 'node:assert/strict';
import {prefixFixtures,summarizePrefixCases} from '../benchmarks/canvas-prefix-cases.mjs';

const variants=['put-full','copy-full','put-dirty'];
const states=[1,2,0,3,1,0,2,3];
function observed(fixture){
 return {...fixture,readback:'full',results:variants.map(variant=>({variant,comparisons:8,exact:true,referenceStable:true,referenceChangedPixels:0,maxChangedPixels:0,maxDelta:0,checks:states.map((state,step)=>({state,step,exact:true,changedPixels:0,maxDelta:0}))}))};
}

test('prefix audit shards retain every original workload and optional wide-gamut case',()=>{
 const expected=[
  ['scatter-opaque','scatter',1,true,'#ffffff',20000,'srgb'],
  ['scatter-alpha','scatter',1.25,true,'rgba(244,239,231,.55)',20000,'srgb'],
  ['scatter-no-alpha','scatter',1.25,false,'rgba(244,239,231,.55)',20000,'srgb'],
  ['bubble-opaque','bubble',1,true,'#ffffff',20000,'srgb'],
  ['bubble-alpha','bubble',1.25,true,'rgba(244,239,231,.55)',20000,'srgb'],
  ['bubble-no-alpha','bubble',1.25,false,'rgba(244,239,231,.55)',20000,'srgb'],
  ['line-opaque','line',1,true,'#ffffff',20000,'srgb'],
  ['line-alpha','line',1.25,true,'rgba(244,239,231,.55)',20000,'srgb'],
  ['line-no-alpha','line',1.25,false,'rgba(244,239,231,.55)',20000,'srgb'],
  ['scatter-transparent','scatter',1.25,true,'transparent',4096,'srgb'],
  ['bubble-low-alpha','bubble',.75,true,'rgba(249,1,125,.02)',4096,'srgb'],
  ['line-high-dpr','line',2,true,'transparent',4096,'srgb'],
  ['scatter-p3','scatter',1.25,true,'color(display-p3 1 0 .5 / .1)',4096,'display-p3']
 ];
 for(const p3 of [false,true]){
  const all=prefixFixtures('all',p3);
  assert.deepEqual(all.map(f=>[f.id,f.kind,f.ratio,f.alpha,f.background,f.count,f.colorSpace]),expected.slice(0,p3?13:12));
  const shards=['scatter','bubble','line'].flatMap(kind=>prefixFixtures(kind,p3));
  assert.deepEqual(shards.map(f=>f.id).sort(),all.map(f=>f.id).sort());
  assert.equal(new Set(shards.map(f=>f.id)).size,all.length);
 }
 assert.throws(()=>prefixFixtures('unknown',false),/Unknown prefix audit group/);
 assert.throws(()=>prefixFixtures('all',undefined),/Expected explicit P3 capability/);
});

test('prefix audit requires every distinct fixture and all eight ordered comparisons per variant',()=>{
 const fixtures=prefixFixtures('line',false),cases=fixtures.map(observed);
 const summary=summarizePrefixCases(fixtures,cases);
 assert.equal(summary.comparisons,96);
 assert.deepEqual(summary.summaries,variants.map(variant=>({variant,scenarios:4,exact:4,nonexact:0,inconclusive:0,maxChangedPixels:0,maxDelta:0})));
 assert.throws(()=>summarizePrefixCases(fixtures,cases.slice(1)),/Incomplete prefix audit/);
 assert.throws(()=>summarizePrefixCases(fixtures,[cases[0],cases[0],...cases.slice(2)]),/Unexpected prefix fixture/);
 for(const corrupt of [c=>{c.count=4096;},c=>{c.readback='partial';},c=>{c.results[1].variant='put-full';},c=>{c.results[0].checks.pop();},c=>{c.results[0].checks[3].state=1;},c=>{c.results[0].checks[0].changedPixels=2;},c=>{c.results[0].exact=false;}]){
  const bad=structuredClone(cases);corrupt(bad[0]);
  assert.throws(()=>summarizePrefixCases(fixtures,bad),/Unexpected prefix fixture|Invalid prefix evidence/);
 }
});

test('prefix audit reports real raster differences and unstable controls separately',()=>{
 const fixtures=prefixFixtures('bubble',false),cases=fixtures.map(observed);
 const changed=cases[0].results[0];changed.exact=false;changed.maxChangedPixels=3;changed.maxDelta=2;Object.assign(changed.checks[0],{exact:false,changedPixels:3,maxDelta:2});
 const unstable=cases[1].results[0];unstable.referenceStable=false;unstable.referenceChangedPixels=4;unstable.exact=false;
 const result=summarizePrefixCases(fixtures,cases);
 assert.deepEqual(result.summaries[0],{variant:'put-full',scenarios:4,exact:2,nonexact:1,inconclusive:1,maxChangedPixels:3,maxDelta:2});
 assert.equal(result.comparisons,96);
});
