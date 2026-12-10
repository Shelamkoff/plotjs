import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,createSourceData,sourceCsv} from '../dist/index.js';

test('full source retains hidden items, nulls, sizes, signed zero, order and empty-series offsets',()=>{
 const rows=[{x:-0,y:null},{x:2,y:0,size:0},{x:3,y:-5,size:9}];
 const cfg={series:[{id:'empty',kind:'line',data:[]},{id:'a',label:'A',kind:'line',data:rows,sampling:{algorithm:'lttb',maxPointsPerSegment:2}},{id:'gap',kind:'line',data:[]},{id:'b',kind:'bubble',data:new ColumnarData({x:Float64Array.of(1,2),y:Float64Array.of(3,NaN),size:Float64Array.of(0,7)})}],hiddenIds:['b']};
 const data=createSourceData(cfg);
 assert.equal(data.coordinateSystem,'cartesian');assert.equal(data.length,5);assert.ok(Object.isFrozen(data));
 assert.deepEqual(Array.from({length:5},(_,i)=>data.at(i)),[
  ...rows.map((point,index)=>({kind:'cartesian',id:'a',label:'A',visible:true,index,point})),
  {kind:'cartesian',id:'b',label:'b',visible:false,index:0,point:{x:1,y:3,size:0}},
  {kind:'cartesian',id:'b',label:'b',visible:false,index:1,point:{x:2,y:null,size:7}}
 ]);
 assert.ok(Object.isFrozen(data.at(0))&&Object.isFrozen(data.at(0).point));
 rows[0].x=100;rows.push({x:4,y:4});cfg.series[1].label='changed';cfg.hiddenIds.length=0;
 assert.equal(data.length,5);assert.ok(Object.is(data.at(0).point.x,-0));assert.equal(data.at(0).label,'A');assert.equal(data.at(4).visible,false);
 for(const i of [-1,.5,NaN,Infinity,5,Number.MAX_SAFE_INTEGER+1,'0'])assert.equal(data.at(i),undefined);
});
test('immutable source publication performs no row reads or coordinate allocation',()=>{
 const n=1000000,columns=new ColumnarData({x:Float64Array.from({length:n},(_,i)=>i),y:new Float64Array(n).fill(1)});
 const at=ColumnarData.prototype.at,original=globalThis.Float64Array;let reads=0;
 ColumnarData.prototype.at=function(i){reads++;return at.call(this,i);};
 globalThis.Float64Array=new Proxy(original,{construct(){throw Error('Unexpected column allocation');}});
 try{
  const data=createSourceData({series:[{id:'a',kind:'line',data:columns}]});
  assert.equal(reads,0);assert.equal(data.length,n);assert.equal(data.at(n-1).point.x,n-1);assert.equal(reads,1);
  const chunks=sourceCsv(data,{rowsPerChunk:2});assert.equal(reads,1);chunks.next();assert.equal(reads,1);
  assert.match(chunks.next().value,/"a","a",true,1,1,1,/);assert.equal(reads,3);chunks.return();
 }finally{ColumnarData.prototype.at=at;globalThis.Float64Array=original;}
});
test('source snapshot of mutable getters observes each scalar once and retains no caller records',()=>{
 let x=0,y=0,size=0;const row={get x(){return ++x;},get y(){y++;return null;},get size(){return ++size;}};
 const data=createSourceData({series:[{id:'a',kind:'custom',data:[row]}]});
 assert.deepEqual(data.at(0).point,{x:1,y:null,size:1});
 assert.deepEqual(data.at(0).point,{x:1,y:null,size:1});assert.deepEqual([x,y,size],[1,1,1]);
});
test('radial source includes hidden and zero values without normalizing original negative zero',()=>{
 const config={data:[{id:'a',value:0},{id:'b',label:'B',value:2},{id:'c',value:-0}],hiddenIds:['b']};
 const data=createSourceData(config);
 assert.equal(data.coordinateSystem,'radial');assert.equal(data.length,3);
 assert.deepEqual(data.at(1),{kind:'radial',id:'b',label:'B',value:2,visible:false,index:1});
 assert.ok(Object.is(data.at(2).value,-0));
 config.data[1].value=5;assert.equal(data.at(1).value,2);
});
test('source snapshots reject invalid values even in hidden rows; ring snapshots preserve published FIFO history',()=>{
 const invalidValue={name:'RangeError',message:'Invalid source point'},invalidRow={name:'TypeError',message:'Expected source point record'};
 for(const [data,error] of [[[{x:NaN,y:1}],invalidValue],[[{x:1,y:undefined}],invalidValue],
  [[{x:1,y:1,size:Infinity}],invalidValue],[[null],invalidRow],[new Array(1),invalidRow]]){
  assert.throws(()=>createSourceData({series:[{id:'a',kind:'line',data}],hiddenIds:['a']}),error);
 }
 const ring=new RingBuffer(2);ring.appendMany([{x:0,y:1},{x:1,y:2}]);
 const make=()=>createSourceData({series:[{id:'a',kind:'line',data:ring.snapshot()}]});
 const old=make();ring.append({x:2,y:3});const next=make();
 assert.equal(old.at(0).point.x,0);assert.equal(next.at(0).point.x,1);
 assert.throws(()=>createSourceData({data:[{id:'a',value:-1}]}),{name:'RangeError',message:'Invalid radial source value'});
 assert.throws(()=>createSourceData({data:[{id:'a',value:1},{id:'a',value:2}]}),/Duplicate/);
 assert.throws(()=>createSourceData({series:[],hiddenIds:['missing']}),/Unknown/);
 assert.throws(()=>createSourceData({series:[{id:'a',kind:'line',data:[]}],hiddenIds:['a','a']}),/Duplicate/);
});
test('CSV preserves numeric data and escapes delimiters, newlines and formulas, with explicit raw opt-out',()=>{
 const data=createSourceData({series:[{id:' =SUM(1,2)',label:'quote"\r\nline',kind:'line',data:[{x:-0,y:null},{x:1,y:-2,size:0}]}]});
 const header='series_id,series_label,visible,source_index,x,y,size\r\n';
 assert.deepEqual([...sourceCsv(data,{rowsPerChunk:1})],[header,'"\' =SUM(1,2)","quote""\r\nline",true,0,-0,,\r\n','"\' =SUM(1,2)","quote""\r\nline",true,1,1,-2,0\r\n']);
 assert.ok([...sourceCsv(data,{formulaProtection:false})][1].startsWith('" =SUM(1,2)"'));
 for(const label of ['=1+1','+1','-1','@A1','\ttext','\ntext',' ＝1','\u0000@A1','＠A1']){
  const d=createSourceData({data:[{id:'r',label,value:1}]});
  assert.ok([...sourceCsv(d)][1].startsWith('"r","\''),label);
 }
 assert.deepEqual([...sourceCsv(createSourceData({data:[]}))],['datum_id,datum_label,visible,source_index,value\r\n']);
 for(const v of [0,4097,1.5,NaN,Infinity,null])assert.throws(()=>sourceCsv(data,{rowsPerChunk:v}),/chunk row count/);
 assert.throws(()=>sourceCsv(data,{formulaProtection:null}),/formula protection/);
});

