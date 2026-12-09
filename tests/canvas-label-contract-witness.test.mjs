import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildScene} from '../dist/index.js';
import {createCanvasTextMeasurer,createChart,renderCanvas} from '../dist/canvas.js';

const identity=[1,0,0,1,0,0],ratio=1.25;
const defaults=()=>({font:'10px sans-serif',textAlign:'start',textBaseline:'alphabetic',
 fillStyle:'#000000',strokeStyle:'#000000',lineWidth:1,globalAlpha:1,globalCompositeOperation:'source-over',
 lineCap:'butt',lineJoin:'miter',dash:[],matrix:identity.slice(),clipped:false});
// Model the Canvas host's state stack and affine composition, rather
// than treating every save/restore/translate as an inert spy call.
function host(){
 let state=defaults(),stack=[],path=[],failure,metrics,reads=0;
 const text=[],clips=[],draws=[];
 const snapshot=()=>structuredClone(state);
 function fault(stage){
  if(failure?.stage===stage&&stack.length===2){const error=failure.error;failure=undefined;throw error;}
 }
 const methods={
  save(){stack.push(snapshot());},
  restore(){assert.ok(stack.length,'restore without a saved state');state=stack.pop();},
  reset(){state=defaults();stack=[];path=[];},
  setTransform(...args){state.matrix=args.slice();},
  translate(x,y){const [a,b,c,d,e,f]=state.matrix;state.matrix=[a,b,c,d,e+a*x+c*y,f+b*x+d*y];fault('translate');},
  rotate(r){
   const [a,b,c,d,e,f]=state.matrix,cos=Math.cos(r),sin=Math.sin(r);
   state.matrix=[a*cos+c*sin,b*cos+d*sin,c*cos-a*sin,d*cos-b*sin,e,f];fault('rotate');
  },
  setLineDash(dash){state.dash=dash.slice();},
  beginPath(){path=[];},moveTo(x,y){path.push(['M',x,y]);},lineTo(x,y){path.push(['L',x,y]);},
  rect(...args){path.push(['rect',...args]);},
  stroke(){draws.push({kind:'stroke',path:structuredClone(path),state:snapshot()});},
  fillRect(...args){draws.push({kind:'fillRect',args,state:snapshot()});},
  clip(){clips.push({path:structuredClone(path),state:snapshot()});state.clipped=true;},
  fillText(label,x,y){text.push({label,x,y,state:snapshot()});fault('fillText');},
  measureText(label){reads++;return metrics(label,snapshot());}
 };
 const ctx=new Proxy(methods,{
  get(target,key){if(key in target)return target[key];assert.ok(key in state,'unexpected Canvas property '+String(key));return state[key];},
  set(target,key,value){
   assert.ok(key in state,'unexpected Canvas assignment '+String(key));
   // Native Canvas silently ignores unsupported font assignments.
   if(key==='font'&&value==='invalid font')return true;
   state[key]=value;fault(key);return true;
  }
 });
 const canvas={width:960,height:640,getContext(type){assert.equal(type,'2d');return ctx;}};
 return {ctx,canvas,text,clips,draws,snapshot,depth:()=>stack.length,path:()=>structuredClone(path),
  readCount:()=>reads,setMetrics(fn){metrics=fn;},fail(stage,error){failure={stage,error};},
  clearRecords(){text.length=clips.length=draws.length=0;}};
}

test('Canvas text measurement snapshots conservative ink and advance metrics and restores the complete caller state',()=>{
 const h=host(),{ctx,canvas}=h;
 ctx.font='18px serif';ctx.textAlign='right';ctx.textBaseline='bottom';ctx.fillStyle='#135790';
 ctx.globalAlpha=.4;ctx.setLineDash([2,5]);ctx.setTransform(2,0,0,3,7,9);ctx.rect(2,3,4,5);ctx.clip();
 const original=h.snapshot(),originalPath=h.path(),dimensions=[canvas.width,canvas.height];
 const measure=createCanvasTextMeasurer(ctx);
 const base={width:30,actualBoundingBoxLeft:-20,actualBoundingBoxRight:11,actualBoundingBoxAscent:-7,actualBoundingBoxDescent:5};
 const cases=[
  [base,{width:40,height:14}],
  [{...base,width:60},{width:60,height:14}],
  [{...base,actualBoundingBoxRight:24,fontBoundingBoxAscent:-12,fontBoundingBoxDescent:8},{width:48,height:24}],
  [{...base,fontBoundingBoxAscent:NaN,fontBoundingBoxDescent:Infinity},{width:40,height:14}],
  [{width:0,actualBoundingBoxLeft:0,actualBoundingBoxRight:0,actualBoundingBoxAscent:0,actualBoundingBoxDescent:0},{width:0,height:0}]
 ];
 const verify=()=>{
  assert.deepEqual(h.snapshot(),original);assert.equal(h.depth(),0);assert.deepEqual(h.path(),originalPath);
  assert.deepEqual([canvas.width,canvas.height],dimensions);assert.equal(h.text.length,0);assert.equal(h.draws.length,0);
 };
 for(const [metric,expected] of cases)for(const font of ['10px sans-serif','20px serif','16px monospace']){
  const reads=h.readCount(),label='e\u0301 🇸🇪';
  h.setMetrics((actual,state)=>{
   assert.equal(actual,label);assert.equal(state.font,font);assert.equal(state.textAlign,'center');assert.equal(state.textBaseline,'middle');
   assert.deepEqual(state.matrix,original.matrix);assert.equal(state.clipped,true);return metric;
  });
  assert.deepEqual(measure(label,font),expected);assert.equal(h.readCount(),reads+1);verify();
 }
 const invalidReads=h.readCount();
 assert.throws(()=>measure('x','invalid font'),{name:'TypeError',message:'Invalid Canvas font: invalid font'});
 assert.equal(h.readCount(),invalidReads);verify();
 const exactFailure=new Error('metric getter failed');
 h.setMetrics(()=>({...base,get actualBoundingBoxLeft(){throw exactFailure;}}));
 assert.throws(()=>measure('x','16px monospace'),error=>error===exactFailure);verify();
 h.setMetrics(()=>{throw exactFailure;});assert.throws(()=>measure('x','16px monospace'),error=>error===exactFailure);verify();
 for(const metric of [{...base,width:-1},{...base,actualBoundingBoxRight:NaN},{...base,actualBoundingBoxAscent:undefined},
  {...base,actualBoundingBoxLeft:Number.MAX_VALUE},{...base,fontBoundingBoxDescent:Number.MAX_VALUE}]){
  h.setMetrics(()=>metric);assert.throws(()=>measure('x','16px monospace'),RangeError);verify();
 }
 h.setMetrics(()=>base);assert.deepEqual(measure('x','16px monospace'),{width:40,height:14});verify();
});

