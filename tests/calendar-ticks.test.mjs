import {test} from 'node:test';
import assert from 'node:assert/strict';
import {TimeScale,calendarTimeTicks,buildScene,createChartEngine} from '../dist/index.js';

const DAY=86400000,LIMIT=8640000000000000;
const utc=(iso)=>Date.parse(iso+'T00:00:00.000Z');
const iso=ticks=>ticks.map(t=>new Date(t).toISOString());
const days=ticks=>iso(ticks).map(s=>s.split('T')[0]);

test('calendar time ticks select bounded UTC-aligned subday, day and Monday week grids',()=>{
 assert.deepEqual(calendarTimeTicks([-3500,3500],4),[-2000,0,2000]);
 assert.deepEqual(calendarTimeTicks([1,9],2),[1,9]); // fewer than two ticks on qualifying calendar grids
 assert.deepEqual(calendarTimeTicks([1,2],1000),[1,2]);
 assert.deepEqual(calendarTimeTicks([0,90000],4),[0,30000,60000,90000]);
 const midnight=utc('2024-03-10');
 assert.deepEqual(calendarTimeTicks([midnight,midnight+12*3600000],5),[0,3,6,9,12].map(h=>midnight+h*3600000));
 assert.deepEqual(days(calendarTimeTicks([utc('2024-03-09'),utc('2024-03-12')],4)),['2024-03-09','2024-03-10','2024-03-11','2024-03-12']);
 assert.deepEqual(days(calendarTimeTicks([utc('2024-01-02'),utc('2024-01-31')],5)),['2024-01-08','2024-01-15','2024-01-22','2024-01-29']);
 assert.deepEqual(days(calendarTimeTicks([utc('1969-12-02'),utc('1969-12-31')],5)),['1969-12-08','1969-12-15','1969-12-22','1969-12-29']);
});

test('month, quarter and year ticks honor leap years and unequal real calendar durations',()=>{
 for(const y of ['1900','2000','2023','2024']){
  const ticks=calendarTimeTicks([utc(y+'-01-01'),utc(y+'-04-01')],4);
  assert.deepEqual(days(ticks),['01','02','03','04'].map(m=>y+'-'+m+'-01'));
  assert.equal((ticks[1]-ticks[0])/DAY,31);
  assert.equal((ticks[2]-ticks[1])/DAY,y==='2000'||y==='2024'?29:28);
 }
 assert.deepEqual(days(calendarTimeTicks([utc('2024-01-01'),utc('2025-01-01')],5)),['2024-01-01','2024-04-01','2024-07-01','2024-10-01','2025-01-01']);
 assert.deepEqual(days(calendarTimeTicks([utc('2020-01-01'),utc('2023-01-01')],4)),['2020-01-01','2021-01-01','2022-01-01','2023-01-01']);
 assert.deepEqual(days(calendarTimeTicks([utc('2000-01-01'),utc('2040-01-01')],5)),['2000-01-01','2010-01-01','2020-01-01','2030-01-01','2040-01-01']);
 assert.deepEqual(days(calendarTimeTicks([utc('2024-01-16'),utc('2024-04-18')],4)),['2024-02-01','2024-03-01','2024-04-01']);
});

test('calendar starts match independent Gregorian day arithmetic including astronomical year zero and extended years',()=>{
 // Integer civil-date conversion independent of JavaScript Date construction.
 function civil(year,month,day=1){
  const y=year-(month<=2?1:0),era=Math.floor(y/400),yoe=y-era*400;
  const doy=Math.floor((153*(month+(month>2?-3:9))+2)/5)+day-1;
  const doe=yoe*365+Math.floor(yoe/4)-Math.floor(yoe/100)+doy;
  return (era*146097+doe-719468)*DAY;
 }
 let state=0x9a14d523;
 const next=()=>state=(Math.imul(state,1664525)+1013904223)>>>0;
 const years=[-271820,-200000,-400,-100,-1,0,1,4,99,100,1582,1900,2000,2024,2400,200000,275750];
 for(let i=0;i<256;i++)years.push(next()%540000-270000);
 for(const year of years){
  const monthly=[1,2,3,4].map(m=>civil(year,m));
  assert.deepEqual(calendarTimeTicks([monthly[0],monthly[3]],4),monthly,'month '+year);
  const annual=[0,1,2,3].map(d=>civil(year+d,1));
  assert.deepEqual(calendarTimeTicks([annual[0],annual[3]],4),annual,'year '+year);
 }
 assert.deepEqual(iso(calendarTimeTicks([civil(0,1),civil(0,4)],4)),['0000-01-01T00:00:00.000Z','0000-02-01T00:00:00.000Z','0000-03-01T00:00:00.000Z','0000-04-01T00:00:00.000Z']);
});

