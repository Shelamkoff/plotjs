import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {LinearScale} from '../dist/index.js';

function fraction(value,a,b){
 if(value===a)return 0;if(value===b)return 1;
 const span=b-a;return Number.isFinite(span)?(value-a)/span:(value/2-a/2)/(b/2-a/2);
}
function interpolate(a,b,t){
 if(t===0)return a;if(t===1)return b;
 const v=Math.sign(a)!==Math.sign(b)&&a!==0&&b!==0?a*(1-t)+b*t:a+(b-a)*t;
 return Math.min(Math.max(a,b),Math.max(Math.min(a,b),v));
}
class Previous{
 constructor(domain,range){this.domain=Object.freeze(domain);this.range=Object.freeze(range);Object.freeze(this);}
 map(value){
  const [a,b]=this.domain;
  if(!Number.isFinite(value)||value<a||value>b)throw new RangeError('Invalid value');
  return interpolate(this.range[0],this.range[1],fraction(value,a,b));
 }
}
const n=1_000_000;
const values=Float64Array.from({length:n},(_,i)=>-100+200*((i*7919)%n)/(n-1));
const old=new Previous([-100,100],[468,16]),next=new LinearScale([-100,100],[468,16]);
for(const value of values)assert.equal(next.map(value),old.map(value));
function run(scale){let sum=0;const start=performance.now();for(let i=0;i<n;i++)sum+=scale.map(values[i]);return {ms:performance.now()-start,sum};}
const rows=[];
for(let i=0;i<12;i++){
 let a,b;
 if(i%2===0){a=run(old);b=run(next);}else{b=run(next);a=run(old);}
 assert.equal(a.sum,b.sum);if(i>=4)rows.push({before:a.ms,after:b.ms,ratio:b.ms/a.ms});
}
const median=k=>{const a=rows.map(r=>r[k]).sort((a,b)=>a-b);return (a[3]+a[4])/2;};
console.log('PLOTJS_SCALE_BENCH '+JSON.stringify({node:process.version,n,warmup:4,samples:8,ordinaryBitwiseParity:true,previousMs:median('before'),currentMs:median('after'),pairedRatio:median('ratio')}));
