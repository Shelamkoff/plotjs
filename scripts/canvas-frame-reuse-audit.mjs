import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {dirname,resolve,relative,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const name=process.argv[2]??'chromium';
assert.ok(['chromium','firefox','webkit'].includes(name),'Expected browser engine');
const playwright=await import('playwright');
const allowed=['/benchmarks/canvas-frame-reuse-audit.html','/benchmarks/canvas-frame-reuse.mjs'];
// Use a locally installed CI monospace fixture, served only on localhost.
// No font is copied into the repository or included in benchmark output.
let fontBytes;
for(const path of ['/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf','/usr/share/fonts/truetype/liberation2/LiberationMono-Regular.ttf','/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf']){
 try{fontBytes=await readFile(path);break;}catch{}
}
assert.ok(fontBytes,'Missing local monospace fixture for font invalidation audit');
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  if(req.method==='GET'&&path==='/benchmarks/raster-font-fixture.ttf'){
   res.writeHead(200,{'Content-Type':'font/ttf','Cache-Control':'no-store'});res.end(fontBytes);return;
  }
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
 assert.equal(data.cases.length,6);
 assert.equal(data.mixed.length,4);
 assert.ok(data.mixed.every(c=>c.exact&&c.checks.length===7));
 console.log('PLOTJS_RASTER_MIXED '+JSON.stringify({browser:name,cases:data.mixed.length,comparisons:data.mixed.reduce((n,c)=>n+c.checks.length,0),exact:true}));
 assert.equal(data.summary.exact+data.summary.nonexact+data.summary.inconclusive,data.summary.comparisons);
 for(const row of data.cases)console.log('PLOTJS_RASTER_REUSE_CASE '+JSON.stringify(row));
 assert.equal(data.font.actualFontLoaded,true);
 assert.ok(data.font.loadedFontChangedPixels>0);
 assert.equal(data.font.unannounced.reused,false);
 assert.equal(data.font.unannounced.exact,true);
 assert.equal(data.font.removedRedraw,true);
 assert.equal(data.summary.nonexact,0);
 assert.equal(data.summary.inconclusive,0);
 console.log('PLOTJS_RASTER_FONT '+JSON.stringify(data.font));
 console.log('PLOTJS_RASTER_REUSE_SUMMARY '+JSON.stringify({browser:name,version:browser.version(),...data.summary}));
 // These assertions exercise the opt-in public renderer, not a universal browser equivalence claim.
}finally{try{await browser?.close();}finally{await new Promise(ok=>server.close(ok));}}