test('calendar ticks stay integral, ascending, finite and within count/domain across the Date range',()=>{
 function check(domain,count){
  const ticks=calendarTimeTicks(domain,count),scale=new TimeScale(domain,[500,0]);
  assert.ok(ticks.length>=2&&ticks.length<=count,JSON.stringify({domain,count,ticks}));
  for(let i=0;i<ticks.length;i++){
   const tick=ticks[i];
   assert.ok(Number.isSafeInteger(tick)&&tick>=domain[0]&&tick<=domain[1]);
   assert.ok(i===0||tick>ticks[i-1]);
   assert.ok(Number.isFinite(scale.map(tick)));
   assert.ok(Number.isFinite(new Date(tick).getTime()));
  }
 }
 for(const domain of [[-LIMIT,LIMIT],[-LIMIT,-LIMIT+1],[-LIMIT,-LIMIT+4*DAY],[LIMIT-1,LIMIT],[LIMIT-400*DAY,LIMIT],[-LIMIT,0],[0,LIMIT],[-1,1],[-1,0]]){
  for(const count of [2,3,5,20,1000])check(domain,count);
 }
 let state=0x138c1a8b;
 const rand=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32);
 for(let i=0;i<2500;i++){
  const a=Math.trunc((2*rand()-1)*LIMIT),b=Math.trunc((2*rand()-1)*LIMIT);
  if(a!==b)check([Math.min(a,b),Math.max(a,b)],2+Math.floor(rand()*80));
 }
 for(const domain of [[0,0],[2,1],[0,1.5],[0,LIMIT+1],[-LIMIT-1,0],[0,Infinity],[NaN,1]])assert.throws(()=>calendarTimeTicks(domain),RangeError);
 for(const count of [0,1,1001,NaN,Infinity,2.5,null,'3'])assert.throws(()=>calendarTimeTicks([0,1],count),{name:'RangeError',message:'Tick count must be an integer in [2,1000]'});
});

test('calendar time axes preserve viewport, geometry, formatting and logical axes',()=>{
 const jan=utc('2024-01-01'),apr=utc('2024-04-01'),full=[utc('2023-12-01'),utc('2024-05-01')];
 const series=[{id:'a',kind:'line',data:[{x:jan,y:1},{x:apr,y:3}]}];
 const spec={width:400,height:240,series,xAxis:{scale:'time',domain:full,viewport:[jan,apr],ticks:4,tickMode:'calendar'},
  yAxes:[{id:'alt',scale:'time',domain:[jan,apr],tickMode:'calendar',ticks:4,format:t=>new Date(t).toISOString().slice(0,10)}]};
 const scene=buildScene(spec),expected=[jan,utc('2024-02-01'),utc('2024-03-01'),apr];
 assert.deepEqual(scene.xTicks.map(t=>t.value),expected);
 assert.deepEqual(scene.xTicks.map(t=>t.label),iso(expected));
 assert.deepEqual(scene.valueAxes[1].ticks.map(t=>t.label),days(expected));
 assert.deepEqual(scene.navigation.x.fullDomain,full);assert.deepEqual(scene.xScale.domain,[jan,apr]);
 for(const tick of scene.xTicks)assert.equal(tick.position,scene.xScale.map(tick.value));
 const horizontal=buildScene({...spec,orientation:'horizontal'});
 assert.deepEqual(horizontal.yTicks.map(t=>t.value),expected);
 const even=buildScene({...spec,xAxis:{...spec.xAxis,tickMode:'even'},yAxes:[{...spec.yAxes[0],tickMode:'even'}]});
 assert.deepEqual(even.marks,scene.marks);assert.deepEqual(even.navigation,scene.navigation);
 // January 1 to April 1 in leap year 2024 is exactly 91 days.
 // Four equally spaced ticks divide that duration into three
 // intervals of 30 days and eight hours, not calendar months.
 assert.deepEqual(even.xTicks.map(t=>t.value),[jan,jan+30*DAY+8*3600000,jan+60*DAY+16*3600000,apr]);
 const defaultMode=buildScene({...spec,xAxis:{scale:'time',domain:full,viewport:[jan,apr],ticks:4}});
 assert.deepEqual(defaultMode.xTicks,even.xTicks);
});

