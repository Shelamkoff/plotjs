import {createSourceData,sourceCsv,ColumnarData} from '../dist/index.js';
import {writeFileSync,createWriteStream} from 'node:fs';
import {once} from 'node:events';
import {join} from 'node:path';
const root=process.argv[2];if(!root)throw Error('Missing output directory');
const n=1000000,values=[-0,Number.MIN_VALUE,-Number.MIN_VALUE,Number.MAX_VALUE,-Number.MAX_VALUE,1e-250,-1e-200,1/3,0,1.25,2**53-1];
const x=Float64Array.from({length:n},(_,i)=>values[i%values.length]);
const y=Float64Array.from({length:n},(_,i)=>i%17===0?NaN:values[(i*3+1)%values.length]);
const size=Float64Array.from({length:n},(_,i)=>i%11===0?NaN:i%37);
const columns=new ColumnarData({x,y,size});
const cfg={series:[{id:' =SUM(1,2)',label:'quote"\r\nα',kind:'scatter',data:columns},{id:'empty',kind:'line',data:[]},{id:'@tail',kind:'line',data:[{x:42,y:null}]}],hiddenIds:['@tail']};
const source=createSourceData(cfg);
async function write(name,data,options){
 const sink=createWriteStream(join(root,name),{encoding:'utf8'});let chunks=0,bytes=0;
 for(const chunk of sourceCsv(data,options)){
  chunks++;bytes+=Buffer.byteLength(chunk);
  if(!sink.write(chunk))await once(sink,'drain');
 }
 sink.end();await once(sink,'finish');return {chunks,bytes};
}
const large=await write('large.csv',source,{rowsPerChunk:256});
const radial=createSourceData({data:[{id:'=1',label:'\ttext',value:-0},{id:'b',label:'comma,"\nline',value:Number.MIN_VALUE},{id:'c',label:'＠A1',value:Number.MAX_VALUE}],hiddenIds:['b']});
const protectedRadial=await write('radial-protected.csv',radial,{rowsPerChunk:1}),raw=await write('radial-raw.csv',radial,{formulaProtection:false});
console.log('PLOTJS_CSV_STREAM '+JSON.stringify({rows:source.length,large,protectedRadial,raw}));