const axis=prefix=>({domain:[0,4],ticks:3,format:v=>prefix+v});
function spec(orientation){
 return {width:768,height:512,orientation,series:[],insets:{left:128,right:128,top:128,bottom:128},
  theme:{font:'16px monospace',tickGap:6},
  xAxis:{...axis('X'),format:v=>'X'+v+' tail',labelMaxWidth:24,labelRotation:-90},yAxis:axis('P'),
  yAxes:[{id:'alt',offset:0,...axis('A'),format:v=>'A'+v+' tail',labelMaxWidth:24,labelRotation:90},{id:'other',offset:48,...axis('B')}],
  axisLabelLayout:{measure:label=>({width:8*label.length,height:10}),minGap:4}};
}
function expectedText(orientation){
 const x=[128,384,640],ascending=[128,256,384],descending=[384,256,128],values=[0,2,4];
 const records=(prefix,positions,place,align,baseline,rotation=0)=>values.map((v,i)=>{
  const [x,y]=place(positions[i]),label=prefix+v+(rotation?'…':'');
  if(!rotation)return {label,x,y,align,baseline,matrix:[ratio,0,0,ratio,0,0]};
  const a=rotation*Math.PI/180;
  return {label,x:0,y:0,align:'center',baseline:'middle',
   matrix:[ratio*Math.cos(a),ratio*Math.sin(a),-ratio*Math.sin(a),ratio*Math.cos(a),ratio*x,ratio*y]};
 });
 if(orientation==='vertical')return [
  ...records('X',x,p=>[p,402],null,null,-90),
  ...records('P',descending,p=>[122,p],'right','middle'),
  ...records('A',descending,p=>[651,p],null,null,90),
  ...records('B',descending,p=>[694,p],'left','middle')
 ];
 return [
  ...records('P',x,p=>[p,390],'center','top'),
  ...records('X',ascending,p=>[117,p],null,null,-90),
  ...records('A',x,p=>[p,110],null,null,90),
  ...records('B',x,p=>[p,74],'center','bottom')
 ];
}
function verifyDraw(h,orientation,font='16px monospace'){
 const expected=expectedText(orientation);
 assert.deepEqual(h.text.map(({label,x,y,state})=>({label,x,y,align:state.textAlign,baseline:state.textBaseline,matrix:state.matrix})),expected);
 assert.ok(h.text.every(t=>t.state.font===font&&!t.state.clipped));
 assert.equal(h.clips.length,1);assert.deepEqual(h.clips[0].path,[['rect',128,128,512,256]]);
 assert.deepEqual(h.clips[0].state.matrix,[ratio,0,0,ratio,0,0]);
 assert.equal(h.clips[0].state.clipped,false);
 assert.equal(h.depth(),0);assert.deepEqual(h.snapshot(),defaults());assert.deepEqual(h.path(),[]);
}
for(const orientation of ['vertical','horizontal']){
 test('Canvas mixed rotated and unrotated text preserves exact host state at each draw ('+orientation+')',()=>{
  const h=host(),scene=buildScene(spec(orientation));
  assert.deepEqual(scene.plot,{x:128,y:128,width:512,height:256});
  renderCanvas(h.canvas,scene,ratio);verifyDraw(h,orientation);
 });
 test('Canvas rotated text failure restores transform and alignment and permits chart retry ('+orientation+')',()=>{
  const h=host(),config=spec(orientation),chart=createChart(h.canvas,config,{pixelRatio:ratio});
  let updates=0;chart.on('update',()=>updates++);
  try{
   verifyDraw(h,orientation);
   for(const stage of ['translate','rotate','textAlign','textBaseline','fillText']){
    const old=chart.getFrame(),error=new Error(stage+' failed'),next={...config,theme:{...config.theme,font:'17px monospace'}};
    h.clearRecords();h.fail(stage,error);
    assert.throws(()=>chart.update(next),actual=>actual===error);
    assert.equal(chart.getFrame(),old);assert.equal(h.depth(),0);
    assert.deepEqual(h.snapshot(),defaults());assert.deepEqual(h.path(),[]);
    assert.equal(h.clips.length,0);
    const before=updates;h.clearRecords();chart.update(next);
    assert.notEqual(chart.getFrame(),old);assert.equal(updates,before+1);
    verifyDraw(h,orientation,'17px monospace');
   }
   assert.equal(updates,5);
  }finally{chart.destroy();}
 });
}