test('CSV rejects malformed structural row metadata and nonnumeric formula-like values',()=>{
 const good={kind:'cartesian',id:'a',label:'A',visible:true,index:0,point:{x:1,y:2}};
 for(const row of [{...good,index:'=1+1'},{...good,visible:'true,=1'},{...good,point:{x:'=1',y:2}},{...good,point:{x:1,y:Infinity}},{...good,label:4}]){
  const data={coordinateSystem:'cartesian',length:1,at(){return row;}};
  const chunks=sourceCsv(data);chunks.next();assert.throws(()=>chunks.next(),/Invalid source|nonempty/);
 }
});

test('structural row discriminant is captured once before reading matching scalar fields',()=>{
 let kinds=0;
 const row={get kind(){return ++kinds===1?'cartesian':'radial';},id:'a',label:'A',visible:true,index:0,point:{x:1,y:2},value:99};
 const data={coordinateSystem:'cartesian',length:1,at(){return row;}};
 assert.deepEqual([...sourceCsv(data)],['series_id,series_label,visible,source_index,x,y,size\r\n','"a","A",true,0,1,2,\r\n']);
 assert.equal(kinds,1);
});

test('CSV captures structural source metadata and method once at iterator creation',()=>{
 const reads={kind:0,length:0,method:0,rows:0};
 const data={
  get coordinateSystem(){assert.equal(++reads.kind,1);return 'cartesian';},
  get length(){assert.equal(++reads.length,1);return 2;},
  get at(){
   assert.equal(++reads.method,1);
   return function(i){assert.equal(this,data);reads.rows++;return {kind:'cartesian',id:'a',label:'A',visible:true,index:i,point:{x:i,y:null}};};
  }
 };
 const csv=sourceCsv(data,{rowsPerChunk:1});
 assert.deepEqual(reads,{kind:1,length:1,method:1,rows:0});
 assert.deepEqual([...csv],['series_id,series_label,visible,source_index,x,y,size\r\n','"a","A",true,0,0,,\r\n','"a","A",true,1,1,,\r\n']);
 assert.deepEqual(reads,{kind:1,length:1,method:1,rows:2});
});
test('CSV rejects malformed source metadata before emitting any header',()=>{
 for(const data of [null,undefined,{coordinateSystem:'unknown',length:0,at(){}},{coordinateSystem:'radial',length:0,at:null}]){
  assert.throws(()=>sourceCsv(data),TypeError);
 }
 for(const length of [-1,.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1,'0']){
  assert.throws(()=>sourceCsv({coordinateSystem:'radial',length,at(){}}),RangeError);
 }
});

