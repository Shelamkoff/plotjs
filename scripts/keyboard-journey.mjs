import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {dirname,resolve,relative,sep} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const name=process.argv[2]??'chromium';
if(!['chromium','firefox','webkit'].includes(name)||process.argv.length>3)throw Error('Usage: keyboard-journey.mjs [chromium|firefox|webkit]');
const playwright=await import('playwright');
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  if(req.method!=='GET'||(!['/tests/browser.html','/demo/index.html'].includes(path)&&!/^\/dist\/[a-zA-Z0-9._/-]+\.js$/.test(path))){res.writeHead(404);res.end();return;}
  const file=resolve(root,'.'+path),rel=relative(root,file).split(sep).join('/');
  if(!['tests/browser.html','demo/index.html'].includes(rel)&&!rel.startsWith('dist/')){res.writeHead(404);res.end();return;}
  const bytes=await readFile(file);res.writeHead(200,{'Content-Type':path.endsWith('.html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8','Cache-Control':'no-store'});res.end(bytes);
 }catch{res.writeHead(404);res.end();}
});
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
let browser;
try{
 browser=await playwright[name].launch({headless:true});
 const url='http://127.0.0.1:'+server.address().port+'/demo/index.html';
 // The expected native tab order is authored from the demo contract,
 // not inferred from whatever tab stops a broken implementation exposes.
 const action=(role,id)=>'[data-plotjs-role="'+role+'"] [data-plotjs-action="'+id+'"]';
 const datum='[data-plotjs-role="datum-navigator"]',source='[data-plotjs-role="source-table"]';
 const fixtureList=[
  {kind:'line',width:1280,height:960,font:100,legends:2,radial:false,sourceCount:12},
  {kind:'large-lttb',width:320,height:900,font:100,legends:1,radial:false,sourceCount:100000},
  {kind:'donut',width:640,height:900,font:200,legends:4,radial:true,sourceCount:4}
 ];
 for(const fixture of fixtureList){
  const page=await browser.newPage({viewport:{width:fixture.width,height:fixture.height},deviceScaleFactor:1});
  const errors=[],steps=[];
  page.on('pageerror',e=>errors.push(String(e.stack??e)));
  try{
   const response=await page.goto(url,{waitUntil:'load',timeout:120000});
   assert.ok(response?.ok(),'Demo navigation failed');
   await page.waitForFunction(()=>!!document.querySelector('#vector [data-plotjs-role="plot"]')&&!!document.querySelector('#canvas-legend button'));
   // Selecting a fixture is setup, not evidence of keyboard operation.
   // From the first Tab onward no click, focus() or selectOption is used.
   if(fixture.kind!=='line')await page.selectOption('#kind',fixture.kind);
   if(fixture.font!==100)await page.addStyleTag({content:':root { font-size: '+fixture.font+'%; }'});
   const settled=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   await settled();
   assert.equal(await page.evaluate(()=>document.activeElement===document.body),true,'Fixture setup must not move focus');
   const focused=async(selector,nth=0)=>{
    const node=page.locator(selector).nth(nth);
    assert.equal(await node.evaluate(n=>n===document.activeElement),true,'Unexpected keyboard focus: '+selector+' #'+nth+'; '+await page.evaluate(()=>document.activeElement?.outerHTML.slice(0,300)));
    const shape=await node.evaluate(n=>{
     const c=getComputedStyle(n),r=n.getBoundingClientRect();
     return {visible:n.matches(':focus-visible'),outline:c.outlineStyle,width:parseFloat(c.outlineWidth),box:r.width>0&&r.height>0};
    });
    assert.ok(shape.visible&&shape.box&&shape.outline!=='none'&&shape.width>=2,'Missing keyboard focus indicator: '+selector+' '+JSON.stringify(shape));
    return node;
   };
   const tab=async(selector,nth=0,key='Tab')=>{await page.keyboard.press(key);await settled();const node=await focused(selector,nth);steps.push({key,selector,nth});return node;};
   const activate=async(key,selector,nth=0)=>{await page.keyboard.press(key);await settled();await focused(selector,nth);};
   const theme=page.locator('#theme'),range=page.locator('#viewport-range'),position=page.locator('[data-plotjs-role="datum-position"]');
   await tab('#kind');
   // Exercise chart selection through native keyboard events in the
   // desktop fixture. Home/End change the native select; Enter closes
   // a browser popup if the engine opens one.
   if(fixture.kind==='line'){
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await settled();await focused('#kind');
    assert.equal(await page.locator('#kind').inputValue(),'donut','Native End chart selection');
    assert.match(await page.locator('#vector').getAttribute('aria-label'),/^Donut/);
    await page.keyboard.press('Home');
    await page.keyboard.press('Enter');
    await settled();await focused('#kind');
    assert.equal(await page.locator('#kind').inputValue(),'line','Native Home chart selection');
   }
   await tab('#theme');const initialTheme=await theme.getAttribute('aria-pressed');
   await activate('Space','#theme');assert.notEqual(await theme.getAttribute('aria-pressed'),initialTheme);
   await activate('Enter','#theme');assert.equal(await theme.getAttribute('aria-pressed'),initialTheme);
   const fullRange=await range.textContent();
   await tab('#zoom-in');
   await activate('Enter','#zoom-in');
   if(fixture.radial)assert.equal(await range.textContent(),fullRange);
   else assert.notEqual(await range.textContent(),fullRange);
   const zoomed=await range.textContent();
   await tab('#zoom-out');await tab('#pan-back');await tab('#pan-forward');
   await activate('Space','#pan-forward');
   if(!fixture.radial)assert.notEqual(await range.textContent(),zoomed);
   await tab('#reset');await activate('Enter','#reset');assert.equal(await range.textContent(),fullRange);
   // Disabled controls stay keyboard discoverable via aria-disabled,
   // but activating them does not mutate the chart.
   assert.equal(await page.locator('#reset').getAttribute('aria-disabled'),'true');
   for(let i=0;i<fixture.legends;i++){
    const selector='#canvas-legend button',button=await tab(selector,i);
    assert.equal(await button.getAttribute('aria-pressed'),'true');
    await activate('Space',selector,i);assert.equal(await button.getAttribute('aria-pressed'),'false');
    assert.equal(await page.locator('#svg-legend button').nth(i).getAttribute('aria-pressed'),'false');
    await activate('Enter',selector,i);assert.equal(await button.getAttribute('aria-pressed'),'true');
   }
   for(let i=0;i<fixture.legends;i++)await tab('#svg-legend button',i);
   await tab(datum);const total=Number((await position.textContent()).split('/')[1]);
   assert.ok(Number.isSafeInteger(total)&&total>1,'Expected actual inspectable data');
   await activate('Home',datum);assert.equal(await position.textContent(),'Position: 1 / '+total);
   await activate('ArrowRight',datum);assert.equal(await position.textContent(),'Position: 2 / '+total);
   await activate('End',datum);assert.equal(await position.textContent(),'Position: '+total+' / '+total);
   await tab(action('datum-navigator','first'));await activate('Enter',action('datum-navigator','first'));assert.equal(await position.textContent(),'Position: 1 / '+total);
   await tab(action('datum-navigator','previous'));
   await tab(action('datum-navigator','next'));await activate('Space',action('datum-navigator','next'));assert.equal(await position.textContent(),'Position: 2 / '+total);
   await tab(action('datum-navigator','last'));
   const jump=await tab('[data-plotjs-role="datum-jump"]');
   await page.keyboard.press('Control+a');await page.keyboard.type('0');await activate('Enter','[data-plotjs-role="datum-jump"]');assert.equal(await jump.getAttribute('aria-invalid'),'true');
   assert.match(await page.locator(datum+' [role="status"]').textContent(),/whole number/);
   await page.keyboard.press('Control+a');await page.keyboard.type('1');await activate('Enter','[data-plotjs-role="datum-jump"]');assert.equal(await jump.getAttribute('aria-invalid'),'false');assert.equal(await position.textContent(),'Position: 1 / '+total);
   await tab(action('datum-navigator','go'));
   await tab('#source-details summary');
   await activate('Space','#source-details summary');
   await page.locator(source).waitFor({state:'visible'});
   await tab('#source-panel');
   const sourcePos=page.locator('[data-plotjs-role="source-position"]'),sourceRows=page.locator(source+' tbody tr');
   const pages=Math.ceil(fixture.sourceCount/25);
   const firstPage='Page: 1 / '+pages+' (1–'+Math.min(25,fixture.sourceCount)+' / '+fixture.sourceCount+')';
   assert.equal(await sourcePos.textContent(),firstPage);
   await tab(action('source-table','first'));await tab(action('source-table','previous'));
   await tab(action('source-table','next'));
   await activate('Enter',action('source-table','next'));
   if(pages>1)assert.equal(await sourcePos.textContent(),'Page: 2 / '+pages+' (26–50 / '+fixture.sourceCount+')');
   else assert.equal(await sourcePos.textContent(),firstPage);
   await tab(action('source-table','last'));await activate('Enter',action('source-table','last'));
   assert.equal(await sourcePos.textContent(),'Page: '+pages+' / '+pages+' ('+((pages-1)*25+1)+'–'+fixture.sourceCount+' / '+fixture.sourceCount+')');
   if(pages>1)assert.equal(await sourceRows.last().locator('td').nth(4).textContent(),'99999','Last original X');
   const sourceJump=await tab('[data-plotjs-role="source-jump"]');
   await page.keyboard.press('Control+a');await page.keyboard.type('1');await activate('Enter','[data-plotjs-role="source-jump"]');
   assert.equal(await sourceJump.getAttribute('aria-invalid'),'false');assert.equal(await sourcePos.textContent(),firstPage);
   await tab(action('source-table','go'));
   // Reverse traversal out of the scrollable region, without focusing
   // any element programmatically or depending on browser chrome focus.
   for(const selector of ['[data-plotjs-role="source-jump"]',action('source-table','last'),action('source-table','next'),action('source-table','previous'),action('source-table','first'),'#source-panel','#source-details summary'])await tab(selector,0,'Shift+Tab');
   await activate('Enter','#source-details summary');await page.locator(source).waitFor({state:'detached'});
   await tab(action('datum-navigator','go'),0,'Shift+Tab');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'Document horizontal overflow');
   assert.deepEqual(errors,[]);
   console.log('PLOTJS_KEYBOARD_JOURNEY '+JSON.stringify({browser:name,version:browser.version(),fixture,tabSteps:steps.length,reverseSteps:steps.filter(s=>s.key==='Shift+Tab').length,focusIndicator:true,legendFocusPreserved:true,sourceExit:true,errors:0}));
  }catch(error){console.error('PLOTJS_KEYBOARD_FAILURE '+JSON.stringify({browser:name,fixture,steps,error:String(error),errors}));throw error;}
  finally{await page.close();}
 }
}finally{try{await browser?.close();}finally{await new Promise(ok=>server.close(ok));}}
