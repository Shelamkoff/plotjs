import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {dirname,resolve,relative,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const name=process.argv[2]??'chromium';
assert.ok(['chromium','firefox','webkit'].includes(name),'Expected browser engine');
const playwright=await import('playwright');
const allowed=['/benchmarks/canvas-dedup-audit.html','/benchmarks/canvas-disk-dedup.mjs'];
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
 assert.equal(data.cases.length,60);
 assert.equal(data.summary.exact+data.summary.nonexact+data.summary.inconclusive,data.summary.admitted);
 assert.ok(data.cases.every(x=>typeof x.referenceStable==='boolean'));
 assert.ok(data.provenance.every(x=>x.exact&&x.checks===4));
 for(const row of data.cases)console.log('PLOTJS_DEDUP_CASE '+JSON.stringify(row));
 console.log('PLOTJS_DEDUP_SUMMARY '+JSON.stringify({browser:name,version:browser.version(),...data.summary,provenance:data.provenance}));
 // Nonexact and reference-unstable cases are explicit diagnostic
 // results: the candidate remains experimental. Neither category
 // can establish compliance with the exact-rendering contract.
}finally{try{await browser?.close();}finally{await new Promise(ok=>server.close(ok));}}
