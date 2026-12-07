import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {LinearScale,LogScale} from '../dist/index.js';
function distance(a,b){const r=(b-a)/a;return Number.isFinite(r)?Math.log1p(r):Math.log(b)-Math.log(a);}
class Previous{
 #span;#unit;
 constructor(domain,range){this.domain=Object.freeze(domain);this.#span=distance(...domain);this.#unit=new LinearScale([0,1],range);this.range=this.#unit.range;Object.freeze(this);}
 map(value){
  const [a,b]=this.domain;if(!Number.isFinite(value)||value<a||value>b)throw new RangeError();
  const t=value===a?0:value===b?1:Math.min(1,Math.max(0,distance(a,value)/this.#span));return this.#unit.map(t);
 }
 invert(position){
  const [a,b]=this.domain,t=this.#unit.invert(position);
  if(t===0)return a;if(t===1)return b;
  const delta=this.#span*t,first=Math.min(delta,700),second=Math.min(delta-first,700);
  return Math.max(a,Math.min(b,(a+a*Math.expm1(first))*Math.exp(second)*Math.exp(delta-first-second)));
 }
}
const n=1_000_000,domain=[1e-4,1e4],range=[468,16],old=new Previous(domain,range),current=new LogScale(domain,range);
const positions=Float64Array.from({length:n},(_,i)=>range[0]+(range[1]-range[0])*((i*7919)%n)/(n-1));
const data=Float64Array.from(positions,p=>old.invert(p));
const cases=[['map',data],['invert',positions]],results=[];
const median=a=>{a=[...a].sort((a,b)=>a-b);return(a[a.length/2-1]+a[a.length/2])/2;};
for(const [method,input] of cases){
 let maxDifference=0;
 for(const x of input){
  const a=old[method](x),b=current[method](x);
  const error=method==='map'?Math.abs(a-b):Math.abs((a-b)/a);
  assert.ok(error<= (method==='map'?1e-9:1e-12));maxDifference=Math.max(maxDifference,error);
 }
 function run(scale){let sum=0;const start=performance.now();for(let i=0;i<n;i++)sum+=scale[method](input[i]);return {ms:performance.now()-start,sum};}
 const rows=[];
 for(let i=0;i<12;i++){
  let a,b;if(i%2===0){a=run(old);b=run(current);}else{b=run(current);a=run(old);}
  assert.ok(Math.abs((a.sum-b.sum)/a.sum)<1e-12);
  if(i>=4)rows.push({before:a.ms,after:b.ms,ratio:b.ms/a.ms});
 }
 results.push({method,maxDifference,previousMs:median(rows.map(r=>r.before)),currentMs:median(rows.map(r=>r.after)),pairedRatio:median(rows.map(r=>r.ratio))});
}
console.log('PLOTJS_LOG_SCALE_BENCH '+JSON.stringify({node:process.version,n,warmup:4,samples:8,results}));
