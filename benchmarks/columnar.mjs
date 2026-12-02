import {performance} from 'node:perf_hooks';
import {ColumnarData,buildScene} from '../dist/index.js';
const n=100_000;
const x=Float64Array.from({length:n},(_,i)=>i),y=Float64Array.from(x,i=>Math.sin(i/50));
const rows=Array.from(x,(x,i)=>({x,y:y[i]})),columns=new ColumnarData({x,y});
const config=data=>({width:1000,height:500,series:[{id:'a',kind:'line',data}]});
function measure(fn){for(let i=0;i<5;i++)fn();const t=[];for(let i=0;i<25;i++){const start=performance.now();fn();t.push(performance.now()-start);}t.sort((a,b)=>a-b);return {p50:t[12],p95:t[23]};}
console.log({n,createColumns:measure(()=>new ColumnarData({x,y})),rows:measure(()=>buildScene(config(rows))),columns:measure(()=>buildScene(config(columns)))});
