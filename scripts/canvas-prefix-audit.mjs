import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {dirname,resolve,relative,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const name=process.argv[2]??'chromium';
assert.ok(['chromium','firefox','webkit'].includes(name),'Expected browser engine');
const playwright=await import('playwright');
const allowed=['/benchmarks/canvas-prefix-audit.html','/benchmarks/canvas-prefix-region.mjs'];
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
 const page=await browser.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(String(e.stack??e)));
 await page.goto('http://127.0.0.1:'+server.address().port+allowed[0],{waitUntil:'load',timeout:240000});
 await page.waitForFunction(()=>['pass','fail'].includes(document.body.dataset.status),{},{timeout:240000});
 const result=await page.evaluate(()=>({status:document.body.dataset.status,text:document.querySelector('#result').textContent}));
 assert.deepEqual(errors,[]);assert.equal(result.status,'pass',result.text);
 const data=JSON.parse(result.text);
 assert.equal(data.cases.length,data.p3?13:12);assert.equal(data.summaries.length,3);
 assert.equal(data.readback,'full');assert.equal(data.preparedFrameFlushed,true);
 assert.ok(data.cases.every(c=>c.readback==='full'));
 assert.ok(data.cases.every(c=>c.results.length===3&&c.results.every(r=>r.comparisons===8)));
 for(const row of data.cases)console.log('PLOTJS_PREFIX_CASE '+JSON.stringify(row));
 console.log('PLOTJS_PREFIX_SUMMARY '+JSON.stringify({browser:name,version:browser.version(),summaries:data.summaries,comparisons:data.cases.length*3*8,p3:data.p3,readback:data.readback,preparedFrameFlushed:data.preparedFrameFlushed}));
 // Deliberately diagnostic: a raster mismatch is recorded, not silently
 // accepted as a production rendering change.
}finally{try{await browser?.close();}finally{await new Promise(ok=>server.close(ok));}}
