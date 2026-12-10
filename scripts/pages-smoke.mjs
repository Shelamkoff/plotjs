import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';

const [site,engine='chromium',...extra]=process.argv.slice(2);
if(!site||!['chromium','firefox','webkit'].includes(engine)||extra.length)throw Error('Usage: node scripts/pages-smoke.mjs <site-url/> [chromium|firefox|webkit]');
const base=new URL(site);
const browser=await ({chromium,firefox,webkit})[engine].launch({headless:true});
const expected=['line','area','bar','horizontal','grouped','stacked','multi','log','time','step','bubble','large-minmax','large-lttb','pie','donut'];
try{
 for(const viewport of [{width:1280,height:960},{width:390,height:844}]){
  const page=await browser.newPage({viewport,deviceScaleFactor:1});
  try{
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
   await page.waitForFunction(()=>{
    const svg=document.querySelector('#vector'),frame=document.querySelector('#canvas-frame');
    return !!svg?.querySelector('[data-plotjs-role="plot"]')&&!!document.querySelector('#canvas-legend button')&&Math.abs(Number(svg.getAttribute('width'))-frame.clientWidth)<=1;
   });
   const options=await page.locator('#kind option').evaluateAll(nodes=>nodes.map(node=>node.value));
   assert.deepEqual(options,expected);
   for(const kind of options){
    await page.selectOption('#kind',kind);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const state=await page.evaluate(()=>{
     const canvas=document.querySelector('#chart'),svg=document.querySelector('#vector'),plot=svg.querySelector('[data-plotjs-role="plot"]');
     return {width:canvas.width,height:canvas.height,svgWidth:Number(svg.getAttribute('width')),svgHeight:Number(svg.getAttribute('height')),marks:plot?.children.length??0,overflow:document.documentElement.scrollWidth>innerWidth};
    });
    assert.ok(state.width>0&&state.height>0&&state.marks>0,kind+' did not render');
    assert.equal(state.width,Math.round(state.svgWidth),kind+' Canvas/SVG width');
    assert.equal(state.height,Math.round(state.svgHeight),kind+' Canvas/SVG height');
    assert.equal(state.overflow,false,kind+' document overflow at '+viewport.width);
   }
   assert.deepEqual(errors,[]);
   console.log('PLOTJS_PAGES_SMOKE '+JSON.stringify({entry:base.href,browser:engine,version:browser.version(),viewport,choices:options.length,errors:errors.length}));
  }finally{await page.close();}
 }
}finally{await browser.close();}