test('calendar mode is time-only and invalid chart updates do not commit',()=>{
 const spec={width:400,height:240,series:[]};
 for(const xAxis of [{tickMode:'calendar'},{scale:'log',tickMode:'calendar'},{scale:'category',categories:['A'],tickMode:'calendar'},{scale:'time',tickMode:'nice'}]){
  assert.throws(()=>buildScene({...spec,xAxis}),TypeError);
 }
 let renders=0;
 const chart=createChartEngine(spec,{render(){renders++;},destroy(){}});
 const old=chart.getScene();assert.throws(()=>chart.update({...spec,yAxis:{tickMode:'calendar'}}),TypeError);
 assert.equal(renders,1);assert.deepEqual(chart.getScene().yTicks,old.yTicks);
 chart.update({...spec,yAxis:{scale:'time',tickMode:'calendar'}});assert.equal(renders,2);chart.destroy();
});

test('calendar month boundaries project independently on both logical axes through leap February',()=>{
 // The 91-day leap-year quarter occupies exactly 182 logical
 // pixels, so each UTC day occupies two pixels in either direction.
 const jan=1704067200000,feb=1706745600000,mar=1709251200000,apr=1711929600000;
 const values=[jan,feb,mar,apr],labels=['2024-01-01','2024-02-01','2024-03-01','2024-04-01'];
 const config={width:310,height:310,insets:{left:64,right:64,top:64,bottom:64},series:[],
  xAxis:{scale:'time',domain:[jan-DAY,apr+DAY],viewport:[jan,apr],ticks:4,tickMode:'calendar'},
  yAxis:{domain:[0,1]},
  yAxes:[{id:'clock',scale:'time',domain:[jan-DAY,apr+DAY],viewport:[jan,apr],ticks:4,tickMode:'calendar',format:t=>new Date(t).toISOString().slice(0,10)}]};
 for(const orientation of ['vertical','horizontal']){
  const scene=buildScene({...config,orientation}),horizontal=orientation==='horizontal';
  const xTicks=horizontal?scene.yTicks:scene.xTicks,clock=scene.valueAxes[1];
  assert.deepEqual(scene.plot,{x:64,y:64,width:182,height:182});
  assert.deepEqual(xTicks.map(t=>t.value),values);
  assert.deepEqual(xTicks.map(t=>t.label),labels.map(v=>v+'T00:00:00.000Z'));
  assert.deepEqual(clock.ticks.map(t=>[t.value,t.label]),values.map((v,i)=>[v,labels[i]]));
  const x=[64,126,184,246],y=horizontal?x:[246,184,126,64];
  for(let i=0;i<4;i++){
   assert.ok(Math.abs(xTicks[i].position-x[i])<1e-10);
   assert.ok(Math.abs(clock.ticks[i].position-y[i])<1e-10);
  }
  assert.deepEqual(scene.navigation.x,{kind:'time',fullDomain:[jan-DAY,apr+DAY],domain:[jan,apr],range:[64,246]});
  assert.deepEqual(scene.navigation.yAxes[1],{id:'clock',kind:'time',fullDomain:[jan-DAY,apr+DAY],domain:[jan,apr],range:horizontal?[64,246]:[246,64]});
  assert.equal(clock.position,horizontal?64:246);
 }
});

test('time scales validate the exact endpoints used for projection and calendar ticks',()=>{
 function changingDomain(){
  const reads=[0,0];
  const domain=[0,10];
  for(const i of [0,1])Object.defineProperty(domain,i,{get(){
   return 10*i+(++reads[i]===1?0:0.5);
  }});
  return {domain,reads};
 }
 const first=changingDomain();
 const scale=new TimeScale(first.domain,[100,0]);
 assert.deepEqual(scale.domain,[0,10]);
 assert.deepEqual([scale.map(0),scale.invert(0)],[100,10]);
 assert.deepEqual(first.reads,[1,1]);
 const second=changingDomain();
 assert.deepEqual(calendarTimeTicks(second.domain,3),[0,5,10]);
 assert.deepEqual(second.reads,[1,1]);
 assert.throws(()=>new TimeScale([0.5,10],[100,0]),RangeError);
});
