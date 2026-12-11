// Shared immutable workload manifest; no DOM or Node dependencies.
const kinds=['scatter','bubble','line'];
const variants=['put-full','copy-full','put-dirty'];
const states=[1,2,0,3,1,0,2,3];
const fixture=(id,kind,ratio,alpha,background,count=20000,colorSpace='srgb')=>Object.freeze({id,kind,ratio,alpha,background,count,colorSpace});
const standard=[...kinds.flatMap(kind=>[
 fixture(kind+'-opaque',kind,1,true,'#ffffff'),
 fixture(kind+'-alpha',kind,1.25,true,'rgba(244,239,231,.55)'),
 fixture(kind+'-no-alpha',kind,1.25,false,'rgba(244,239,231,.55)')
]),fixture('scatter-transparent','scatter',1.25,true,'transparent',4096),
 fixture('bubble-low-alpha','bubble',.75,true,'rgba(249,1,125,.02)',4096),
 fixture('line-high-dpr','line',2,true,'transparent',4096)];
const wideGamut=fixture('scatter-p3','scatter',1.25,true,'color(display-p3 1 0 .5 / .1)',4096,'display-p3');
export function prefixFixtures(group,p3){
 if(group!=='all'&&!kinds.includes(group))throw Error('Unknown prefix audit group: '+group);
 if(typeof p3!=='boolean')throw Error('Expected explicit P3 capability');
 return [...standard,...(p3?[wideGamut]:[])].filter(f=>group==='all'||f.kind===group);
}
function requireEvidence(ok,id){if(!ok)throw Error('Invalid prefix evidence: '+id);}
const nonnegative=n=>Number.isSafeInteger(n)&&n>=0;
function validateCase(f,c){
 if(!c||Object.entries(f).some(([key,value])=>c[key]!==value))throw Error('Unexpected prefix fixture: '+f.id);
 requireEvidence(c.readback==='full'&&Array.isArray(c.results)&&c.results.length===variants.length,f.id);
 for(const [index,r] of c.results.entries()){
  const id=f.id+'/'+variants[index];
  requireEvidence(r&&r.variant===variants[index]&&r.comparisons===states.length&&Array.isArray(r.checks)&&r.checks.length===states.length,id);
  requireEvidence(typeof r.referenceStable==='boolean'&&nonnegative(r.referenceChangedPixels)&&r.referenceStable===(r.referenceChangedPixels===0),id);
  for(const [step,check] of r.checks.entries())requireEvidence(check&&check.step===step&&check.state===states[step]&&nonnegative(check.changedPixels)&&nonnegative(check.maxDelta)&&check.maxDelta<=255&&check.exact===(check.changedPixels===0)&&check.exact===(check.maxDelta===0),id);
  requireEvidence(r.maxChangedPixels===Math.max(...r.checks.map(x=>x.changedPixels))&&r.maxDelta===Math.max(...r.checks.map(x=>x.maxDelta))&&r.exact===(r.referenceStable&&r.checks.every(x=>x.exact)),id);
 }
}
export function summarizePrefixCases(fixtures,cases){
 if(!Array.isArray(fixtures)||!fixtures.length||!Array.isArray(cases)||fixtures.length!==cases.length||new Set(fixtures.map(f=>f.id)).size!==fixtures.length)throw Error('Incomplete prefix audit');
 fixtures.forEach((f,i)=>validateCase(f,cases[i]));
 const summaries=variants.map((variant,i)=>{
  const rows=cases.map(c=>c.results[i]),stable=rows.filter(r=>r.referenceStable);
  return {variant,scenarios:rows.length,exact:stable.filter(r=>r.exact).length,nonexact:stable.filter(r=>!r.exact).length,inconclusive:rows.length-stable.length,maxChangedPixels:Math.max(0,...stable.map(r=>r.maxChangedPixels)),maxDelta:Math.max(0,...stable.map(r=>r.maxDelta))};
 });
 return {summaries,comparisons:cases.length*variants.length*states.length};
}
