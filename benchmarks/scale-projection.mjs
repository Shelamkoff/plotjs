import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {LinearScale} from '../dist/index.js';
import {exactAffine} from '../dist/affine-fallback.js';

// Avoid overflow when subtracting very large opposite-sign endpoints.
function fraction(value, a, b) {
  if (value === a) return 0;
  if (value === b) return 1;
  const span = b - a;
  return Number.isFinite(span) ? (value - a) / span : (value / 2 - a / 2) / (b / 2 - a / 2);
}

function interpolate(a, b, t) {
  if (t === 0) return a;
  if (t === 1) return b;
  // Weighted endpoints avoid overflowing b-a across zero.
  const v = Math.sign(a) !== Math.sign(b) && a !== 0 && b !== 0
    ? a * (1 - t) + b * t
    : a + (b - a) * t;
  return Math.min(Math.max(a, b), Math.max(Math.min(a, b), v));
}

// Direction-specific policy chosen once, not from mutable data.
const MIN_NORMAL=2**-1022;
const CANCELLATION_RATIO=2**-26;
function affineMode(a,b,c,d) {
  const sourceSpan=Math.abs(b-a),targetSpan=Math.abs(d-c);
  // For a sign-crossing destination, even an ordinary-looking unit
  // fraction can lose the entire answer through cancellation.
  if(!Number.isFinite(sourceSpan)||!Number.isFinite(targetSpan)||
    sourceSpan<MIN_NORMAL||targetSpan<MIN_NORMAL||
    (c<0&&d>0)||(c>0&&d<0))return 2;
  // Use the smaller-magnitude endpoint as the origin on a range that
  // descends toward zero, preventing cancellation near its end.
  return Math.abs(d)<Math.abs(c)*CANCELLATION_RATIO?1:0;
}
function strictAffine(value,a,b,c,d,mode) {
  if(value===a)return c;
  if(value===b)return d;
  if(mode===2)return exactAffine(value,a,b,c,d);
  if(mode===1){
    const t=fraction(value,b,a);
    if(t<MIN_NORMAL)return exactAffine(value,a,b,c,d);
    return interpolate(d,c,t);
  }
  const t=fraction(value,a,b);
  // A nonzero real fraction may round to zero/subnormal before
  // multiplication by a large output span. Recover the final quotient.
  if(t<MIN_NORMAL)return exactAffine(value,a,b,c,d);
  return interpolate(c,d,t);
}


// The original unprotected ordinary path is included only for the
// representative safe ranges below, not as a correctness oracle.
class Alpha87{
 constructor(domain,range){this.domain=Object.freeze(domain);this.range=Object.freeze(range);Object.freeze(this);}
 map(value){
  const [a,b]=this.domain;
  if(!Number.isFinite(value)||value<a||value>b)throw new RangeError('Invalid value');
  return interpolate(this.range[0],this.range[1],fraction(value,a,b));
 }
}
class Alpha88{
 #mapMode;
 constructor(domain,range){
  this.domain=Object.freeze(domain);this.range=Object.freeze(range);
  this.#mapMode=affineMode(...domain,...range);Object.freeze(this);
 }
 map(value){
  const [a,b]=this.domain;
  if(!Number.isFinite(value)||value<a||value>b)throw new RangeError('Invalid value');
  return strictAffine(value,a,b,this.range[0],this.range[1],this.#mapMode);
 }
}
const n=1_000_000;
const values=Float64Array.from({length:n},(_,i)=>-100+200*((i*7919)%n)/(n-1));
const warmup=6,samples=12;
function run(scale){
 let sum=0;const start=performance.now();
 for(let i=0;i<n;i++)sum+=scale.map(values[i]);
 return {ms:performance.now()-start,sum};
}
function median(values){const a=[...values].sort((a,b)=>a-b);return (a[a.length/2-1]+a[a.length/2])/2;}
const results=[];
for(const [name,range] of [['ordinary-descending',[468,16]],['ordinary-ascending',[64,976]],['zero-endpoint',[468,0]]]){
 const versions={alpha87:new Alpha87([-100,100],[...range]),alpha88:new Alpha88([-100,100],[...range]),current:new LinearScale([-100,100],[...range])};
 const legacyParity=name!=='zero-endpoint';
 for(const value of values){
  const before=versions.alpha88.map(value),after=versions.current.map(value);
  assert.ok(Object.is(before,after));
  if(legacyParity)assert.ok(Object.is(versions.alpha87.map(value),after));
 }
 const keys=legacyParity?['alpha87','alpha88','current']:['alpha88','current'];
 const orders=legacyParity?[keys,[keys[1],keys[2],keys[0]],[keys[2],keys[0],keys[1]],[keys[2],keys[1],keys[0]],[keys[1],keys[0],keys[2]],[keys[0],keys[2],keys[1]]]:[keys,[keys[1],keys[0]]];
 const rows=[];
 for(let i=0;i<warmup+samples;i++){
  const row=Object.fromEntries(orders[i%orders.length].map(key=>[key,run(versions[key])]));
  assert.equal(row.current.sum,row.alpha88.sum);
  if(legacyParity)assert.equal(row.current.sum,row.alpha87.sum);
  if(i>=warmup)rows.push(row);
 }
 const result={name,alpha88Ms:median(rows.map(r=>r.alpha88.ms)),currentMs:median(rows.map(r=>r.current.ms)),pairedRatioToAlpha88:median(rows.map(r=>r.current.ms/r.alpha88.ms)),alpha88BitwiseParity:true};
 if(legacyParity){result.alpha87Ms=median(rows.map(r=>r.alpha87.ms));result.pairedRatioToAlpha87=median(rows.map(r=>r.current.ms/r.alpha87.ms));result.alpha87BitwiseParity=true;}
 results.push(result);
}
console.log('PLOTJS_SCALE_BENCH '+JSON.stringify({node:process.version,n,warmup,samples,results}));
