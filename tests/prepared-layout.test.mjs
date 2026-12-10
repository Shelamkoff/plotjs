import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,createRegistry,prepareViewportLayout,previewChartLayout,solveViewportZoom,buildScene} from '../dist/index.js';

const measure=label=>({width:Math.min(140,12+label.length*6),height:label.startsWith('long')?60:14});
const base={width:900,height:500,series:[],axisLabelLayout:{measure,autoInsets:true,autoAxisSpacing:true,avoidCornerCollisions:true},hitTesting:true};
const next=(spec,viewport)=>({...spec,xAxis:{...spec.xAxis,viewport}});
const candidate=(spec,viewport)=>previewChartLayout(next(spec,viewport));
test('prepared layout is equivalent to fresh previews across scale families, orientations and layout policies',()=>{
 const families=[
  [{domain:[0,100],ticks:7,tickMode:'nice'},[[0,100],[10,80],[21,22]]],
  [{scale:'log',domain:[1,10000],ticks:6},[[1,10000],[2,50],[100,1000]]],
  [{scale:'time',domain:[0,86400000*400],ticks:6,tickMode:'calendar'},[[0,86400000],[1000,90000],[0,86400000*365]]],
  [{scale:'category',categories:['Alpha','Beta','Gamma','Delta','Epsilon'],ticks:5},[[-.5,4.5],[.1,.2],[1,3]]]
 ];
 for(const [xAxis,windows] of families)for(const orientation of ['vertical','horizontal'])for(const axisLabelLayout of [undefined,{measure},{...base.axisLabelLayout}]){
  const spec={...base,xAxis,orientation,axisLabelLayout,yAxes:[{id:'alt',domain:[1,100],scale:'log',format:v=>'long '+v},{id:'time',domain:[0,1000],scale:'time',tickMode:'calendar'}]};
  const prepared=prepareViewportLayout(spec);assert.ok(Object.isFrozen(prepared));
  for(const window of windows){
   const result=prepared.preview(window);assert.deepEqual(result,candidate(spec,window));assert.ok(Object.isFrozen(result)&&Object.isFrozen(result.navigation)&&Object.isFrozen(result.plot));
  }
 }
});
test('prepared layout consumes row data, composition and value-axis format/measurement only during preparation',()=>{
 let reads=0,yFormats=0,yMetrics=0,xFormats=0,xMetrics=0;
 const row=(x,y)=>({get x(){reads++;return x;},get y(){reads++;return y;}});
 const spec={...base,barLayout:'stacked',
  xAxis:{domain:[0,10],ticks:5,format:v=>{xFormats++;return 'X'+v;}},
  yAxis:{ticks:5,format:v=>{yFormats++;return 'Y'+v;}},
  yAxes:[{id:'alt',ticks:5,format:v=>{yFormats++;return 'Yalt'+v;}}],
  axisLabelLayout:{...base.axisLabelLayout,measure(label){if(label.startsWith('Y'))yMetrics++;else xMetrics++;return measure(label);}},
  series:[{id:'a',kind:'bar',data:[row(0,2),row(10,4)]},{id:'b',kind:'bar',data:[row(0,3),row(10,5)]},{id:'c',kind:'line',yAxis:'alt',data:[row(0,2),row(10,8)]}]};
 const prepared=prepareViewportLayout(spec),initialReads=reads;
 assert.ok(initialReads>0);assert.equal(yFormats,10);assert.equal(yMetrics,10);
 for(const window of [[0,10],[1,8],[2,9],[3,4]])prepared.preview(window);
 assert.equal(reads,initialReads);assert.equal(yFormats,10);assert.equal(yMetrics,10);assert.equal(xFormats,25);assert.equal(xMetrics,25);
 assert.deepEqual(prepared.preview([2,8]),candidate(spec,[2,8]));
});
test('prepared layout snapshots input values, dimensions, categories and formatter references; recreate for updates',()=>{
 const row={x:0,y:2},category=['A','B','C'],xAxis={scale:'category',categories:category,ticks:3};
 const spec={...base,xAxis,series:[{id:'a',kind:'line',data:[row,{x:2,y:4}]}]};
 const prepared=prepareViewportLayout(spec),expected=prepared.preview([0,2]);
 category[0]='A long renamed category';row.y=200;spec.width=1200;
 assert.deepEqual(prepared.preview([0,2]),expected);
 assert.notDeepEqual(prepareViewportLayout(spec).preview([0,2]),expected);
 assert.throws(()=>prepared.preview([0,3]),RangeError);
 for(const invalid of [undefined,null,[],[1,2,3],{0:0,1:1}])assert.throws(()=>prepared.preview(invalid),TypeError);
 assert.deepEqual(prepared.preview([0,2]),expected);
});
test('prepared layout never calls a series builder, rejects recursive preview, and recovers after callback failure',()=>{
 let measurements=0,built=0,prepared,reenter=false,fail=false;
 const failure=Error('formatter failure');
 const registry=createRegistry().register('probe',{measure(){measurements++;return {xPadding:12,yPadding:8};},build(){built++;throw Error('geometry must not build');}});
 const spec={...base,series:[{id:'p',kind:'probe',data:[{x:0,y:0},{x:10,y:2}]}],xAxis:{domain:[0,10],format:v=>{
  if(reenter)prepared.preview([1,9]);if(fail)throw failure;return String(v);
 }}};
 prepared=prepareViewportLayout(spec,registry);
 assert.equal(measurements,1);assert.equal(built,0);
 const expected=prepared.preview([2,8]);
 assert.deepEqual(expected,candidateWithRegistry([2,8]));
 function candidateWithRegistry(viewport){return previewChartLayout(next(spec,viewport),registry);}
 reenter=true;assert.throws(()=>prepared.preview([2,8]),{name:'Error',message:'Prepared viewport layout is busy'});reenter=false;
 fail=true;assert.throws(()=>prepared.preview([2,8]),error=>error===failure);fail=false;
 assert.deepEqual(prepared.preview([2,8]),expected);assert.equal(measurements,2);assert.equal(built,0);
});
test('million-row stacked candidates reuse the validated preparation without source access',()=>{
 const n=1_000_000,x=Float64Array.from({length:n},(_,i)=>i),y=new Float64Array(n).fill(1);
 const a=new ColumnarData({x,y}),b=new ColumnarData({x,y});
 const spec={...base,barLayout:'stacked',series:[{id:'a',kind:'bar',data:a},{id:'b',kind:'bar',data:b}],xAxis:{ticks:5}};
 const original={};
 const prepared=prepareViewportLayout(spec);
 for(const key of ['at','xAt','yAt','sizeAt']){original[key]=ColumnarData.prototype[key];ColumnarData.prototype[key]=()=>{throw Error('unexpected source access');};}
 try{
  for(const window of [[0,n-1],[10,100],[10000,50000],[500000,600000]])assert.deepEqual(prepared.preview(window).navigation.x.fullDomain,[0,n-1]);
 }finally{for(const key of Object.keys(original))ColumnarData.prototype[key]=original[key];}
 assert.deepEqual(prepared.preview([500000,600000]),candidate(spec,[500000,600000]));
});
test('prepared candidate solver produces the same result and residual error as fresh layout preview',()=>{
 const spec={...base,width:600,height:400,xAxis:{domain:[0,10],ticks:5,format:v=>v>=9?'long wide value':'x'},
  series:[{id:'p',kind:'line',data:[{x:0,y:0},{x:10,y:10}]}]};
 const old=buildScene(spec),position=old.xScale.map(4),options={position,nextRange:old.navigation.x.range};
 const prepared=prepareViewportLayout(spec);
 const optimized=solveViewportZoom(old.navigation.x,2,{...options,previewRange:v=>prepared.preview(v).navigation.x.range});
 const fresh=solveViewportZoom(old.navigation.x,2,{...options,previewRange:v=>candidate(spec,v).navigation.x.range});
 assert.deepEqual(optimized,fresh);assert.equal(optimized.converged,true);
});

