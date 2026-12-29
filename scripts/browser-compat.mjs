import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {dirname,resolve,relative,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const name=process.argv[2]??'chromium',accessibility=process.argv[3]==='--a11y',demo=process.argv[3]==='--demo'||accessibility;
if(!['chromium','firefox','webkit'].includes(name)||process.argv.length>4||(process.argv[3]!==undefined&&!demo))throw Error('Usage: browser-compat.mjs [chromium|firefox|webkit] [--demo|--a11y]');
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
 const page=await browser.newPage({viewport:{width:1280,height:960}});
 const errors=[];
 page.on('pageerror',error=>errors.push(String(error.stack??error)));
 const url='http://127.0.0.1:'+server.address().port;
 if(demo){
  await page.goto(url+'/demo/index.html',{waitUntil:'load',timeout:120000});
  await page.waitForFunction(()=>!!document.querySelector('#vector [data-plotjs-role="plot"]')&&!!document.querySelector('#canvas-legend button'));
  const settled=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await settled();
  const options=await page.locator('#kind option').evaluateAll(nodes=>nodes.map(n=>n.value));
  assert.deepEqual(options,['line','area','bar','horizontal','grouped','stacked','multi','log','time','step','bubble','large-minmax','large-lttb','pie','donut']);
  function state(){
   const canvas=document.querySelector('#chart'),svg=document.querySelector('#vector'),plot=svg.querySelector('[data-plotjs-role="plot"]');
   const labels=id=>[...document.querySelectorAll(id+' button')].map(b=>({label:b.textContent,pressed:b.getAttribute('aria-pressed')}));
   return {canvasWidth:canvas.width,canvasHeight:canvas.height,width:Number(svg.getAttribute('width')),height:Number(svg.getAttribute('height')),
    axes:!!svg.querySelector('[data-plotjs-role="axes"]'),marks:plot?.children.length??0,
    canvasLabels:labels('#canvas-legend'),svgLabels:labels('#svg-legend'),
    overlays:document.querySelectorAll('[data-plotjs-role="overlay"]').length,
    navigators:document.querySelectorAll('[data-plotjs-role="datum-navigator"]').length,
    highlights:document.querySelectorAll('[data-plotjs-role="datum-highlight"]').length,
    markup:plot?.innerHTML??'',background:svg.querySelector('[data-plotjs-role="background"]')?.style.color};
  }
  for(const kind of options){
   await page.selectOption('#kind',kind);await settled();
   const s=await page.evaluate(state);
   assert.ok(s.marks>0,kind+' empty geometry');
   assert.equal(s.axes,kind!=='pie'&&kind!=='donut',kind+' axes');
   assert.equal(s.canvasWidth,Math.round(s.width),kind+' width');
   assert.equal(s.canvasHeight,Math.round(s.height),kind+' height');
   assert.ok(s.canvasLabels.length>0,kind+' legend');
   assert.deepEqual(s.canvasLabels,s.svgLabels,kind+' synchronized legends');
   assert.equal(s.overlays,2,kind+' duplicate/missing overlay');
   assert.equal(s.navigators,1,kind+' duplicate/missing datum panel');
   assert.equal(s.highlights,2,kind+' duplicate/missing highlight');
   async function verifyMarkers(){
    const result=await page.evaluate(()=>{
     const canvas=document.querySelector('#chart'),vector=document.querySelector('#vector');
     const c=canvas.getBoundingClientRect(),width=Number(vector.getAttribute('width')),height=Number(vector.getAttribute('height'));
     const layers=[...document.querySelectorAll('[data-plotjs-role="datum-highlight"]')];
     return layers.map((layer,i)=>{
      const ring=layer.querySelector('[data-plotjs-role="datum-highlight-inner"]'),plot=ring.parentElement;
      const x=Number(ring.getAttribute('cx')),y=Number(ring.getAttribute('cy'));
      const pos=new DOMPoint(x,y).matrixTransform(ring.getScreenCTM());
      const target=i===0?{x:c.left+x/width*c.width,y:c.top+y/height*c.height}:new DOMPoint(x,y).matrixTransform(vector.getScreenCTM());
      return {x,y,visible:getComputedStyle(layer).display!=='none',pointer:getComputedStyle(ring).pointerEvents,
       hidden:layer.getAttribute('aria-hidden'),focusable:layer.getAttribute('focusable'),clip:getComputedStyle(plot).overflow,
       error:Math.max(Math.abs(pos.x-target.x),Math.abs(pos.y-target.y))};
     });
    });
    assert.equal(result.length,2);
    assert.deepEqual([result[0].x,result[0].y],[result[1].x,result[1].y],kind+' synchronized marker positions');
    for(const m of result){
     assert.ok(m.visible,kind+' visible datum marker');
     assert.equal(m.pointer,'none');assert.equal(m.hidden,'true');assert.equal(m.focusable,'false');assert.equal(m.clip,'hidden');
     assert.ok(Number.isFinite(m.error)&&m.error<.05,kind+' misaligned overlay '+JSON.stringify(m));
    }
   }
   const panel=page.getByRole('region',{name:'Chart data'}),position=panel.locator('[data-plotjs-role="datum-position"]'),jump=panel.getByRole('spinbutton',{name:'Go to position'});
   const total=Number((await position.textContent()).split('/')[1]);assert.ok(total>0,kind+' inspectable count');
   assert.ok(await panel.getByRole('table',{name:'Datum details'}).isVisible());
   await panel.focus();await page.keyboard.press('End');assert.equal(await position.textContent(),'Position: '+total+' / '+total);
   await verifyMarkers();
   await page.keyboard.press('Home');assert.equal(await position.textContent(),'Position: 1 / '+total);
   await verifyMarkers();
   if(total>1){
    await page.keyboard.press('ArrowRight');assert.equal(await position.textContent(),'Position: 2 / '+total);
    assert.ok((await panel.getByRole('status').textContent()).includes('Position: 2'));
   }
   await jump.fill(String(total));await jump.press('Enter');assert.equal(await position.textContent(),'Position: '+total+' / '+total);
   await panel.getByRole('button',{name:'First',exact:true}).focus();await page.keyboard.press('Enter');
   assert.equal(await position.textContent(),'Position: 1 / '+total);
   assert.equal((await page.evaluate(state)).markup,s.markup,kind+' keyboard navigation redrew chart');
   await verifyMarkers();
   assert.equal(await panel.locator('[data-plotjs-field="'+(s.axes?'x':'value')+'"]').isVisible(),true);
   await page.locator('#canvas-legend button').first().click();await settled();
   const hidden=await page.evaluate(state);
   assert.equal(hidden.canvasLabels[0].pressed,'false',kind+' toggle');
   assert.deepEqual(hidden.canvasLabels,hidden.svgLabels);
   await page.locator('#svg-legend button').first().click();await settled();
   const restored=await page.evaluate(state);
   assert.equal(restored.canvasLabels[0].pressed,'true',kind+' restored toggle');
   assert.deepEqual(restored.canvasLabels,restored.svgLabels);
   assert.equal(restored.markup,s.markup,kind+' geometry restoration');
   // The native controls must be reachable and usable without a pointer.
   const zoom=page.locator('#zoom-in'),out=page.locator('#zoom-out'),reset=page.locator('#reset');
   const range=page.locator('#viewport-range'),beforeRange=await range.textContent();
   if(s.axes){
    assert.equal(await zoom.getAttribute('aria-disabled'),'false');
    await zoom.focus();await page.keyboard.press('Enter');await settled();
    const zoomed=await range.textContent();assert.notEqual(zoomed,beforeRange,kind+' keyboard zoom');
    assert.equal(await zoom.evaluate(n=>n===document.activeElement),true);
    assert.equal(await page.locator('#viewport-status').textContent(),zoomed);
    const pan=page.locator('#pan-forward');
    assert.equal(await pan.getAttribute('aria-disabled'),'false');
    await pan.focus();await page.keyboard.press('Space');await settled();
    assert.notEqual(await range.textContent(),zoomed,kind+' keyboard pan');
    await reset.focus();await page.keyboard.press('Enter');await settled();
    assert.equal(await range.textContent(),beforeRange,kind+' keyboard reset');
    assert.equal((await page.evaluate(state)).markup,s.markup,kind+' exact reset');
    assert.equal(await out.getAttribute('aria-disabled'),'true');
   }else{
    for(const id of ['zoom-in','zoom-out','pan-back','pan-forward','reset']){
     const button=page.locator('#'+id);assert.equal(await button.getAttribute('aria-disabled'),'true');
     await button.focus();await page.keyboard.press('Enter');
    }
    assert.equal((await page.evaluate(state)).markup,s.markup,kind+' disabled radial navigation');
   }
   await jump.fill('0');await jump.press('Enter');
   assert.equal(await jump.getAttribute('aria-invalid'),'true');
   assert.match(await panel.getByRole('status').textContent(),/whole number/);
   await jump.fill('1');await jump.press('Enter');assert.equal(await jump.getAttribute('aria-invalid'),'false');
  }
  const sourceExpected={line:12,area:7,bar:7,horizontal:7,grouped:14,stacked:21,multi:14,log:4,time:7,step:7,bubble:5,'large-minmax':100000,'large-lttb':100000,pie:4,donut:4};
  await page.locator('#source-details summary').click();
  const sourcePanel=page.getByRole('region',{name:'Source data',exact:true}),sourceRows=sourcePanel.locator('tbody tr'),sourcePosition=sourcePanel.locator('[data-plotjs-role="source-position"]');
  await sourcePanel.waitFor({state:'visible'});
  for(const kind of options){
   await page.selectOption('#kind',kind);await settled();
   const length=sourceExpected[kind],pages=Math.ceil(length/25);
   const first=sourcePanel.getByRole('button',{name:'First page'});
   if(await first.getAttribute('aria-disabled')==='false')await first.click();
   assert.equal(await sourceRows.count(),Math.min(25,length),kind+' source page row count');
   assert.equal(await sourcePosition.textContent(),'Page: 1 / '+pages+' (1–'+Math.min(25,length)+' / '+length+')',kind+' source count');
   assert.ok(await sourcePanel.getByRole('table',{name:'Original observations'}).isVisible());
   assert.equal(await sourcePanel.getByRole('columnheader',{name:'Value',exact:true}).isVisible(),kind==='pie'||kind==='donut');
   assert.equal(await sourcePanel.getByRole('columnheader',{name:'X',exact:true}).isVisible(),kind!=='pie'&&kind!=='donut');
   await page.locator('#canvas-legend button').first().click();await settled();
   assert.equal(await sourceRows.first().locator('td').nth(2).textContent(),'Hidden',kind+' hidden source missing');
   assert.equal(await sourceRows.count(),Math.min(25,length));
   await page.locator('#svg-legend button').first().click();await settled();
   assert.equal(await sourceRows.first().locator('td').nth(2).textContent(),'Visible');
   if(pages>1){
    const jump=sourcePanel.getByRole('spinbutton',{name:'Go to page'});
    await jump.fill(String(pages));await jump.press('Enter');
    assert.equal(await sourcePosition.textContent(),'Page: '+pages+' / '+pages+' ('+((pages-1)*25+1)+'–'+length+' / '+length+')');
    assert.equal(await sourceRows.last().locator('td').nth(4).textContent(),String(length-1),kind+' final original X');
    await first.focus();await page.keyboard.press('Enter');
    assert.equal(await sourceRows.first().locator('td').nth(4).textContent(),'0');
   }
  }
  await page.selectOption('#kind','large-lttb');await settled();
  const original=await page.evaluate(state);
  const prevented=await page.evaluate(()=>{
   const c=document.querySelector('#chart'),r=c.getBoundingClientRect();
   const e=new WheelEvent('wheel',{clientX:r.left+r.width*.5,clientY:r.top+r.height*.5,deltaY:-350,cancelable:true});
   c.dispatchEvent(e);return e.defaultPrevented;
  });
  assert.equal(prevented,true,'Demo wheel did not request zoom');await settled();
  assert.notEqual((await page.evaluate(state)).markup,original.markup,'Viewport did not change sampled geometry');
  assert.equal(await sourcePosition.textContent(),'Page: 1 / 4000 (1–25 / 100000)','Zoom altered complete source data');
  await page.locator('#source-details summary').click();await sourcePanel.waitFor({state:'detached'});
  await page.click('#reset');await settled();
  assert.equal((await page.evaluate(state)).markup,original.markup,'Reset did not restore full domain');
  await page.click('#theme');await settled();
  assert.notEqual((await page.evaluate(state)).background,original.background,'Theme did not change');
  await page.setViewportSize({width:540,height:900});
  await page.waitForFunction(()=>Number(document.querySelector('#vector').getAttribute('width'))<600);
  await settled();
  const resized=await page.evaluate(state);
  assert.equal(resized.canvasWidth,Math.round(resized.width));
  assert.equal(resized.canvasHeight,Math.round(resized.height));
  assert.equal(resized.overlays,2);
  assert.deepEqual(errors,[]);
  if(accessibility){
   const require=createRequire(import.meta.url);
   await page.addScriptTag({path:require.resolve('axe-core/axe.min.js')});
   const scans=[],theme=page.locator('#theme');
   const fixtures=[
    [1280,'line',false,false],[1280,'multi',false,false],[1280,'large-lttb',false,false],
    [540,'pie',false,false],[320,'line',false,false],[320,'multi',false,false],[320,'donut',false,false],
    [1280,'line',true,false],[320,'multi',true,false],[320,'donut',true,false],
    [1280,'line',true,true],[320,'line',false,true],[320,'donut',true,true]
   ];
   for(const [width,kind,dark,hidden] of fixtures){
    await page.setViewportSize({width,height:900});
    await page.selectOption('#kind',kind);await settled();
    // selectOption may keep an already selected chart; normalize the
    // controlled theme and visibility explicitly before measuring.
    if((await theme.getAttribute('aria-pressed'))!==String(dark))await theme.click();
    const firstLegend=page.locator('#canvas-legend button').first();
    if((await firstLegend.getAttribute('aria-pressed'))!==String(!hidden))await firstLegend.click();
    if(!(await page.locator('#source-details').evaluate(n=>n.open)))await page.locator('#source-details summary').click();
    await sourcePanel.waitFor({state:'visible'});await settled();
    const result=await page.evaluate(async()=>{
     const r=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}});
     const details=v=>({id:v.id,impact:v.impact,targets:v.nodes.map(n=>n.target)});
     const controls=[...document.querySelectorAll('button:not(.legend button),select,input')].filter(n=>n.getClientRects().length!==0);
     function rgb(value){
      const m=value.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/);
      if(!m)throw Error('Expected explicit opaque control color: '+value);
      return m.slice(1).map(Number);
     }
     function luminance(value){
      const c=rgb(value).map(v=>{const x=v/255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;});
      return .2126*c[0]+.7152*c[1]+.0722*c[2];
     }
     const ratio=(foreground,background)=>{
      const a=luminance(foreground),b=luminance(background);
      return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
     };
     const contrast=controls.map(n=>{const style=getComputedStyle(n);return ratio(style.color,style.backgroundColor);});
     // Axe may report SVG text/background contrast as incomplete.
     // Independently inspect the actual resolved solid paint colors in
     // this demo, not the library theme object or axe's decision.
     const svg=document.querySelector('#vector'),background=svg.querySelector('[data-plotjs-role="background"]');
     const paint=node=>{const style=getComputedStyle(node);return {
      color:style.fill.toLowerCase()==='currentcolor'?style.color:style.fill,
      opaque:Number(style.opacity)===1&&Number(style.fillOpacity)===1
     };};
     const bg=paint(background),text=[...svg.querySelectorAll('[data-plotjs-role="axes"] text')];
     const labels=text.map(n=>({label:n.textContent,...paint(n)}));
     const textContrast=labels.map(n=>ratio(n.color,bg.color));
     const table=document.querySelector('[data-plotjs-role="source-table"] table');
     const headerCells=[...table.tHead.rows[0].cells],headers=headerCells.filter(n=>getComputedStyle(n).display!=='none');
     const bodyRows=[...table.tBodies[0].rows];
     const columns=headers.map(n=>({name:n.textContent,scope:n.scope,tag:n.tagName}));
     // Check the visible native table structure and physical column
     // alignment even when axe cannot decide header association.
     let misaligned=0,invalidCells=0;
     for(const row of bodyRows){
      const cells=[...row.cells];
      if(cells.length!==headers.length){invalidCells++;continue;}
      for(const [i,cell] of cells.entries()){
       if(cell.tagName!=='TD'||cell.colSpan!==1||cell.rowSpan!==1)invalidCells++;
       const a=cell.getBoundingClientRect(),b=headers[i].getBoundingClientRect();
       if(Math.abs(a.left-b.left)>.5||Math.abs(a.right-b.right)>.5||a.width<=0||b.width<=0)misaligned++;
      }
     }
     return {violations:r.violations.map(details),incomplete:r.incomplete.map(details),
      controlCount:controls.length,minControlContrast:Math.min(...contrast),horizontalOverflow:document.documentElement.scrollWidth>innerWidth,
      svgLabels:{count:labels.length,minContrast:labels.length?Math.min(...textContrast):null,opaque:bg.opaque&&labels.every(n=>n.opaque)},
      sourceTable:{caption:table.caption.textContent,columns,rows:bodyRows.length,misaligned,invalidCells}};
    });
    assert.ok(result.controlCount>0&&result.minControlContrast>=4.5,'Control text contrast '+JSON.stringify({width,kind,dark,hidden,ratio:result.minControlContrast}));
    const radial=kind==='pie'||kind==='donut',labels=result.svgLabels;
    assert.ok(labels.opaque,'Expected opaque SVG text and background');
    if(radial)assert.equal(labels.count,0);
    else assert.ok(labels.count>0&&labels.minContrast>=4.5,'SVG label paint contrast '+JSON.stringify({width,kind,dark,hidden,labels}));
    const names=['ID','Label','Visibility','Source row',...(radial?['Value']:['X','Y','Size'])];
    assert.deepEqual(result.sourceTable,{caption:'Original observations',
     columns:names.map(name=>({name,scope:'col',tag:'TH'})),rows:Math.min(25,sourceExpected[kind]),misaligned:0,invalidCells:0});
    scans.push({width,kind,dark,hidden,...result});console.log('PLOTJS_A11Y '+JSON.stringify(scans.at(-1)));
   }
   assert.deepEqual(scans.flatMap(x=>x.violations),[],'Automated accessibility violations');
   assert.ok(scans.every(x=>!x.horizontalOverflow),'Unexpected page horizontal overflow');
   assert.deepEqual(errors,[]);
  }
  console.log('PLOTJS_DEMO '+JSON.stringify({browser:name,version:browser.version(),chartChoices:options.length,legendCycles:options.length,keyboardDatumCycles:options.length,keyboardViewportCycles:options.length,visualHighlightCycles:options.length,sourceTableCycles:options.length,zoom:true,reset:true,theme:true,resize:true,accessibility,errors,exact:true}));
 }else{
  await page.goto(url+'/tests/browser.html',{waitUntil:'load',timeout:120000});
  await page.waitForFunction(()=>['pass','fail'].includes(document.body.dataset.status),{},{timeout:120000});
  const result=await page.evaluate(()=>({status:document.body.dataset.status,result:document.querySelector('#result').textContent}));
  console.log(JSON.stringify({browser:name,version:browser.version(),...result,errors}));
  assert.deepEqual(errors,[]);
  assert.equal(result.status,'pass',result.result);
  // Real browser activation complements the synthetic smoke events: some
  // engines deliver a PointerEvent click with isPrimary=false even though
  // the primary pointer's preceding down/up both had isPrimary=true.
  const positions=await page.evaluate(async()=>{
   const {createChart:canvasChart}=await import('/dist/canvas.js');
   const {createChart:svgChart}=await import('/dist/svg.js');
   const {attachInteractions}=await import('/dist/interaction.js');
   const host=document.createElement('div'),logs=[],charts=[];
   Object.assign(host.style,{position:'fixed',left:'16px',top:'16px',display:'flex',gap:'16px',zIndex:'10000',background:'white'});
   document.body.append(host);
   const locations=[];
   for(const kind of ['canvas','svg']){
    const target=kind==='canvas'?document.createElement('canvas'):document.createElementNS('http://www.w3.org/2000/svg','svg');
    Object.assign(target.style,{display:'block',width:'240px',height:'160px',touchAction:'none'});
    host.append(target);
    const chart=(kind==='canvas'?canvasChart:svgChart)(target,{width:240,height:160,hitTesting:true,
     insets:{left:20,right:20,top:20,bottom:20},xAxis:{domain:[0,100]},yAxis:{domain:[0,100]},
     series:[{id:'sample',kind:'scatter',data:[{x:50,y:50}],style:{radius:10}}]});
    charts.push(chart);
    attachInteractions(chart,target,{tolerance:0}).on('select',e=>logs.push({kind,type:'selection',
     point:e.hit?.source.point,position:e.position}));
    for(const type of ['pointerup','click'])target.addEventListener(type,e=>logs.push({kind,type,button:e.button,
     trusted:e.isTrusted,primary:e.isPrimary,pointerType:e.pointerType,pointerId:e.pointerId}));
    target.addEventListener('contextmenu',e=>e.preventDefault());
    const rect=target.getBoundingClientRect();
    locations.push({kind,x:rect.left+120,y:rect.top+80,outsideX:rect.left+2,outsideY:rect.top+2});
   }
   window.pointerClickProbe={logs,cleanup(){for(const chart of charts)chart.destroy();host.remove();}};
   return locations;
  });
  const read=()=>page.evaluate(()=>window.pointerClickProbe.logs);
  async function checkClick(location,activate,pointer){
   const before=(await read()).length;
   await activate(location.x,location.y);
   await page.waitForFunction(n=>window.pointerClickProbe.logs.slice(n).some(e=>e.type==='click'),before);
   const records=(await read()).slice(before),selected=records.filter(e=>e.type==='selection');
   assert.equal(selected.length,1,location.kind+' '+pointer+' primary click '+JSON.stringify(records));
   assert.deepEqual(selected[0].point,{x:50,y:50});
   assert.ok(Math.abs(selected[0].position.x-120)<1&&Math.abs(selected[0].position.y-80)<1);
   const clicks=records.filter(e=>e.type==='click');
   assert.equal(clicks.length,1);
   assert.equal(clicks[0].trusted,true);
   assert.equal(clicks[0].button,0);
   assert.equal(clicks[0].kind,location.kind);
   console.log('PLOTJS_NATIVE_SELECTION '+JSON.stringify({browser:name,kind:location.kind,pointer,click:clicks[0],exact:true}));
  }
  try{
   for(const location of positions){
    await checkClick(location,(x,y)=>page.mouse.click(x,y),'mouse');
    const before=(await read()).filter(e=>e.type==='selection').length;
    await page.mouse.click(location.x,location.y,{button:'right'});
    await page.mouse.click(location.outsideX,location.outsideY);
    assert.equal((await read()).filter(e=>e.type==='selection').length,before,
     location.kind+' secondary or outside click unexpectedly selected');
   }
   if(name==='chromium'){
    const cdp=await page.context().newCDPSession(page);
    try{
     await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});
     for(const location of positions)await checkClick(location,async(x,y)=>{
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:0}]});
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
     },'emulated-touch');
    }finally{
     await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false});
     await cdp.detach();
    }
   }
   assert.deepEqual(errors,[]);
  }finally{await page.evaluate(()=>window.pointerClickProbe.cleanup());}
 }
}finally{
 try{await browser?.close();}finally{await new Promise(resolve=>server.close(resolve));}
}
