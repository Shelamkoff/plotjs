import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {dirname,resolve,relative,sep} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const name=process.argv[2]??'chromium';
if(!['chromium','firefox','webkit'].includes(name)||process.argv.length>3)throw Error('Usage: browser-compat.mjs [chromium|firefox|webkit]');
const playwright=await import('playwright');
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  if(req.method!=='GET'||(path!=='/tests/browser.html'&&!/^\/dist\/[a-zA-Z0-9._/-]+\.js$/.test(path))){res.writeHead(404);res.end();return;}
  const file=resolve(root,'.'+path),rel=relative(root,file).split(sep).join('/');
  if(rel!=='tests/browser.html'&&!rel.startsWith('dist/')){res.writeHead(404);res.end();return;}
  const bytes=await readFile(file);res.writeHead(200,{'Content-Type':path.endsWith('.html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8','Cache-Control':'no-store'});res.end(bytes);
 }catch{res.writeHead(404);res.end();}
});
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
let browser;
try{
 browser=await playwright[name].launch({headless:true});
 const page=await browser.newPage({viewport:{width:1280,height:960}});
 const errors=[];
 page.on('pageerror',error=>errors.push(String(error.stack??error)));
 await page.goto('http://127.0.0.1:'+server.address().port+'/tests/browser.html',{waitUntil:'load',timeout:120000});
 await page.waitForFunction(()=>['pass','fail'].includes(document.body.dataset.status),{},{timeout:120000});
 const result=await page.evaluate(()=>({status:document.body.dataset.status,result:document.querySelector('#result').textContent}));
 console.log(JSON.stringify({browser:name,version:browser.version(),...result,errors}));
 assert.deepEqual(errors,[]);
 assert.equal(result.status,'pass',result.result);
}finally{
 try{await browser?.close();}finally{await new Promise(resolve=>server.close(resolve));}
}
