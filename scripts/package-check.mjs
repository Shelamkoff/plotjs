import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,writeFile,mkdir,rm,access,copyFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join,resolve,relative,sep,isAbsolute,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {verifyDeclarationExports} from './public-api-check.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const temp=await mkdtemp(join(tmpdir(),'plotjs-package-'));
const manifest=JSON.parse(await readFile(join(root,'package.json'),'utf8'));
const compiler=join(root,'node_modules/typescript/bin/tsc');
const npm=process.env.npm_execpath;
// Optional release preview: keep the exact tested tarball, never publish.
const artifactDir=process.env.PLOTJS_PACKAGE_ARTIFACT_DIR;
if(artifactDir!==undefined){
 const destination=resolve(artifactDir),rel=relative(root,destination);
 if(!isAbsolute(artifactDir)||rel===''||(!rel.startsWith('..'+sep)&&rel!=='..'&&!isAbsolute(rel))){
  await rm(temp,{recursive:true,force:true});throw Error('Artifact destination must be an absolute path outside the source checkout');
 }
 if(manifest.private!==true){await rm(temp,{recursive:true,force:true});throw Error('Private release preview requires private:true');}
}
if(!npm){await rm(temp,{recursive:true,force:true});throw Error('Use npm run test:package');}
function run(args,cwd){
 const result=spawnSync(process.execPath,args,{cwd,encoding:'utf8',maxBuffer:8*1024*1024,timeout:120000});
 if(result.error)throw result.error;
 assert.equal(result.status,0,result.stdout+'\n'+result.stderr);
 return result.stdout.trim();
}
const inventory=JSON.parse(await readFile(join(root,'scripts/public-api.json'),'utf8'));
const expected=Object.fromEntries(Object.entries(inventory).map(([name,entry])=>[name,entry.values]));
try{
 // A stale generated module would otherwise survive tsc in a dirty dist.
 // Test the production prepack clean without touching source files.
 await mkdir(join(root,'dist'),{recursive:true});
 await writeFile(join(root,'dist','obsolete-package-probe.js'),'throw Error("stale generated file");\n');
 const report=JSON.parse(run([npm,'pack','--json','--pack-destination',temp],root))[0];
 assert.equal(report.name,manifest.name);assert.equal(report.version,manifest.version);
 const paths=new Set(report.files.map(f=>f.path));
 assert.ok(!paths.has('dist/obsolete-package-probe.js'));
 for(const path of paths){
  assert.ok(path==='package.json'||path==='README.md'||path==='LICENSE'||/^(dist|src|docs)\//.test(path),'Unexpected package file '+path);
 }
 for(const entry of Object.values(manifest.exports))for(const path of Object.values(entry))assert.ok(paths.has(path.slice(2)),'Missing entry '+path);
 const consumer=join(temp,'consumer');await mkdir(consumer);
 await writeFile(join(consumer,'package.json'),JSON.stringify({name:'plotjs-package-consumer',version:'1.0.0',private:true,type:'module'}));
 run([npm,'install','--offline','--ignore-scripts','--no-audit','--no-fund','--no-package-lock',join(temp,report.filename)],consumer);
 const installed=join(consumer,'node_modules',manifest.name);
 const actual=JSON.parse(await readFile(join(installed,'package.json'),'utf8'));
 assert.deepEqual(actual.exports,manifest.exports);
 const declarations=verifyDeclarationExports(installed,actual,inventory);
 console.log('PLOTJS_PUBLIC_API '+JSON.stringify({entries:declarations,exact:true}));
 assert.equal(actual.private,true);assert.equal(actual.type,'module');
 assert.equal(Object.keys(actual.dependencies??{}).length,0);
 assert.equal(Object.keys(actual.peerDependencies??{}).length,0);
 let maps=0,localLinks=0;
 for(const path of paths){
  if(path.endsWith('.map')){
   const map=JSON.parse(await readFile(join(installed,path),'utf8'));
   for(const source of map.sources){
    const target=relative(installed,resolve(installed,dirname(path),map.sourceRoot??'',source)).split(sep).join('/');
    assert.ok(target.startsWith('src/')&&paths.has(target),'Missing source map input '+target);
    await access(join(installed,target));
   }
   maps++;
  }else if(path.endsWith('.md')){
   const md=await readFile(join(installed,path),'utf8');
   for(const match of md.matchAll(/\]\(([^\s)]+)\)/g)){
    const href=match[1];
    if(/^(?:[a-z][a-z0-9+.-]*:|#|\/)/i.test(href))continue;
    const target=relative(installed,resolve(installed,dirname(path),href.split('#')[0])).split(sep).join('/');
    assert.ok(paths.has(target),'Missing packaged documentation link '+path+' -> '+target);
    localLinks++;
   }
  }
 }
 assert.ok(maps>0&&localLinks>0);
 const runtime=`
import assert from 'node:assert/strict';
import {LinearScale,RingBuffer,createChartEngine,buildRadialScene,createHitIndex,niceLinearTicks,calendarTimeTicks,previewChartLayout,prepareViewportLayout,solveViewportZoom,solveViewportPan,solveViewportPinch} from 'plotjs';
const expected=${JSON.stringify(expected)};
for(const [path,names] of Object.entries(expected)){
 const api=await import(path);
 assert.deepEqual(Object.keys(api).sort(),[...names].sort(),path);
}
assert.equal(typeof globalThis.document,'undefined');
assert.equal(new LinearScale([0,2],[0,10]).map(1),5);
assert.deepEqual(niceLinearTicks([1.1,8.9],5),[2,4,6,8]);
assert.deepEqual(calendarTimeTicks([0,90000],4),[0,30000,60000,90000]);
const layout=previewChartLayout({width:400,height:300,series:[],xAxis:{domain:[0,100]}});
const prepared=prepareViewportLayout({width:400,height:300,series:[],xAxis:{domain:[0,100]}});
assert.deepEqual(prepared.preview([25,75]),previewChartLayout({width:400,height:300,series:[],xAxis:{domain:[0,100],viewport:[25,75]}}));
const axis=layout.navigation.x,position=(axis.range[0]+axis.range[1])/2;
assert.deepEqual(solveViewportZoom(axis,2,{position,nextRange:axis.range,previewRange:()=>axis.range}).viewport,[25,75]);
const panAxis={...axis,domain:[25,75]};
const pan=solveViewportPan(panAxis,{sourcePosition:position,targetPosition:position+(axis.range[1]-axis.range[0])/4,nextRange:axis.range,previewRange:()=>axis.range});
assert.deepEqual(pan.viewport,[12.5,62.5]);assert.ok(pan.converged);
const pinch=solveViewportPinch(panAxis,2,{sourcePosition:position,targetPosition:position+(axis.range[1]-axis.range[0])/4,nextRange:axis.range,previewRange:()=>axis.range});
assert.deepEqual(pinch.viewport,[31.25,56.25]);assert.ok(pinch.converged);
const ring=new RingBuffer(2);ring.appendMany([{x:0,y:1},{x:1,y:2},{x:2,y:3}]);
const data=ring.snapshot();assert.equal(data.at(0).x,1);
const chart=createChartEngine({width:400,height:300,hitTesting:true,series:[{id:'a',kind:'scatter',data}]},{render(){},destroy(){}});
const s=chart.getScene(),hit=chart.hitTest(s.marks[0].coordinates[0],s.marks[0].coordinates[1],0);
assert.equal(hit.source.pointIndex,0);chart.destroy();
const radial=buildRadialScene({width:400,height:300,kind:'pie',hitTesting:true,data:[{id:'r',value:1}]});
assert.equal(createHitIndex(radial).hitTest(200,150,0).source.datum.id,'r');
await assert.rejects(import('plotjs/dist/index.js'),{code:'ERR_PACKAGE_PATH_NOT_EXPORTED'});
await assert.rejects(import('plotjs/src/index.ts'),{code:'ERR_PACKAGE_PATH_NOT_EXPORTED'});
// This only verifies supported ESM exports; require interoperability varies by Node version.
console.log('installed package runtime exports and headless API passed');
`;
 await writeFile(join(consumer,'runtime.mjs'),runtime);
 console.log(run(['runtime.mjs'],consumer));
 const publicTypes=await readFile(join(root,'tests/types.test.ts'),'utf8');
 await writeFile(join(consumer,'types.test.ts'),publicTypes+`
import type {CanvasChartOptions} from 'plotjs/canvas';
import type {SvgChartOptions} from 'plotjs/svg';
import type {InteractionController,LegendOptions,ViewportNavigationOptions,DomBinding,PointerMapper} from 'plotjs/interaction';
const rasterOptions:CanvasChartOptions={cachePaths:true,pixelRatio:2};
const vectorOptions:SvgChartOptions={incremental:true};
const radialInteractive=createRadialChartEngine({...radial,hitTesting:true},{render(){},destroy(){}});
const radialBinding:InteractionController=attachInteractions(radialInteractive,canvas);
const legendOptions:LegendOptions={onToggle(){}};
mountLegend(radialInteractive,root,legendOptions);
mountChartOverlay(radialInteractive,svg,root);
const mapper:PointerMapper=(p)=>p;
const navigation:ViewportNavigationOptions={onChange(){},mapPointer:mapper};
const resized:DomBinding=observeChartSize(radialInteractive,root,()=>{});
 // @ts-expect-error internal subpath is not public
import {recordPathTransition} from 'plotjs/dist/path-transition.js';
`);
 await writeFile(join(consumer,'headless.ts'),`
import {ColumnarData,LinearScale,RingBuffer,createChartEngine,createFrameUpdater,niceLinearTicks,calendarTimeTicks,previewChartLayout,prepareViewportLayout,solveViewportZoom,solveViewportPan,solveViewportPinch} from 'plotjs';
import type {ChartSpec,FrameScheduler,Renderer,Scene} from 'plotjs';
const ring=new RingBuffer(4);ring.append({x:1,y:2});
const data:ColumnarData=ring.snapshot();
const spec:ChartSpec={width:400,height:300,series:[{id:'s',kind:'line',data}]};
const renderer:Renderer<Scene>={render(scene){scene.xScale.map(1);},destroy(){}};
const chart=createChartEngine(spec,renderer);
const scheduler:FrameScheduler={request(){return 1;},cancel(){}};
createFrameUpdater(chart,scheduler).schedule(spec);
new LinearScale([0,1],[0,2]).map(0);
const decimal:readonly number[]=niceLinearTicks([-.3,.3],7);
const utcTicks:readonly number[]=calendarTimeTicks([0,86400000],5);
const layout=previewChartLayout(spec);
prepareViewportLayout(spec).preview([0,1]);
solveViewportZoom(layout.navigation.x,2,{position:100,nextRange:layout.navigation.x.range,previewRange:()=>layout.navigation.x.range});
solveViewportPan(layout.navigation.x,{sourcePosition:100,targetPosition:120,nextRange:layout.navigation.x.range,previewRange:()=>layout.navigation.x.range});
solveViewportPinch(layout.navigation.x,2,{sourcePosition:100,targetPosition:120,nextRange:layout.navigation.x.range,previewRange:()=>layout.navigation.x.range});
`);
 const flags=['--noEmit','--strict','--noUncheckedIndexedAccess','--exactOptionalPropertyTypes','--verbatimModuleSyntax','--target','ES2022'];
 run([compiler,...flags,'--module','NodeNext','--moduleResolution','NodeNext','--lib','ES2022,DOM','types.test.ts'],consumer);
 run([compiler,...flags,'--module','ESNext','--moduleResolution','Bundler','--lib','ES2022,DOM','types.test.ts'],consumer);
 run([compiler,...flags,'--module','NodeNext','--moduleResolution','NodeNext','--lib','ES2022','headless.ts'],consumer);
 const verified={version:report.version,files:report.files.length,distFiles:[...paths].filter(p=>p.startsWith('dist/')).length,sourceFiles:[...paths].filter(p=>p.startsWith('src/')).length,docFiles:[...paths].filter(p=>p.startsWith('docs/')).length,bytes:report.size,unpackedBytes:report.unpackedSize,maps,localLinks,entryPoints:Object.keys(expected).length,runtimeExports:Object.values(expected).reduce((n,a)=>n+a.length,0),typeExports:declarations.reduce((n,a)=>n+a.types,0),typeConsumers:3,private:true,exact:true};
 console.log('PLOTJS_PACKAGE '+JSON.stringify(verified));
 if(artifactDir!==undefined){
  assert.equal(basename(report.filename),report.filename);
  const tested=join(temp,report.filename),bytes=await readFile(tested);
  const digest=algorithm=>createHash(algorithm).update(bytes).digest('hex');
  const sha256=digest('sha256');
  const integrity='sha512-'+createHash('sha512').update(bytes).digest('base64');
  assert.equal(bytes.length,report.size);
  assert.equal(integrity,report.integrity,'npm archive integrity');
  assert.equal(digest('sha1'),report.shasum,'npm archive shasum');
  // Independently rebuild from a clean dist with the same toolchain.
  const second=join(temp,'repeat');await mkdir(second);
  const repeated=JSON.parse(run([npm,'pack','--json','--pack-destination',second],root))[0];
  assert.equal(repeated.filename,report.filename);
  assert.equal(repeated.integrity,integrity,'Repeat archive integrity');
  assert.ok(bytes.equals(await readFile(join(second,repeated.filename))),'Repeated archive must be byte-identical');
  const git=spawnSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'});
  if(git.error)throw git.error;
  assert.equal(git.status,0,git.stderr);
  const commit=git.stdout.trim();assert.match(commit,/^[0-9a-f]{40}$/);
  if(process.env.GITHUB_SHA)assert.equal(commit,process.env.GITHUB_SHA);
  const metadata={...verified,package:manifest.name,filename:report.filename,commit,node:process.version,npm:run([npm,'--version'],root),typescript:run([compiler,'--version'],root),sha256,integrity,repeatByteIdentical:true};
  // mkdir without recursive mode rejects an existing destination, so
  // a previously verified artifact cannot silently be overwritten.
  await mkdir(artifactDir);
  await copyFile(tested,join(artifactDir,report.filename));
  await writeFile(join(artifactDir,'SHA256SUMS'),sha256+'  '+report.filename+'\n');
  await writeFile(join(artifactDir,'verification.json'),JSON.stringify(metadata,null,2)+'\n');
  console.log('PLOTJS_RELEASE_PREVIEW '+JSON.stringify(metadata));
 }
}finally{await rm(temp,{recursive:true,force:true});}
