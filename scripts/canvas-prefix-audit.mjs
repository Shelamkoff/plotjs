import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {dirname,resolve,relative,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {prefixFixtures,summarizePrefixCases} from '../benchmarks/canvas-prefix-cases.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const name=process.argv[2]??'chromium',group=process.argv[3]??'all';
assert.ok(['chromium','firefox','webkit'].includes(name)&&process.argv.length<=4,'Usage: canvas-prefix-audit.mjs [engine] [all|scatter|bubble|line]');
prefixFixtures(group,false);
const playwright=await import('playwright');
const allowed=['/benchmarks/canvas-prefix-audit.html','/benchmarks/canvas-prefix-region.mjs','/benchmarks/canvas-prefix-cases.mjs'];
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  if(req.method!=='GET'||(!allowed.includes(path)&&!/^\/dist\/[a-zA-Z0-9._/-]+\.js$/.test(path))){res.writeHead(404);res.end();return;}
  const file=resolve(root,'.'+path),rel=relative(root,file).split(sep).join('/');
  if(!allowed.includes('/'+rel)&&!rel.startsWith('dist/')){res.writeHead(404);res.end();return;}
  const bytes=await readFile(file);res.writeHead(200,{'Content-Type':path.endsWith('.html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8','Cache-Control':'no-store'});res.end(bytes);
 }catch{res.writeHead(404);res.end();}
});
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
let browser;
try{
 browser=await playwright[name].launch({headless:true});
 const base='http://127.0.0.1:'+server.address().port+allowed[0];
 async function withPage(fixture,work){
  const page=await browser.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(String(e.stack??e)));
  page.on('console',message=>{
   if(message.text().startsWith('PLOTJS_PREFIX_PROGRESS '))console.log(message.text());
  });
  const url=new URL(base);url.searchParams.set('controlled','1');
  if(fixture)url.searchParams.set('case',fixture.id);
  try{
   const response=await page.goto(url.href,{waitUntil:'load',timeout:30000});
   assert.ok(response?.ok(),'Prefix page navigation failed');
   await page.waitForFunction(()=>document.body.dataset.status==='ready',{},{timeout:30000});
   const capability=await page.evaluate(()=>document.body.dataset.p3);
   assert.ok(capability==='true'||capability==='false','Missing P3 capability probe');
   const result=await work(page,capability==='true');
   assert.deepEqual(errors,[]);
   return result;
  }catch(error){console.error('PLOTJS_PREFIX_FAILURE '+JSON.stringify({browser:name,group,fixture:fixture?.id??'probe',error:String(error),pageErrors:errors}));throw error;}
  finally{await page.close();}
 }
 const p3=await withPage(undefined,(_page,capability)=>capability);
 const fixtures=prefixFixtures(group,p3),cases=[];
 for(const fixture of fixtures){
  console.log('PLOTJS_PREFIX_START '+JSON.stringify({browser:name,group,id:fixture.id}));
  const row=await withPage(fixture,async(page,capability)=>{
   assert.equal(capability,p3,'P3 capability changed between isolated pages');
   await page.evaluate(()=>window.runPrefixAudit());
   await page.waitForFunction(()=>['pass','fail'].includes(document.body.dataset.status),{},{timeout:240000});
   const result=await page.evaluate(()=>({status:document.body.dataset.status,text:document.querySelector('#result').textContent}));
   assert.equal(result.status,'pass',result.text);
   const data=JSON.parse(result.text);
   assert.equal(data.p3,p3);assert.equal(data.readback,'full');assert.equal(data.preparedFrameFlushed,true);
   const summary=summarizePrefixCases([fixture],data.cases);
   assert.deepEqual(data.summaries,summary.summaries);assert.equal(data.comparisons,summary.comparisons);
   return data.cases[0];
  });
  cases.push(row);console.log('PLOTJS_PREFIX_CASE '+JSON.stringify(row));
 }
 const summary=summarizePrefixCases(fixtures,cases);
 console.log('PLOTJS_PREFIX_SUMMARY '+JSON.stringify({browser:name,version:browser.version(),group,fixtureIds:fixtures.map(f=>f.id),...summary,p3,readback:'full',preparedFrameFlushed:true}));
 // Diagnostic only: a real raster mismatch is reported, not silently
 // accepted as a production rendering change.
}finally{try{await browser?.close();}finally{await new Promise(ok=>server.close(ok));}}
