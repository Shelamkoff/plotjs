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
  // A host can release a pending capture in a later pointerdown
  // listener. Some engines never emit a capture-loss event in that case.
  let pendingCaptureCases=0;
  for(const backend of ['canvas','svg'])for(const mode of ['normal','pending-release','acquired-release']){
   const point=await page.evaluate(async({backend,mode})=>{
    const api=await import('/dist/'+backend+'.js'),{attachViewportNavigation}=await import('/dist/interaction.js');
    const target=backend==='canvas'?document.createElement('canvas'):document.createElementNS('http://www.w3.org/2000/svg','svg');
    Object.assign(target.style,{position:'fixed',left:'16px',top:'16px',width:'400px',height:'300px',zIndex:'10000',touchAction:'none'});document.body.append(target);
    let spec={width:400,height:300,xAxis:{domain:[0,100],viewport:[25,75]},series:[{id:'p',kind:'line',data:[{x:0,y:0},{x:100,y:100}]}]};
    const chart=api.createChart(target,spec),first=chart.getFrame(),requests=[],events=[],releases=[];
    const binding=attachViewportNavigation(chart,target,{wheel:false,onChange(r){requests.push(r.viewport);spec={...spec,xAxis:{...spec.xAxis,viewport:r.viewport}};chart.update(spec);}});
    let id;
    function release(){const before=target.hasPointerCapture(id);target.releasePointerCapture(id);releases.push([before,target.hasPointerCapture(id)]);}
    for(const type of ['pointerdown','pointermove','pointerup','gotpointercapture','lostpointercapture'])target.addEventListener(type,event=>{
     if(type==='pointerdown'){id=event.pointerId;if(mode==='pending-release')release();}
     events.push({type,trust:event.isTrusted,prevented:event.defaultPrevented,capture:target.hasPointerCapture(event.pointerId)});
    });
    window.captureProbe={release,read(){return {requests,events,releases,domain:chart.getFrame().navigation.x.domain,sameFrame:chart.getFrame()===first};},cleanup(){binding.destroy();chart.destroy();target.remove();}};
    const plot=first.plot,r=target.getBoundingClientRect();return {x:Math.round(r.left+plot.x+plot.width/2),y:Math.round(r.top+plot.y+plot.height/2)};
   },{backend,mode});
   try{
    await page.mouse.move(point.x,point.y);await page.mouse.down();
    if(mode==='acquired-release'){await page.mouse.move(point.x,point.y+5);await page.evaluate(()=>window.captureProbe.release());}
    await page.mouse.move(point.x-40,point.y+(mode==='acquired-release'?5:0));await page.mouse.up();
    const state=await page.evaluate(()=>window.captureProbe.read()),moves=state.events.filter(e=>e.type==='pointermove');
    assert.ok(state.events.every(e=>e.trust),'Native pointer events expected');assert.ok(moves.length>=2);
    if(mode==='normal'){assert.equal(state.requests.length,1);assert.equal(moves.at(-1).prevented,true);assert.ok(state.domain[0]>25);}
    else{assert.deepEqual(state.releases,[[true,false]]);assert.equal(state.requests.length,0);assert.equal(moves.at(-1).prevented,false);assert.equal(moves.at(-1).capture,false);assert.equal(state.sameFrame,true);assert.deepEqual(state.domain,[25,75]);}
    pendingCaptureCases++;
   }finally{await page.mouse.up();await page.evaluate(()=>window.captureProbe.cleanup());}
  }
  assert.equal(pendingCaptureCases,6);assert.deepEqual(errors,[]);
  console.log('PLOTJS_NATIVE_PENDING_CAPTURE '+JSON.stringify({browser:name,cases:pendingCaptureCases,exact:true}));
  // Capture is also observable within an already acquired gesture. A
  // synchronous mapper/predictor may release it before the native loss
  // notification, so the pending move must not publish or consume input.
  let predictionCaptureCases=0;
  for(const backend of ['canvas','svg'])for(const mode of ['mapper-control','mapper-release','preview-control','preview-release','prepare-control','prepare-release','predictor-release','published-release']){
   const point=await page.evaluate(async({backend,mode})=>{
    const api=await import('/dist/'+backend+'.js'),{attachViewportNavigation}=await import('/dist/interaction.js');
    const target=backend==='canvas'?document.createElement('canvas'):document.createElementNS('http://www.w3.org/2000/svg','svg');
    Object.assign(target.style,{position:'fixed',left:'16px',top:'16px',width:'400px',height:'300px',zIndex:'10000',touchAction:'none'});document.body.append(target);
    let spec={width:400,height:300,xAxis:{domain:[0,100],viewport:[25,75]},series:[{id:'p',kind:'line',data:[{x:0,y:0},{x:100,y:100}]}]};
    const chart=api.createChart(target,spec),first=chart.getFrame(),requests=[],events=[],releases=[],calls=[];
    let id,armed=false,released=false;
    function release(stage){if(!armed||released)return;released=true;const before=target.hasPointerCapture(id);target.releasePointerCapture(id);releases.push({stage,before,after:target.hasPointerCapture(id)});}
    const options={wheel:false,onChange(r){requests.push(r.viewport);if(mode==='published-release')release('published');spec={...spec,xAxis:{...spec.xAxis,viewport:r.viewport}};chart.update(spec);}};
    if(mode.startsWith('mapper'))options.mapPointer=client=>{calls.push('mapper');if(mode==='mapper-release')release('mapper');const r=target.getBoundingClientRect();return {x:client.x-r.left,y:client.y-r.top};};
    if(mode.startsWith('preview'))options.previewPanRange=(_viewport,frame)=>{calls.push('preview');if(mode==='preview-release')release('preview');return frame.navigation.x.range;};
    if(mode.startsWith('prepare')||mode==='predictor-release')options.preparePanRange=frame=>{calls.push('prepare');if(mode==='prepare-release')release('prepare');return ()=>{calls.push('predictor');if(mode==='predictor-release')release('predictor');return frame.navigation.x.range;};};
    const binding=attachViewportNavigation(chart,target,options);
    for(const type of ['pointerdown','pointermove','pointerup','gotpointercapture','lostpointercapture'])target.addEventListener(type,event=>{
     if(type==='pointerdown')id=event.pointerId;events.push({type,trust:event.isTrusted,prevented:event.defaultPrevented,capture:target.hasPointerCapture(event.pointerId)});
    });
    window.predictionCaptureProbe={arm(){armed=true;calls.length=0;events.length=0;return target.hasPointerCapture(id);},
     read(){return {requests,events,releases,calls,domain:chart.getFrame().navigation.x.domain,sameFrame:chart.getFrame()===first};},
     cleanup(){binding.destroy();chart.destroy();target.remove();}};
    const plot=first.plot,r=target.getBoundingClientRect();return {x:Math.round(r.left+plot.x+plot.width/2),y:Math.round(r.top+plot.y+plot.height/2)};
   },{backend,mode});
   try{
    await page.mouse.move(point.x,point.y);await page.mouse.down();await page.mouse.move(point.x,point.y+5);
    assert.equal(await page.evaluate(()=>window.predictionCaptureProbe.arm()),true,'Acquired native capture expected');
    await page.mouse.move(point.x-40,point.y+5);await page.mouse.move(point.x-55,point.y+5);await page.mouse.up();
    const state=await page.evaluate(()=>window.predictionCaptureProbe.read()),moves=state.events.filter(e=>e.type==='pointermove');
    assert.ok(state.events.every(e=>e.trust),'Native pointer events expected');assert.equal(moves.length,2);
    if(mode.endsWith('-control')){assert.equal(state.requests.length,2);assert.ok(moves.every(e=>e.prevented));assert.deepEqual(state.releases,[]);}
    else if(mode==='published-release'){assert.equal(state.requests.length,1);assert.equal(moves[0].prevented,true);assert.equal(moves[1].prevented,false);}
    else{
     assert.deepEqual(state.releases,[{stage:mode.split('-')[0],before:true,after:false}]);
     assert.equal(state.requests.length,0);assert.ok(moves.every(e=>!e.prevented));assert.equal(state.sameFrame,true);assert.deepEqual(state.domain,[25,75]);
     const wanted=mode==='predictor-release'?['prepare','predictor']:[mode.split('-')[0]];assert.deepEqual(state.calls,wanted);
    }
    predictionCaptureCases++;
   }finally{await page.mouse.up();await page.evaluate(()=>window.predictionCaptureProbe.cleanup());}
  }
  assert.equal(predictionCaptureCases,16);assert.deepEqual(errors,[]);
  console.log('PLOTJS_NATIVE_PREDICTION_CAPTURE '+JSON.stringify({browser:name,cases:predictionCaptureCases,exact:true}));
  // Re-enter a previously inactive frame through genuine browser input,
  // not a programmatic focus request whose activation may be asynchronous.
  // The text input receives the native click on all supported engines; Tab
  // then focuses the real legend button, including closed shadow roots.
  let legendReactivationCases=0,legendEntryTabs=0;
  for(const backend of ['canvas','svg'])for(const radial of [false,true])for(const mode of ['light','open','closed']){
   const point=await page.evaluate(async({backend,radial,mode})=>{
    const api=await import('/dist/'+backend+'.js'),{mountLegend}=await import('/dist/interaction.js');
    const frame=document.createElement('iframe'),outside=document.createElement('button');outside.textContent='Parent control';
    Object.assign(frame.style,{position:'fixed',left:'16px',top:'16px',width:'440px',height:'340px',border:'0',zIndex:'10000',background:'white'});
    Object.assign(outside.style,{position:'fixed',left:'480px',top:'16px',zIndex:'10000'});
    // Build the controls in a loaded document. Firefox may still replace
    // an iframe's initial about:blank after the parent has taken focus.
    const loaded=new Promise(resolve=>frame.addEventListener('load',resolve,{once:true}));
    frame.srcdoc='<!doctype html><html lang="en"><title>Chart legend</title><body></body></html>';
    document.body.append(frame,outside);
    await loaded;
    const doc=frame.contentDocument,holder=doc.createElement('div');doc.body.append(holder);
    const root=mode==='light'?holder:holder.attachShadow({mode}),input=doc.createElement('input'),legendRoot=doc.createElement('div');
    input.setAttribute('aria-label','Re-enter chart');input.value='Re-enter chart';
    const target=backend==='canvas'?doc.createElement('canvas'):doc.createElementNS('http://www.w3.org/2000/svg','svg');
    Object.assign(target.style,{display:'block',width:'200px',height:'160px'});root.append(input,target,legendRoot);
    const spec={width:200,height:160,hitTesting:true,...(radial?{kind:'pie',data:[{id:'a',label:'Alpha',value:1},{id:'b',label:'Beta',value:2}]}:{series:[{kind:'scatter',id:'a',label:'Alpha',data:[{x:0,y:0},{x:1,y:1}]},{kind:'scatter',id:'b',label:'Beta',data:[{x:0,y:1}]}]})};
    const chart=(radial?api.createRadialChart:api.createChart)(target,spec),requests=[],legend=mountLegend(chart,legendRoot,{onToggle:request=>requests.push(request)});
    const active=()=>mode==='light'?doc.activeElement:root.activeElement,first=()=>legendRoot.querySelector('button');
    let clickTrusted=false,tabTrusted=false,entryTabTrusted=false;
    const state=()=>({docFocus:doc.hasFocus(),parentFrame:document.activeElement===frame,focusedInput:active()===input,focusedItem:active()===first(),outside:document.activeElement===outside,activeBody:doc.activeElement===doc.body,clickTrusted,entryTabTrusted});
    input.addEventListener('click',event=>{clickTrusted=event.isTrusted;});
    input.addEventListener('keydown',event=>{if(event.key==='Tab')tabTrusted=event.isTrusted;});
    doc.addEventListener('keydown',event=>{if(event.key==='Tab'&&event.target===doc.body&&doc.activeElement===doc.body)entryTabTrusted=event.isTrusted;},true);
    window.plotLegendReactivation={state,verify(){
      const before=state(),retiring=first();
      if(!before.docFocus||!before.parentFrame||!before.focusedItem||!clickTrusted||!tabTrusted)throw Error('Trusted legend reactivation precondition '+JSON.stringify({backend,radial,mode,before,clickTrusted,tabTrusted}));
      chart.update(spec);
      const after=state();return {before,after,clickTrusted,tabTrusted,retired:!retiring.isConnected,pressed:first().getAttribute('aria-pressed'),requests:requests.length};
    },destroy(){legend.destroy();chart.destroy();frame.remove();outside.remove();}};
    first().focus();if(!state().docFocus||!state().focusedItem)throw Error('Initial embedded legend focus fixture');
    outside.focus();if(!state().outside||state().docFocus)throw Error('Fixture did not leave embedded document');
    chart.update({...spec,width:220,height:180,hiddenIds:['a']});
    if(!state().outside||state().docFocus)throw Error('Inactive legend reclaimed native focus');
    // Sample the frame after layout in the active parent.
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const f=frame.getBoundingClientRect(),r=input.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
    if(frame.contentDocument!==doc||doc.elementFromPoint(x,y)!==(mode==='light'?input:holder)||document.elementFromPoint(f.left+x,f.top+y)!==frame)
     throw Error('Embedded input is not the native hit target '+JSON.stringify({backend,radial,mode,x,y,frame:f.toJSON(),input:r.toJSON()}));
    return {x:f.left+x,y:f.top+y};
   },{backend,radial,mode});
   try{
    await page.mouse.move(point.x,point.y);
    await page.mouse.click(point.x,point.y);
    let clicked=await page.evaluate(()=>window.plotLegendReactivation.state());
    // Some Firefox builds use the first click only to activate the frame.
    // Still require a trusted click on the actual input before testing Tab.
    if(clicked.docFocus&&clicked.parentFrame&&clicked.activeBody&&!clicked.clickTrusted){
     await page.mouse.click(point.x,point.y);
     clicked=await page.evaluate(()=>window.plotLegendReactivation.state());
    }
    assert.ok(clicked.docFocus&&clicked.parentFrame&&clicked.clickTrusted,'Native click failed to activate embedded input document '+JSON.stringify({backend,radial,mode,clicked}));
    // Firefox can leave BODY active but start sequential navigation at
    // the clicked control. If Tab already reached the legend, return to
    // the input with a trusted Shift+Tab before the forward Tab probe.
    if(!clicked.focusedInput){
     assert.ok(clicked.activeBody,'Native click focused an unexpected element '+JSON.stringify({backend,radial,mode,clicked}));
     await page.keyboard.press('Tab');
     clicked=await page.evaluate(()=>window.plotLegendReactivation.state());
     if(clicked.focusedItem&&clicked.entryTabTrusted){
      await page.keyboard.press('Shift+Tab');
      clicked=await page.evaluate(()=>window.plotLegendReactivation.state());
     }
     assert.ok(clicked.docFocus&&clicked.parentFrame&&clicked.focusedInput&&clicked.entryTabTrusted,'Native entry Tab did not focus the intended input '+JSON.stringify({backend,radial,mode,clicked}));
     legendEntryTabs++;
    }
    await page.keyboard.press('Tab');
    const receipt=await page.evaluate(()=>window.plotLegendReactivation.verify());
    assert.ok(receipt.after.docFocus&&receipt.after.parentFrame&&receipt.after.focusedItem&&receipt.retired&&receipt.pressed==='true'&&receipt.requests===0,'Embedded legend failed actual same-ID restoration '+JSON.stringify({backend,radial,mode,receipt}));
    legendReactivationCases++;
   }finally{await page.evaluate(()=>{window.plotLegendReactivation.destroy();delete window.plotLegendReactivation;});}
  }
  assert.equal(legendReactivationCases,12);
  console.log('PLOTJS_NATIVE_LEGEND_REACTIVATION '+JSON.stringify({browser:name,version:browser.version(),cases:legendReactivationCases,trustedClicks:legendReactivationCases,trustedTabs:legendReactivationCases,entryTabs:legendEntryTabs,exact:true}));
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
  // A default tooltip displays the exact original numeric values, including
  // the sign of zero, under genuine browser pointer movement.
  let signedZeroCases=0;
  for(const kind of ['canvas','svg'])for(const orientation of ['vertical','horizontal'])for(const storage of ['rows','columns']){
   const location=await page.evaluate(async({kind,orientation,storage})=>{
    const {createChart}=await import('/dist/'+kind+'.js'),{ColumnarData}=await import('/dist/index.js'),{mountChartOverlay}=await import('/dist/interaction.js');
    const root=document.createElement('div'),target=kind==='canvas'?document.createElement('canvas'):document.createElementNS('http://www.w3.org/2000/svg','svg');
    Object.assign(root.style,{position:'fixed',left:'16px',top:'16px',width:'400px',height:'280px',zIndex:'10000'});target.style.display='block';root.append(target);document.body.append(root);
    const rows=[{x:-0,y:-0,size:-0},{x:0,y:-1,size:0},{x:1.25,y:1.5},{x:-1.5,y:1.25,size:8.25}];
    const data=storage==='rows'?rows:new ColumnarData({x:Float64Array.from(rows.map(p=>p.x)),y:Float64Array.from(rows.map(p=>p.y)),size:Float64Array.from(rows.map(p=>p.size??NaN))});
    const chart=createChart(target,{width:400,height:280,hitTesting:true,orientation,xAxis:{domain:[-2,2]},yAxis:{domain:[-2,2]},series:[{kind:'scatter',id:'s',data,style:{radius:5}}]});
    let last, trusted=false,binding;
    function install(options){binding=mountChartOverlay(chart,target,root,options);binding.on('move',event=>last=event);}
    target.addEventListener('pointermove',event=>trusted=event.isTrusted);install({});
    const box=target.getBoundingClientRect(),points=rows.map((_,i)=>{const {x,y}=chart.getHitTargetAt(i).geometry;return {x:box.x+x,y:box.y+y}});
    window.signedZeroTooltipProbe={read(){const tip=root.querySelector('[data-plotjs-role=overlay]').lastElementChild,source=last?.hit?.source;return {text:tip.textContent,hidden:tip.hidden,trusted,row:source?.pointIndex,negative:source?[Object.is(source.point.x,-0),Object.is(source.point.y,-0),Object.is(source.point.size,-0)]:null}},custom(){binding.destroy();last=undefined;trusted=false;install({formatTooltip:hit=>String(hit.source.point.x)})},cleanup(){binding.destroy();chart.destroy();root.remove()}};
    return {points,outside:{x:box.right+20,y:box.bottom+20}};
   },{kind,orientation,storage});
   const expected=['s\nx: -0\ny: -0\nsize: -0','s\nx: 0\ny: -1\nsize: 0','s\nx: 1.25\ny: 1.5','s\nx: -1.5\ny: 1.25\nsize: 8.25'];
   try{
    await page.mouse.move(location.outside.x,location.outside.y);
    for(let i=0;i<location.points.length;i++){const point=location.points[i];await page.mouse.move(point.x,point.y);const state=await page.evaluate(()=>window.signedZeroTooltipProbe.read());assert.deepEqual(state,{text:expected[i],hidden:false,trusted:true,row:i,negative:i===0?[true,true,true]:[false,false,false]},kind+'/'+orientation+'/'+storage+'/'+i+' signed source tooltip');signedZeroCases++}
    await page.mouse.move(location.outside.x,location.outside.y);await page.evaluate(()=>window.signedZeroTooltipProbe.custom());await page.mouse.move(location.points[0].x,location.points[0].y);
    assert.deepEqual(await page.evaluate(()=>window.signedZeroTooltipProbe.read()),{text:'0',hidden:false,trusted:true,row:0,negative:[true,true,true]},'Custom formatter retains its own zero representation');
   }finally{await page.evaluate(()=>window.signedZeroTooltipProbe.cleanup())}
  }
  console.log('PLOTJS_NATIVE_SIGNED_ZERO_TOOLTIP '+JSON.stringify({browser:name,cases:signedZeroCases,exact:true}));
  // Tooltip text that fits the aligned chart must stay inside it, even
  // when neither side of the pointer has enough vertical space. Actual
  // trusted pointer movement exercises both renderer adapters.
  let fitCases=0,clampCases=0,oversizedCases=0;
  for(const kind of ['canvas','svg'])for(const [width,height] of [[160,100],[240,140],[320,180],[500,240]])for(const custom of [false,true])for(const direction of ['ltr','rtl']){
   const location=await page.evaluate(async({kind,width,height,custom,direction})=>{
    const {createChart}=await import('/dist/'+kind+'.js');
    const {mountChartOverlay}=await import('/dist/interaction.js');
    const root=document.createElement('div'),target=kind==='canvas'?document.createElement('canvas'):document.createElementNS('http://www.w3.org/2000/svg','svg');
    Object.assign(root.style,{position:'fixed',left:'16px',top:'16px',width:width+'px',height:height+'px',zIndex:'10000',direction});
    target.style.display='block';root.append(target);document.body.append(root);
    const data=[.2,.5,.8].flatMap(x=>[.2,.45,.5,.55,.8].map(y=>({x,y:1-y})));
    const spec={width,height,hitTesting:true,insets:{top:0,bottom:0,left:0,right:0},xAxis:{domain:[0,1]},yAxis:{domain:[0,1]},series:[{kind:'scatter',id:'s',data}]};
    const chart=createChart(target,spec),frame=chart.getFrame();
    let content='First line\nSecond line\nThird line\nFourth line\nFifth line',last,updates=0,trusted=false,reads=0;
    const binding=mountChartOverlay(chart,target,root,custom?{formatTooltip:()=>content}:{});
    binding.on('move',event=>last=event);chart.on('update',()=>updates++);
    target.addEventListener('pointermove',event=>trusted=event.isTrusted);
    const overlay=root.querySelector('[data-plotjs-role="overlay"]'),tip=overlay.lastElementChild;
    const reference=tip.cloneNode(false);
    Object.assign(reference.style,{position:'absolute',visibility:'hidden',pointerEvents:'none',marginLeft:'0',transform:'none'});
    root.append(reference);
    // Detect extra synchronous layout reads in pointer handling. The
    // pointer mapper is still allowed to measure the chart target.
    for(const node of [root,overlay,tip]){
     const rect=node.getBoundingClientRect.bind(node);
     node.getBoundingClientRect=()=>{reads++;return rect();};
     for(const name of ['clientWidth','clientHeight','offsetWidth','offsetHeight','scrollWidth','scrollHeight']){
      const proto=name.startsWith('offset')?HTMLElement.prototype:Element.prototype;
      const getter=Object.getOwnPropertyDescriptor(proto,name).get;
      Object.defineProperty(node,name,{get(){reads++;return getter.call(this);}});
     }
    }
    const read=()=>{
     const nativeRect=node=>Element.prototype.getBoundingClientRect.call(node),r=nativeRect(root),t=nativeRect(tip);
     reference.textContent=tip.textContent;reference.hidden=tip.hidden;
     const x=(last?.position.x??0)/r.width*100,y=(last?.position.y??0)/r.height*100;
     // Independently use the original absolute placement, including the
     // native transform's device-pixel rounding, as horizontal oracle.
     Object.assign(reference.style,{left:x+'%',top:y+'%',transform:`translate(${x>50?'calc(-100% - 8px)':'8px'}, ${y>50?'calc(-100% - 8px)':'8px'})`});
     const baseline=nativeRect(reference),[vertical,horizontal]=overlay.children;
     const v=nativeRect(vertical),h=nativeRect(horizontal);
     return {crosshair:{vertical:{hidden:vertical.hidden,x:v.left-r.left,y:v.top-r.top,height:v.height},horizontal:{hidden:horizontal.hidden,x:h.left-r.left,y:h.top-r.top,width:h.width}},nodes:overlay.children.length,baseline:{x:baseline.left,width:baseline.width,height:baseline.height},pixelRatio:devicePixelRatio,hidden:tip.hidden,text:tip.textContent,root:{x:r.left,y:r.top,width:r.width,height:r.height},
      tip:{x:t.left,y:t.top,width:t.width,height:t.height},position:last?.position,hit:last?.hit?.source.point,
      trusted,updates,reads,sameFrame:chart.getFrame()===frame};
    };
    window.tooltipFitProbe={read,resize(){const next={...spec,width:width+40,height:height+40};
     Object.assign(root.style,{width:next.width+'px',height:next.height+'px'});content='Changed formatter\nNewest value';chart.update(next);
     const scene=chart.getScene();return {x:16+scene.xScale.map(.5),y:16+scene.yScale.map(.5)};},
     cleanup(){chart.destroy();root.remove();}};
    const scene=chart.getScene();return {points:data.map(p=>({x:16+scene.xScale.map(p.x),y:16+scene.yScale.map(p.y)})),outside:{x:1100,y:900}};
   },{kind,width,height,custom,direction});
   const read=()=>page.evaluate(()=>window.tooltipFitProbe.read());
   function verifyFit(state){
    const {root,tip,position}=state;
    assert.ok(state.trusted&&!state.hidden&&state.hit&&state.text,'Current tooltip under trusted pointer '+JSON.stringify(state));
    assert.equal(state.reads,0,'Tooltip pointer handler forced a layout read');
    assert.equal(state.nodes,3,'Overlay retains exactly its existing three children');
    const {vertical,horizontal}=state.crosshair;
    assert.ok(!vertical.hidden&&!horizontal.hidden&&Math.abs(vertical.x-position.x)<.25&&Math.abs(vertical.y)<.25&&Math.abs(vertical.height-root.height)<.25&&Math.abs(horizontal.x)<.25&&Math.abs(horizontal.y-position.y)<.25&&Math.abs(horizontal.width-root.width)<.25,'Preserve logical crosshair position and extent '+JSON.stringify(state.crosshair));
    assert.ok(Math.abs(tip.width-state.baseline.width)<.25&&Math.abs(tip.height-state.baseline.height)<.25,'Preserve intrinsic sizing compared with native absolute positioning '+JSON.stringify(state));
    const x=position.x>root.width/2?position.x-tip.width-8:position.x+8;
    assert.ok(Math.abs(tip.x-state.baseline.x)<.05,'Preserve native absolute horizontal anchoring '+JSON.stringify(state));
    // WebKit can round transformed positions to a device pixel. Keep
    // the analytic bound as a separate check, not a replacement for the
    // strict comparison against the native prior layout above.
    assert.ok(Math.abs(tip.x-root.x-x)<=1/state.pixelRatio,'Preserve horizontal pointer-side gap '+JSON.stringify(state));
    if(tip.height>root.height){oversizedCases++;return;}
    const preferred=position.y>root.height/2?position.y-tip.height-8:position.y+8;
    const expected=Math.max(0,Math.min(root.height-tip.height,preferred));
    if(Math.abs(expected-preferred)>.25)clampCases++;
    assert.ok(Math.abs(tip.y-root.y-expected)<.25,'Tooltip fits aligned chart vertically '+JSON.stringify({kind,width,height,custom,direction,state,expected}));
    fitCases++;
   }
   try{
    await page.mouse.move(location.outside.x,location.outside.y);
    for(const point of location.points){await page.mouse.move(point.x,point.y);const state=await read();verifyFit(state);assert.equal(state.updates,0);assert.equal(state.sameFrame,true);}
    // Repeated same-content moves reuse layout without measuring the
    // tooltip or root; chart update retires the preceding observation.
    const last=location.points.at(-1);await page.mouse.move(last.x-1,last.y);
    verifyFit(await read());
    const next=await page.evaluate(()=>window.tooltipFitProbe.resize());const cleared=await read();
    assert.equal(cleared.hidden,true);assert.equal(cleared.text,'');assert.equal(cleared.updates,1);
    await page.mouse.move(next.x,next.y);const fresh=await read();verifyFit(fresh);
    if(custom)assert.equal(fresh.text,'Changed formatter\nNewest value');
    await page.mouse.move(location.outside.x,location.outside.y);assert.equal((await read()).hidden,true);
   }finally{await page.evaluate(()=>window.tooltipFitProbe.cleanup());}
  }
  assert.ok(fitCases>100&&clampCases>0&&oversizedCases>0,'Expected fitting/default/clamped/oversized controls');
  assert.deepEqual(errors,[]);
  console.log('PLOTJS_NATIVE_TOOLTIP_FIT '+JSON.stringify({browser:name,fitCases,clampCases,oversizedCases,exact:true}));
 }
}finally{
 try{await browser?.close();}finally{await new Promise(resolve=>server.close(resolve));}
}
