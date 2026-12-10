import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const base=new URL(process.argv[2]);
const browser=await chromium.launch({headless:true});
try{
 const page=await browser.newPage({viewport:{width:1280,height:960}});
 const errors=[];
 page.on('pageerror',error=>errors.push(String(error)));
 page.on('requestfailed',request=>{
  if(request.resourceType()==='script')errors.push(request.url()+': '+request.failure()?.errorText);
 });
 page.on('response',response=>{
  if(response.request().resourceType()==='script'&&response.status()>=400)errors.push(response.url()+': '+response.status());
 });
 const entry=await page.goto(base.href,{waitUntil:'domcontentloaded'});
 assert.ok(entry?.ok(),'Pages entry failed');
 await page.waitForURL(new URL('./demo/index.html',base).href);
 await page.waitForFunction(()=>!!document.querySelector('#vector [data-plotjs-role="plot"]')&&!!document.querySelector('#canvas-legend button'));
 const options=await page.locator('#kind option').evaluateAll(nodes=>nodes.map(node=>node.value));
 assert.deepEqual(options,['line','area','bar','horizontal','grouped','stacked','multi','log','time','step','bubble','large-minmax','large-lttb','pie','donut']);
 for(const kind of options){
  await page.selectOption('#kind',kind);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const state=await page.evaluate(()=>{
   const canvas=document.querySelector('#chart'),plot=document.querySelector('#vector [data-plotjs-role="plot"]');
   return {width:canvas.width,height:canvas.height,marks:plot?.children.length??0};
  });
  assert.ok(state.width>0&&state.height>0&&state.marks>0,kind+' did not render');
 }
 assert.deepEqual(errors,[]);
 console.log('PLOTJS_PAGES_SMOKE '+JSON.stringify({entry:base.href,choices:options.length,errors:errors.length}));
}finally{await browser.close();}
