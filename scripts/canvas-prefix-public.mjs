import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {dirname,resolve,relative,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),name=process.argv[2]??'chromium',entry='/benchmarks/canvas-prefix-public.html';
assert.ok(['chromium','firefox','webkit'].includes(name));
const playwright=await import('playwright');
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  if(req.method!=='GET'||(path!==entry&&!/^\/dist\/[a-zA-Z0-9._/-]+\.js$/.test(path))){res.writeHead(404);res.end();return;}
  const file=resolve(root,'.'+path),rel=relative(root,file).split(sep).join('/');
  if('/'+rel!==entry&&!rel.startsWith('dist/')){res.writeHead(404);res.end();return;}
  const bytes=await readFile(file);res.writeHead(200,{'Content-Type':path.endsWith('.html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8','Cache-Control':'no-store'});res.end(bytes);
 }catch{res.writeHead(404);res.end();}
});
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
let browser;
try{
 browser=await playwright[name].launch({headless:true});
 const page=await browser.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(String(e.stack??e)));
 await page.goto('http://127.0.0.1:'+server.address().port+entry,{waitUntil:'load',timeout:240000});
 await page.waitForFunction(()=>['pass','fail'].includes(document.body.dataset.status),{},{timeout:240000});
 const result=await page.evaluate(()=>({status:document.body.dataset.status,text:document.querySelector('#result').textContent}));
 assert.deepEqual(errors,[]);assert.equal(result.status,'pass',result.text);
 const data=JSON.parse(result.text);assert.equal(data.cases.length,8);assert.ok(data.cases.every(c=>c.exact));
 assert.equal(data.checks,144);
 for(const c of data.cases){
  assert.equal(c.checks,18);
  assert.equal(c.partialTransfers,Number(c.expectReuse));
  assert.equal(c.verifiedPartialWrites,Number(c.expectReuse));
  assert.equal(c.orderSensitive,true);
 }
 for(const row of data.cases)console.log('PLOTJS_PUBLIC_PREFIX_CASE '+JSON.stringify(row));
 console.log('PLOTJS_PUBLIC_PREFIX_SUMMARY '+JSON.stringify({browser:name,version:browser.version(),cases:data.cases.length,comparisons:data.checks,admitted:data.admitted,partialTransfers:data.cases.reduce((n,c)=>n+c.verifiedPartialWrites,0),orderSensitiveCases:data.cases.filter(c=>c.orderSensitive).length,exact:true}));
}finally{try{await browser?.close();}finally{await new Promise(ok=>server.close(ok));}}
