import assert from 'node:assert/strict';
import {ColumnarData,createRegistry,createChartEngine,prepareViewportLayout,previewChartLayout} from '../dist/index.js';
import {attachViewportNavigation} from '../dist/interaction.js';
if(typeof globalThis.gc!=='function')throw Error('Run with --expose-gc');
const handles=[],references=[];
const track=(name,object)=>{references.push({name,ref:new WeakRef(object)});return object;};
const measure=label=>({width:label.length*8,height:16});
const labels=Object.freeze({measure,autoInsets:true,autoAxisSpacing:true,avoidCornerCollisions:true});
const format=v=>String(v);

function snapshotScenario(mode){
 const prefix=mode+' snapshot';
 const categories=track(prefix+' categories',['A','B','C','D']);
 const row=track(prefix+' first row',{x:0,y:1});
 const rows=track(prefix+' rows',[row,{x:3,y:2}]);
 const x=track(prefix+' input X',Float64Array.of(0,3)),y=track(prefix+' input Y',Float64Array.of(2,3));
 const columns=track(prefix+' columns',new ColumnarData({x,y}));
 const series=track(prefix+' series array',mode==='stacked'?
  [track(prefix+' first series',{id:'a',kind:'bar',data:columns}),track(prefix+' second series',{id:'b',kind:'bar',data:rows})]:
  [track(prefix+' first series',{id:'a',kind:'line',data:rows}),track(prefix+' second series',{id:'b',kind:'line',data:columns})]);
 const xAxis=track(prefix+' X axis',{scale:'category',categories,format});
 const yAxes=track(prefix+' Y axes',[track(prefix+' named axis',{id:'extra',domain:[0,100],format})]);
 const spec=track(prefix+' spec',{width:640,height:360,series,xAxis,yAxes,axisLabelLayout:labels,barLayout:mode==='stacked'?'stacked':'overlay'});
 const registry=track(prefix+' registry',createRegistry());
 const prepared=prepareViewportLayout(spec,registry);
 const window=[.5,2.5];
 const expected=previewChartLayout({...spec,xAxis:{...xAxis,viewport:window}},registry);
 assert.deepEqual(prepared.preview(window),expected);
 handles.push({prepared,window,expected});
}
snapshotScenario('line');
snapshotScenario('stacked');

// A live navigation binding owns its chart and factory, but must not retain
// the temporary prepared predictor after an individual synchronous wheel.
const wheelSpec={width:640,height:360,series:[],xAxis:{domain:[0,100]},axisLabelLayout:labels};
class Target{
 listeners=new Map();
 addEventListener(type,fn){this.listeners.set(type,fn);}
 removeEventListener(type,fn){if(this.listeners.get(type)===fn)this.listeners.delete(type);}
}
let changes=0,preparations=0,predictions=0;
function prepare(){
 const session=track('wheel session '+(++preparations),prepareViewportLayout(wheelSpec));
 return track('wheel predictor '+preparations,viewport=>{predictions++;return session.preview(viewport).navigation.x.range;});
}
function wheelScenario(){
 const chart=createChartEngine(wheelSpec,{render(){},destroy(){}}),target=new Target();
 const binding=attachViewportNavigation(chart,target,{mapPointer:p=>p,wheelSensitivity:Math.log(2)/100,prepareZoomRange:prepare,onChange(){changes++;}});
 for(let i=0;i<3;i++){
  const event={clientX:240,clientY:120,deltaY:-100,deltaMode:0,cancelable:true,defaultPrevented:false,preventDefault(){this.defaultPrevented=true;}};
  target.listeners.get('wheel')(event);assert.equal(event.defaultPrevented,true);
 }
 assert.equal(changes,3);assert.equal(preparations,3);assert.ok(predictions>=3);
 return {chart,binding,target};
}
const live=wheelScenario();
for(let i=0;i<16;i++){await new Promise(resolve=>setImmediate(resolve));globalThis.gc();}
await new Promise(resolve=>setImmediate(resolve));
const retained=references.filter(({ref})=>ref.deref()!==undefined).map(({name})=>name);
for(const {prepared,window,expected} of handles)assert.deepEqual(prepared.preview(window),expected);
assert.equal(live.chart.getFrame().width,wheelSpec.width);assert.ok(live.target.listeners.has('wheel'));
live.binding.destroy();live.chart.destroy();
console.log('PLOTJS_LAYOUT_RELEASE '+JSON.stringify({node:process.version,retainedPreparedHandles:handles.length,liveBindingDuringCollection:true,gestures:changes,preparations,predictions,tracked:references.length,retained,allCollected:retained.length===0}));
assert.deepEqual(retained,[]);