test('complete source publication retains literal records across empty-series boundaries and FIFO clear',()=>{
 for(const snapshotStorage of ['contiguous','segmented']){
  const ring=new RingBuffer(3,{snapshotStorage});
  ring.appendMany([{x:99,y:99},{x:4,y:5,size:2},{x:8,y:null,size:-1},{x:12,y:-0,size:0}]);
  const rows=[{x:-0,y:null},{x:2,y:-0,size:0}];
  const columns=new ColumnarData({x:Float64Array.of(16),y:Float64Array.of(7)});
  const empty=id=>({id,kind:'line',data:[]});
  const a={id:'a',label:'A',kind:'line',data:rows},b={id:'b',label:'B',kind:'line',data:ring.snapshot()},
   c={id:'c',kind:'line',data:columns};
  const spec={series:[empty('start'),a,empty('gap1'),empty('gap2'),b,empty('gap3'),c,empty('end')],hiddenIds:['b','gap2']};
  const published=createSourceData(spec);
  // Literal values are not aliases of the supplied mutable rows.
  const expected=[
   {kind:'cartesian',id:'a',label:'A',visible:true,index:0,point:{x:-0,y:null}},
   {kind:'cartesian',id:'a',label:'A',visible:true,index:1,point:{x:2,y:-0,size:0}},
   {kind:'cartesian',id:'b',label:'B',visible:false,index:0,point:{x:4,y:5,size:2}},
   {kind:'cartesian',id:'b',label:'B',visible:false,index:1,point:{x:8,y:null,size:-1}},
   {kind:'cartesian',id:'b',label:'B',visible:false,index:2,point:{x:12,y:-0,size:0}},
   {kind:'cartesian',id:'c',label:'c',visible:true,index:0,point:{x:16,y:7}}
  ];
  const header='series_id,series_label,visible,source_index,x,y,size\r\n';
  const csv=[
   '"a","A",true,0,-0,,\r\n','"a","A",true,1,2,-0,0\r\n',
   '"b","B",false,0,4,5,2\r\n','"b","B",false,1,8,,-1\r\n',
   '"b","B",false,2,12,-0,0\r\n','"c","c",true,0,16,7,\r\n'
  ];
  function verify(){
   assert.equal(published.length,6);assert.ok(Object.isFrozen(published));
   // Nonmonotone repeated access crosses every populated boundary.
   for(const i of [5,2,0,4,1,3,2,5,-0]){
    const record=published.at(i);
    // An ordinal is a numerical position: -0 and +0 address the
    // same record. Its sign is not a source-data value contract.
    // Keep strict equality for every actual source numeric field.
    assert.ok(record.index===expected[i].index);
    const {index:actualIndex,...actual}=record;
    const {index:expectedIndex,...wanted}=expected[i];
    assert.deepEqual(actual,wanted);
    assert.ok(Object.isFrozen(record)&&Object.isFrozen(record.point));
   }
   for(const i of [-1,6,7,0.5,NaN,Infinity,-Infinity,'1',null])assert.equal(published.at(i),undefined);
   for(const chunk of [1,2,3,4,4096]){
    const wanted=[header];
    for(let i=0;i<csv.length;i+=chunk)wanted.push(csv.slice(i,i+chunk).join(''));
    assert.deepEqual([...sourceCsv(published,{rowsPerChunk:chunk})],wanted);
   }
  }
  verify();
  const iterator=sourceCsv(published,{rowsPerChunk:3});assert.deepEqual(iterator.next(),{value:header,done:false});
  // Mutate every application-owned layer and publish a new source.
  rows[0].x=100;rows[1].size=9;rows.reverse();rows.push({x:20,y:6});
  a.label='new A';b.label='new B';ring.clear();ring.append({x:30,y:8});b.data=ring.snapshot();
  spec.series=[c,b,a];spec.hiddenIds=['a'];
  const current=createSourceData(spec);
  assert.deepEqual(Array.from({length:current.length},(_,i)=>current.at(i)),[
   {kind:'cartesian',id:'c',label:'c',visible:true,index:0,point:{x:16,y:7}},
   {kind:'cartesian',id:'b',label:'new B',visible:true,index:0,point:{x:30,y:8}},
   {kind:'cartesian',id:'a',label:'new A',visible:false,index:0,point:{x:2,y:-0,size:9}},
   {kind:'cartesian',id:'a',label:'new A',visible:false,index:1,point:{x:100,y:null}},
   {kind:'cartesian',id:'a',label:'new A',visible:false,index:2,point:{x:20,y:6}}
  ]);
  assert.equal(current.length,5);assert.equal(current.at(5),undefined);
  assert.deepEqual([...iterator],[csv.slice(0,3).join(''),csv.slice(3).join('')]);
  verify();
 }
});

test('source uniqueness and hidden-item validation apply even to zero-length series',()=>{
 const empty=id=>({id,kind:'line',data:[]});
 const populated={id:'a',kind:'line',data:[{x:1,y:null}]};
 for(const series of [[populated,empty('a')],[empty('a'),empty('a')],[empty('a'),populated]]){
  assert.throws(()=>createSourceData({series}),{name:'TypeError',message:'Duplicate series ID: a'});
 }
 assert.throws(()=>createSourceData({series:[empty('a')],hiddenIds:['a','a']}),{name:'TypeError',message:'Duplicate hidden item: a'});
 assert.throws(()=>createSourceData({series:[empty('a')],hiddenIds:['b']}),{name:'RangeError',message:'Unknown hidden item: b'});
 const data=createSourceData({series:[empty('a'),empty('b')],hiddenIds:['a','b']});
 assert.equal(data.length,0);assert.equal(data.at(0),undefined);
 assert.deepEqual([...sourceCsv(data)],['series_id,series_label,visible,source_index,x,y,size\r\n']);
});
