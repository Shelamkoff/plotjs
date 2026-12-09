import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LogScale} from '../dist/index.js';

// log_2(2^k)=k: the expected data are exact powers of two and the
// physical lattice is constructed without production projection or
// transcendental functions. Log/exp are approximate: retain the
// existing wide-log Decimal oracle's 2048-ULP budget for normal inverse
// data. Subnormal data use a relative budget with one lattice unit as
// the rounding floor. Map error is bounded on the physical range scale.
const buffer=new DataView(new ArrayBuffer(8));
function bits(v){buffer.setFloat64(0,v);return buffer.getBigUint64(0);}
function inverseClose(actual,expected,context){
 assert.ok(Number.isFinite(actual)&&actual>0,context);
 const a=bits(actual),b=bits(expected),distance=a>b?a-b:b-a;
 const budget=expected<2**-1022?BigInt(Math.max(1,Math.ceil(expected/Number.MIN_VALUE*(2048*Number.EPSILON)))):2048n;
 assert.ok(distance<=budget,context+' inverse ULPs '+distance+' budget '+budget);
}
test('logarithmic projection and inverse follow an independent power-of-two lattice in signed physical ranges',()=>{
 const domains=[[-512,512],[-1000,-744],[700,956],[-1074,-818]];
 const ranges=[[-512,-256],[-192,64],[-128,128],[-8*2**1020,8*2**1020],[0,8*2**1020]];
 let checked=0;
 for(const [lo,hi] of domains)for(const [a,b] of ranges)for(const reverse of [false,true]){
  const domain=[2**lo,2**hi],range=reverse?[b,a]:[a,b],scale=new LogScale(domain,range);
  const data=Array.from({length:17},(_,i)=>2**(lo+(hi-lo)*i/16));
  // Weighted endpoints stay finite even when the complete span overflows.
  const physical=Array.from({length:17},(_,i)=>range[0]*(1-i/16)+range[1]*(i/16));
  assert.equal(scale.map(data[0]),range[0]);assert.equal(scale.map(data[16]),range[1]);
  assert.equal(scale.invert(range[0]),data[0]);assert.equal(scale.invert(range[1]),data[16]);
  const magnitude=Math.max(Math.abs(a),Math.abs(b)),tolerance=magnitude*(2048*Number.EPSILON);
  assert.ok(Number.isFinite(tolerance)&&tolerance>0);
  const ticks=scale.ticks(17);assert.equal(ticks.length,17);
  for(let i=0;i<17;i++){
   const context=JSON.stringify({domain,range,index:i,expected:data[i]});
   const p=scale.map(data[i]);assert.ok(Number.isFinite(p),context);
   assert.ok(Math.abs(p-physical[i])<=tolerance,context+' map expected '+physical[i]+' got '+p);
   inverseClose(scale.invert(physical[i]),data[i],context);
   inverseClose(ticks[i],data[i],context+' tick');
   checked++;
  }
 }
 assert.equal(checked,680);
});
