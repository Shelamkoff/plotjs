import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calendarTimeTicks} from '../dist/index.js';

// Documented clock grids, expressed in their natural units. Expected
// ticks are explicit lattice points, never taken from TimeScale.
const day=86400000;
const durations=[...[1,2,5,10,20,50,100,200,500],
 ...[1,2,5,10,15,30].map(n=>n*1000),
 ...[1,2,5,10,15,30].map(n=>n*60000),
 ...[1,2,3,6,12].map(n=>n*3600000),day,2*day,7*day,14*day];

test('every supported UTC clock grid includes matching boundaries and excludes adjacent out-of-domain milliseconds',()=>{
 let checked=0;
 for(const duration of durations){
  const origin=duration>=7*day?4*day:0;
  // 17 points force this grid instead of any preceding finer grid.
  const lattice=Array.from({length:17},(_,i)=>origin+(i-8)*duration);
  for(const left of [0,1])for(const right of [0,1]){
   const domain=[lattice[0]+left,lattice.at(-1)-right];
   assert.deepEqual(calendarTimeTicks(domain,17),lattice.slice(left,17-right),JSON.stringify({duration,domain}));
   checked++;
  }
 }
 assert.equal(checked,120);
});

test('small signed epoch windows match independent enumerated grids and complete integral fallback',()=>{
 // Enumerate the finite lattice once, then select in-window membership.
 // No division of interval endpoints or production tick helpers.
 const grids=[1,2,5,10,20,50,100].map(step=>Array.from({length:201},(_,i)=>i-100).filter(v=>v%step===0));
 let checked=0,fallbacks=0;
 for(let a=-32;a<32;a++)for(let b=a+1;b<=32;b++)for(const count of [2,3,5,9,17]){
  const selected=grids.map(grid=>grid.filter(v=>v>=a&&v<=b)).find(grid=>grid.length>=2&&grid.length<=count);
  const expected=selected??[...new Set(Array.from({length:count},(_,i)=>Math.round(a+(b-a)*i/(count-1))))];
  if(!selected)fallbacks++;
  assert.deepEqual(calendarTimeTicks([a,b],count),expected,JSON.stringify({a,b,count}));
  checked++;
 }
 assert.equal(checked,10400);
 assert.ok(fallbacks>0,'must exercise non-calendar fallback');
});

// Gregorian days before January 1 of an astronomical year. This does
// not use Date construction, UTC getters, or calendar grid ordinals
// calculated by PlotJS. Year zero is a leap year.
const yearDays=y=>365*y+Math.floor((y+3)/4)-Math.floor((y+99)/100)+Math.floor((y+399)/400);
function monthStart(ordinal){
 const year=Math.floor(ordinal/12),month=ordinal-year*12;
 const leap=year%4===0&&(year%100!==0||year%400===0);
 const lengths=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31];
 return (yearDays(year)-yearDays(1970)+lengths.slice(0,month).reduce((a,b)=>a+b,0))*day;
}
test('all representable UTC month and year grids respect the first millisecond of each boundary',()=>{
 const steps=[1,2,3,6,...[1,2,5,10,20,50,100,200,500,1000,2000,5000,10000,20000,50000,100000,200000].map(y=>y*12)];
 let checked=0;
 for(const step of steps){
  const radius=Math.min(8,Math.floor(240000*12/step)),count=2*radius+1;
  const lattice=Array.from({length:count},(_,i)=>monthStart((i-radius)*step));
  const offsets=radius===1?[[0,0],[0,1],[1,0]]:[[0,0],[0,1],[1,0],[1,1]];
  for(const [left,right] of offsets){
   const domain=[lattice[0]+left,lattice.at(-1)-right];
   assert.deepEqual(calendarTimeTicks(domain,count),lattice.slice(left,count-right),JSON.stringify({step,domain,count}));
   checked++;
  }
 }
 assert.equal(checked,83);
});

test('all supported UTC clock grids preserve exact alignment near both ECMAScript Date limits',()=>{
 const limit=8640000000000000;
 let checked=0;
 for(const duration of durations)for(const sign of [-1,1]){
  const origin=duration>=7*day?4*day:0;
  // Choose a known lattice sufficiently far inside the Date domain.
  // Its membership is explicit and independent of calendarTimeTicks.
  const center=Number((BigInt(sign)*BigInt(limit-32*duration)-BigInt(origin))/BigInt(duration));
  const lattice=Array.from({length:17},(_,i)=>origin+(center+i-8)*duration);
  assert.ok(lattice.every(v=>Number.isSafeInteger(v)&&Math.abs(v)<=limit));
  for(const left of [0,1])for(const right of [0,1]){
   const domain=[lattice[0]+left,lattice.at(-1)-right];
   assert.deepEqual(calendarTimeTicks(domain,17),lattice.slice(left,17-right),JSON.stringify({duration,sign,domain}));
   checked++;
  }
 }
 assert.equal(checked,240);
});

test('shifted Gregorian month windows select the first eligible grid, including negative off-grid ordinals and exact fallback',()=>{
 const years=[-271819,-100001,-400,-100,-1,0,1,99,100,1899,1999,2024,275740];
 const monthSteps=[1,2,3,6,...[1,2,5,10,20,50,100,200,500,1000,2000,5000,10000,20000,50000,100000,200000,500000,1000000].map(y=>y*12)];
 let checked=0,fallbacks=0;
 for(const year of years)for(const month of [0,1,5,11])for(const span of [25,37,61,97]){
  const first=year*12+month;
  const lattice=Array.from({length:span+1},(_,i)=>({ordinal:first+i,value:monthStart(first+i)}));
  for(const left of [0,1])for(const right of [0,1])for(const count of [2,3,5,7,17]){
   const a=lattice[0].value+left,b=lattice.at(-1).value-right;
   assert.ok(Number.isSafeInteger(a)&&Number.isSafeInteger(b)&&a<b&&Math.abs(a)<=8640000000000000&&Math.abs(b)<=8640000000000000);
   // Even the coarsest fixed-clock grid has more than count points.
   // Enumerate only month boundaries, with no Date getters or signed
   // ceiling/floor ordinal calculations from production.
   assert.ok(b-a>(count+1)*14*day);
   const inside=lattice.filter(item=>item.value>=a&&item.value<=b);
   const grid=monthSteps.map(step=>inside.filter(item=>item.ordinal%step===0).map(item=>item.value))
    .find(values=>values.length>=2&&values.length<=count);
   let expected=grid;
   if(!grid){
    fallbacks++;
    // Exact integer millisecond subdivision, ties toward +Infinity.
    // The offset is nonnegative even before the Unix epoch.
    const d=BigInt(count-1),delta=BigInt(b)-BigInt(a);
    expected=[...new Set(Array.from({length:count},(_,i)=>Number(BigInt(a)+(2n*delta*BigInt(i)+d)/(2n*d))))];
   }
   assert.deepEqual(calendarTimeTicks([a,b],count),expected,JSON.stringify({year,month,span,left,right,count}));
   checked++;
  }
 }
 assert.equal(checked,4160);
 assert.equal(fallbacks,408);
});

test('calendar grids across the complete Date domain use aligned extended years without expanding the domain',()=>{
 const limit=8640000000000000,domain=[-limit,limit];
 assert.deepEqual(calendarTimeTicks(domain,2),domain);
 for(const [count,years] of [[3,[-200000,0,200000]],[5,[-200000,-100000,0,100000,200000]]]){
  assert.deepEqual(calendarTimeTicks(domain,count),years.map(y=>monthStart(y*12)));
 }
});
