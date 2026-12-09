import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createChartEngine} from '../dist/index.js';
import {attachViewportNavigation} from '../dist/interaction.js';

// A synchronous event-target boundary, not a mock of the navigation logic.
// Real chart frames and the real controlled navigation callback are used.
class Target {
 listeners=new Map();
 addEventListener(type,listener,options){
  assert.ok(!this.listeners.has(type),'duplicate listener '+type);
  this.listeners.set(type,{listener,options});
 }
 removeEventListener(type,listener,options){
  const entry=this.listeners.get(type);
  assert.equal(listener,entry?.listener);assert.deepEqual(options,entry.options);
  this.listeners.delete(type);
 }
 wheel(fields={}){
  const event={clientX:200,clientY:120,deltaMode:0,deltaY:-64,cancelable:true,defaultPrevented:false,preventCalls:0,
   preventDefault(){this.preventCalls++;this.defaultPrevented=true;},...fields};
  this.listeners.get('wheel')?.listener(event);return event;
 }
}
const base={width:720,height:400,insets:{left:40,right:40,top:40,bottom:40},series:[],xAxis:{domain:[0,64],viewport:[16,48]}};
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<=1e-10,JSON.stringify({actual,expected}));
function fixture(orientation,onChange){
 let renders=0,updates=0;const spec={...base,orientation},target=new Target(),requests=[];
 const chart=createChartEngine(spec,{render(){renders++;},destroy(){}});
 chart.on('update',()=>updates++);
 const binding=attachViewportNavigation(chart,target,{pan:false,mapPointer:p=>p,wheelSensitivity:Math.LN2/64,onChange(request){requests.push(request);onChange?.(request);}});
 return {chart,target,binding,requests,counts:()=>[renders,updates],destroy(){binding.destroy();chart.destroy();}};
}
for(const orientation of ['vertical','horizontal'])test('wheel units, anchor and bounded exponent follow the same controlled contract ('+orientation+')',()=>{
 const f=fixture(orientation),{chart,target,requests}=f;
 try{
  const frame=chart.getFrame();
  // The chosen pointer is exactly one quarter of the logical X range:
  // [40,680] vertically, [40,360] horizontally. The data anchor is 24.
  const position=orientation==='vertical'?{clientX:200,clientY:200}:{clientX:360,clientY:120};
  assert.deepEqual(frame.navigation.x.range,orientation==='vertical'?[40,680]:[40,360]);
  assert.equal(target.listeners.get('wheel').options.passive,false);
  const proposals=[
   [0,-64,[20,36]], [1,-4,[20,36]], [2,-.16,[20,36]],
   [0,64,[0,64]], [1,4,[0,64]], [2,.16,[0,64]],
   // Saturate at exponent +/-4, even if converting a finite page delta
   // to pixels overflows. Width is deliberately different from height.
   [0,-Number.MAX_VALUE,[24-8/Math.exp(4),24+24/Math.exp(4)]],
   [2,-Number.MAX_VALUE,[24-8/Math.exp(4),24+24/Math.exp(4)]],
   [2,Number.MAX_VALUE,[0,64]]
  ];
  for(const [deltaMode,deltaY,expected] of proposals){
   const before=requests.length,event=target.wheel({...position,deltaMode,deltaY});
   assert.equal(event.defaultPrevented,true);assert.equal(event.preventCalls,1);
   assert.equal(requests.length,before+1);
   const request=requests.at(-1);
   assert.equal(request.frame,frame);assert.equal(request.reason,'wheel');
   assert.equal(request.zoom,undefined);assert.equal(request.pan,undefined);assert.equal(request.pinch,undefined);
   assert.ok(Object.isFrozen(request)&&Object.isFrozen(request.viewport));
   assert.equal(request.viewport.length,2);
   close(request.viewport[0],expected[0]);close(request.viewport[1],expected[1]);
   assert.equal(chart.getFrame(),frame);assert.deepEqual(f.counts(),[1,0]);
  }
  for(const fields of [{deltaY:0},{deltaY:NaN},{deltaY:Infinity},{defaultPrevented:true},{clientX:0},{clientY:0}]){
   const event=target.wheel({...position,...fields});assert.equal(event.preventCalls,0);
   assert.equal(requests.length,proposals.length);
  }
  // A noncancelable event can still request a controlled change.
  const event=target.wheel({...position,cancelable:false});assert.equal(event.preventCalls,0);
  assert.equal(requests.length,proposals.length+1);
  close(requests.at(-1).viewport[0],20);close(requests.at(-1).viewport[1],36);
  const stale=target.listeners.get('wheel').listener;
  f.binding.destroy();assert.equal(target.listeners.size,0);
  stale({clientX:200,clientY:120,deltaMode:0,deltaY:-64,cancelable:true,defaultPrevented:false,preventDefault(){assert.fail('stale callback canceled event');}});
  assert.equal(requests.length,proposals.length+1);assert.equal(chart.getFrame(),frame);
 }finally{f.destroy();}
});

test('throwing wheel consumer preserves controlled state, rejects nested input and recovers on the next gesture',()=>{
 const error=Error('consumer declined by throwing');let fail=true,f,nested=0;
 f=fixture('vertical',()=>{
  const event=f.target.wheel();assert.equal(event.preventCalls,0);nested++;
  if(fail)throw error;
 });
 try{
  const frame=f.chart.getFrame();
  assert.throws(()=>f.target.wheel(),e=>e===error);
  assert.equal(f.requests.length,1);assert.equal(nested,1);
  assert.equal(f.chart.getFrame(),frame);assert.deepEqual(f.counts(),[1,0]);
  fail=false;assert.equal(f.target.wheel().defaultPrevented,true);
  assert.equal(f.requests.length,2);assert.equal(nested,2);
  assert.deepEqual(f.requests[0].viewport,f.requests[1].viewport);
  assert.equal(f.chart.getFrame(),frame);assert.deepEqual(f.counts(),[1,0]);
  f.chart.destroy();assert.equal(f.target.listeners.size,0);
 }finally{f.destroy();}
});