test('prepared layout recomputes only logical X reservation and keeps independent value-axis domains',()=>{
 // Explicit domains, no series and constant measured value labels.
 // X changes from 16x8 to 80x40 when any tick is >=64.
 // The axis gap is 4; the secondary axis offset is 16.
 const cases=[
  {orientation:'vertical',small:{x:28,y:16,width:432,height:224},wide:{x:40,y:16,width:420,height:196},
   smallX:[28,460],wideX:[40,460],smallY:[240,16],wideY:[212,16]},
  {orientation:'horizontal',small:{x:20,y:32,width:476,height:208},wide:{x:84,y:32,width:412,height:204},
   smallX:[32,240],wideX:[32,236],smallY:[20,496],wideY:[84,496]}
 ];
 for(const wanted of cases){
  let xFormats=0,yFormats=0;
  const config={width:512,height:256,orientation:wanted.orientation,series:[],insets:{left:16,right:16,top:16,bottom:16},theme:{tickGap:4},
   xAxis:{domain:[0,128],ticks:3,format:v=>{xFormats++;return v>=64?'wide':'small';}},
   yAxis:{domain:[0,16],ticks:3,format:v=>{yFormats++;return 'primary';}},
   yAxes:[{id:'alt',domain:[-8,8],offset:16,ticks:3,format:v=>{yFormats++;return 'alt';}}],
   axisLabelLayout:{autoInsets:true,measure:label=>({small:{width:16,height:8},wide:{width:80,height:40},primary:{width:24,height:8},alt:{width:32,height:12}}[label])}};
  const prepared=prepareViewportLayout(config);
  assert.equal(xFormats,3);assert.equal(yFormats,6);
  for(const [domain,wide] of [[[0,32],false],[[64,96],true],[[0,32],false]]){
   const result=prepared.preview(domain),rangeX=wide?wanted.wideX:wanted.smallX,rangeY=wide?wanted.wideY:wanted.smallY;
   assert.deepEqual(result,{
    plot:wide?wanted.wide:wanted.small,
    navigation:{orientation:wanted.orientation,
     x:{kind:'linear',fullDomain:[0,128],domain,range:rangeX},
     yAxes:[{id:'primary',kind:'linear',fullDomain:[0,16],domain:[0,16],range:rangeY},
      {id:'alt',kind:'linear',fullDomain:[-8,8],domain:[-8,8],range:rangeY}]}
   });
   assert.ok(Object.isFrozen(result)&&Object.isFrozen(result.navigation)&&Object.isFrozen(result.plot));
   assert.equal(yFormats,6);
  }
  assert.equal(xFormats,12);
 }
});
