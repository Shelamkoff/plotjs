import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {ColumnarData,createRegistry} from '../dist/index.js';
import {prepareBars} from '../dist/bar-layout.js';
import {resolveTheme,resolveStyle} from '../dist/theme.js';
import {assertStackPreparation} from '../scripts/stack-preparation-evidence.mjs';

function fixture(){
 const inputs=[[8,2,null,-4],[3,-6,5,null],[1,-2,7,-0]];
 const windows=inputs.map((ys,j)=>({id:String(j),start:j,rowAt:i=>({x:i,y:ys[i-j]}),
  data:new ColumnarData({x:Float64Array.from(ys,(_,i)=>i+j),y:Float64Array.from(ys,y=>y??NaN)})}));
 const registry=createRegistry(),theme=resolveTheme();
 const plan=prepareBars(windows.map(w=>{
  const series={id:w.id,kind:'bar',data:w.data,style:{barWidth:1}};
  return {series,definition:registry.get('bar'),style:resolveStyle(theme,0,series.style)};
 }),'stacked',theme.barGap,()=> 'linear',new Map(),new Map());
 return {windows,plan};
}
test('preparation oracle accepts actual asynchronously shifted signed stacks and missing rows',()=>{
 const {windows,plan}=fixture();
 assert.deepEqual([...plan.bars.values()].map(b=>[...b.endpoints]),[[0,8,0,2,0,-4],[2,5,0,-6,0,5],[0,1,-4,-6,0,7,0,0]]);
 assert.equal(assertStackPreparation(plan,windows,4),10);
});
test('preparation evidence rejects missing, stale, truncated and wrong measured endpoint plans',()=>{
 const {windows,plan}=fixture();
 assert.throws(()=>assertStackPreparation(undefined,windows,4),/Missing measured/);
 assert.throws(()=>assertStackPreparation({...plan,bars:new Map()},windows,4),/member count/);
 function changed(edit){const bars=new Map(plan.bars);bars.set('1',edit({...bars.get('1')}));return {...plan,bars};}
 assert.throws(()=>assertStackPreparation(changed(b=>({...b,data:windows[0].data})),windows,4),/Stale prepared source/);
 assert.throws(()=>assertStackPreparation(changed(b=>({...b,endpoints:b.endpoints.slice(0,2)})),windows,4),/Stack endpoints/);
 assert.throws(()=>assertStackPreparation(changed(b=>({...b,endpoints:Float64Array.of(0,3,0,-6,0,5)})),windows,4),/Stack endpoints/);
 assert.throws(()=>assertStackPreparation(changed(b=>({...b,endpoints:new Float64Array([...b.endpoints,0,0])})),windows,4),/Endpoint count/);
 assert.throws(()=>assertStackPreparation({...plan,yValues:new Map([['primary',[-4,8]]])},windows,4),/Prepared extent/);
 assert.throws(()=>assertStackPreparation({...plan,xPadding:0},windows,4),/Prepared padding/);
 const shifted=windows.slice();shifted[1]={...shifted[1],start:0};
 assert.throws(()=>assertStackPreparation(plan,shifted,4),/Generated source mismatch/);
});
test('the actual stack FIFO benchmark verifies each preparation for all five workload families',()=>{
 const file=fileURLToPath(new URL('../benchmarks/stack-fifo.mjs',import.meta.url));
 const expectedPairs={continuous:9216,gaps:9108,fragmented:4608,async:9216,shared:9216};
 for(const [mode,pairs] of Object.entries(expectedPairs))for(const hitTesting of [false,true]){
  const child=spawnSync(process.execPath,[file,'256',mode,hitTesting?'hits':'no-hits'],{encoding:'utf8',timeout:15000});
  assert.ifError(child.error);assert.equal(child.signal,null);assert.equal(child.status,0,child.stderr);
  const result=JSON.parse(child.stdout);
  assert.equal(result.mode,mode);assert.equal(result.n,256);assert.equal(result.samples,7);
  assert.equal(result.preparationChecks,12);assert.equal(result.preparationOracle,true);
  assert.equal(result.preparationEndpointPairs,pairs);
  assert.equal(result.geometryParity,true);assert.equal(result.endpointOracle,true);assert.equal(result.queryOracle,hitTesting);
 }
});
