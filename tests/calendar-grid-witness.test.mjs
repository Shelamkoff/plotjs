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
