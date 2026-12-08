import { createChartEngine, createRadialChartEngine, createRegistry, buildScene, buildRadialScene } from 'plotjs';
import type { ChartSpec, RadialChartSpec, SeriesDefinition, RenderScene } from 'plotjs';
import { createChart as canvasChart, createRadialChart as canvasRadial } from 'plotjs/canvas';
import { createChart as svgChart, createRadialChart as svgRadial } from 'plotjs/svg';

declare const canvas: HTMLCanvasElement;
declare const svg: SVGSVGElement;
const cart: ChartSpec = { width: 400, height: 300, series: [{ id: 'a', kind: 'bubble', data: [{ x: 1, y: 2, size: 3 }] }] };
const radial: RadialChartSpec = { width: 400, height: 300, kind: 'donut', innerRadiusRatio: .5, data: [{ id: 'a', value: 3 }] };
const extension: SeriesDefinition = { measure: () => ({ yPadding: 8 }), build: () => [{ type: 'circles', coordinates: new Float64Array([1, 2, 3]), color: '#123456' }] };
const registry = createRegistry().register('custom', extension);
const scene = buildScene(cart, registry);
scene.xScale.map(1);
const ring = buildRadialScene(radial);
ring.slices[0]?.value;
// @ts-expect-error radial scenes have no Cartesian axes
ring.xScale;
// @ts-expect-error pie must not accept an inner radius
buildRadialScene({ ...radial, kind: 'pie', innerRadiusRatio: .6 });
for (const chart of [canvasChart(canvas, cart), svgChart(svg, cart), createChartEngine(cart, { render(s) { s.xScale.map(1); }, destroy() {} })]) {
  chart.getScene().yTicks;
  chart.update(cart);
  // @ts-expect-error distinct coordinate-system update contracts
  chart.update(radial);
}
for (const chart of [canvasRadial(canvas, radial), svgRadial(svg, radial), createRadialChartEngine(radial, { render(s) { s.slices; }, destroy() {} })]) {
  chart.getScene().slices;
  chart.update(radial);
  // @ts-expect-error distinct coordinate-system update contracts
  chart.update(cart);
}
function inspect(s: RenderScene) { if (s.coordinateSystem === 'radial') return s.slices; return s.xTicks; }
inspect(scene); inspect(ring);

const multi: ChartSpec = { ...cart, yAxes: [{id:'secondary',scale:'log',offset:10}], series:[{id:'s',kind:'line',yAxis:'secondary',data:[{x:0,y:10}]}] };
buildScene(multi).valueAxes[0]?.scale.map(1);
// @ts-expect-error a secondary value axis is numeric only
buildScene({ ...cart, yAxes:[{id:'bad',scale:'category'}] });
// @ts-expect-error axis references are string IDs
buildScene({ ...cart, series:[{id:'s',kind:'line',yAxis:1,data:[]}] });

const pickable = createChartEngine({...cart,hitTesting:true},{render(){},destroy(){}});
const picked = pickable.hitTest(20,30);
if(picked?.source.kind==='cartesian') picked.source.point.y;
// @ts-expect-error data snapshots are immutable
if(picked?.source.kind==='cartesian') picked.source.point.y=12;

import {attachInteractions,mountLegend,mountChartOverlay} from 'plotjs/interaction';
declare const root:HTMLElement;
const off=pickable.on('update',event=>event.frame.legend[0]?.label);off();
// @ts-expect-error unknown lifecycle event
pickable.on('hover',()=>{});
const binding=attachInteractions(pickable,canvas);
binding.on('select',e=>e.hit?.source);
// @ts-expect-error select events do not have a leave reason
binding.on('select',e=>e.reason);
mountChartOverlay(pickable,canvas,root,{formatTooltip:h=>String(h.distance)});
mountLegend(pickable,root);


import {zoomViewport,panViewport} from 'plotjs';
import {attachViewportNavigation,observeChartSize} from 'plotjs/interaction';
const windowSpec: ChartSpec={...cart,xAxis:{viewport:[1,2]},yAxes:[{id:'alt',viewport:[3,4]}]};
const axisView=buildScene(windowSpec).navigation.x;
zoomViewport(axisView,2,.25);panViewport(axisView,.5);
// @ts-expect-error immutable domain pair
axisView.domain[0]=0;
attachViewportNavigation(pickable,canvas,{onChange:({viewport})=>pickable.update({...cart,xAxis:{viewport}})});
observeChartSize(pickable,root,size=>pickable.update({...cart,...size}));
// @ts-expect-error a numeric viewport requires two numbers
buildScene({...cart,xAxis:{viewport:[1,'a']}});


import {setItemVisibility} from 'plotjs';
const hiddenCart:ChartSpec=setItemVisibility(cart,'a',false);
mountLegend(pickable,root,{onToggle:request=>pickable.update(setItemVisibility(hiddenCart,request.id,request.visible))});
// @ts-expect-error visibility is a boolean, not a string
setItemVisibility(cart,'a','hidden');

import {replaceSeriesData,appendSeriesData} from 'plotjs';
const replaced:ChartSpec=replaceSeriesData(cart,'a',[{x:3,y:null}]);
pickable.update(appendSeriesData(replaced,'a',[{x:4,y:5}],{maxPoints:100}));
// @ts-expect-error data must contain numeric x values
appendSeriesData(cart,'a',[{x:'a',y:1}]);
// @ts-expect-error rolling limit must be numeric
appendSeriesData(cart,'a',[],{maxPoints:'100'});

import {ColumnarData,pointAt} from 'plotjs';
import type {SeriesData} from 'plotjs';
const columnar:SeriesData=new ColumnarData({x:Float64Array.of(1),y:Float64Array.of(NaN)});
const point=pointAt(columnar,0);if(point)point.y;
const columnSpec=replaceSeriesData(cart,'a',columnar);
pickable.update(appendSeriesData(columnSpec,'a',columnar));
// @ts-expect-error no implicit float32 precision reduction
new ColumnarData({x:new Float32Array(1),y:new Float64Array(1)});
// @ts-expect-error backing storage is not exposed
columnar.x.fill(0);

import {sampleIndices} from 'plotjs';
import type {SamplingOptions} from 'plotjs';
const sampling:SamplingOptions={algorithm:'lttb',maxPointsPerSegment:100};
const sampled:Uint32Array=sampleIndices(columnar,sampling);
buildScene({...cart,series:[{id:'sampled',kind:'line',data:columnar,sampling}]});
// @ts-expect-error sampling method is a closed union
sampleIndices(columnar,{algorithm:'mean',maxPointsPerSegment:100});

buildScene({...cart,series:[{id:'culled',kind:'step-line',data:columnar,viewportCulling:true}]});
// @ts-expect-error culling is a boolean opt-in
buildScene({...cart,series:[{id:'bad',kind:'line',data:columnar,viewportCulling:'yes'}]});

import {createFrameUpdater} from 'plotjs';
import type {FrameScheduler} from 'plotjs';
declare const scheduler:FrameScheduler;
const scheduled=createFrameUpdater(pickable,scheduler);
scheduled.schedule(cart);scheduled.flush();scheduled.cancel();scheduled.destroy();
// @ts-expect-error a Cartesian updater accepts only Cartesian specifications
scheduled.schedule(radial);
const radialScheduled=createFrameUpdater(createRadialChartEngine(radial,{render(){},destroy(){}}),scheduler);
radialScheduled.schedule(radial);
// @ts-expect-error a radial updater cannot accept a Cartesian specification
radialScheduled.schedule(cart);

canvasChart(canvas,cart,{cachePaths:true});
canvasChart(canvas,cart,{rasterRevision:()=>0});
canvasChart(canvas,cart,{cachePaths:true,rasterRevision:()=>undefined});
canvasChart(canvas,cart,{cacheRasterPrefix:true,rasterRevision:()=>0});
// @ts-expect-error prefix cache option is boolean
canvasChart(canvas,cart,{cacheRasterPrefix:'true',rasterRevision:()=>0});
// @ts-expect-error radial factory does not support a prefix cache
canvasRadial(canvas,radial,{cacheRasterPrefix:true});
// @ts-expect-error a raster revision is a synchronous primitive token or undefined
canvasChart(canvas,cart,{rasterRevision:async()=>0});
// @ts-expect-error arbitrary objects cannot become retained revision tokens
canvasChart(canvas,cart,{rasterRevision:()=>({})});
// @ts-expect-error the opt-in is a callback, not a boolean
canvasChart(canvas,cart,{rasterRevision:true});
// @ts-expect-error radial factories do not support raster reuse
canvasRadial(canvas,radial,{rasterRevision:()=>0});
canvasRadial(canvas,radial,{cachePaths:true});
svgChart(svg,cart,{incremental:true});
svgRadial(svg,radial,{incremental:true});
// @ts-expect-error renderer cache option is a boolean
canvasChart(canvas,cart,{cachePaths:'true'});
// @ts-expect-error retained DOM option is a boolean
svgChart(svg,cart,{incremental:1});

import {RingBuffer} from 'plotjs';
const streamingRing=new RingBuffer(100);
const segmentedRing=new RingBuffer(100,{snapshotStorage:'segmented'});
const segmentedSnapshot:ColumnarData=segmentedRing.snapshot();
replaceSeriesData(cart,'a',segmentedSnapshot);
// @ts-expect-error unknown storage representation
new RingBuffer(100,{snapshotStorage:'chunked'});
streamingRing.append({x:1,y:null});streamingRing.appendMany(columnar);streamingRing.appendMany([{x:2,y:3}]);
const retained:ColumnarData=streamingRing.snapshot();
const retainedSpec=replaceSeriesData(cart,'a',retained);pickable.update(retainedSpec);
streamingRing.at(0)?.y;streamingRing.clear();
// @ts-expect-error a mutable ingestion buffer is not SeriesData
replaceSeriesData(cart,'a',streamingRing);
// @ts-expect-error immutable capacity
streamingRing.capacity=200;
// @ts-expect-error invalid point
streamingRing.append({x:1,y:'2'});

scheduled.scheduleLazy(()=>retainedSpec);
radialScheduled.scheduleLazy(()=>radial);
// @ts-expect-error a lazy Cartesian factory must return a Cartesian spec
scheduled.scheduleLazy(()=>radial);
// @ts-expect-error a lazy factory is synchronous
scheduled.scheduleLazy(async()=>cart);


import type {Chart,InspectableChart,HitTarget} from 'plotjs';
const inspection:InspectableChart=pickable;
const oldChartContract:Chart=inspection;
const datum:HitTarget|undefined=inspection.getHitTargetAt(0);
inspection.getHitTargetCount();
canvasChart(canvas,cart).getHitTargetAt(1);
svgRadial(svg,radial).getHitTargetCount();
// @ts-expect-error indexed access uses a numeric ordinal
inspection.getHitTargetAt('1');
// @ts-expect-error immutable original hit source
if(datum?.source.kind==='cartesian')datum.source.point.x=0;
// @ts-expect-error existing structural Chart contract has not been extended
oldChartContract.getHitTargetCount();

import {mountDatumNavigator} from 'plotjs/interaction';
import type {DatumNavigator,DatumInspectionChart,DatumNavigatorOptions} from 'plotjs/interaction';
const inspectable:DatumInspectionChart=inspection;
const datumOptions:DatumNavigatorOptions={labels:{title:'Measurements',next:'Next point'}};
const navigator:DatumNavigator=mountDatumNavigator(inspectable,root,datumOptions);
navigator.goTo(2);navigator.getIndex();navigator.destroy();
mountDatumNavigator(svgRadial(svg,radial),root);
// @ts-expect-error a generic structural Chart lacks indexed inspection
mountDatumNavigator(oldChartContract,root);
// @ts-expect-error label values are strings
mountDatumNavigator(inspectable,root,{labels:{next:1}});


import {mountDatumHighlight} from 'plotjs/interaction';
import type {ObservableDatumNavigator,DatumSelection,DatumHighlight,DatumSelectionSource} from 'plotjs/interaction';
const observable:ObservableDatumNavigator=mountDatumNavigator(inspectable,root);
const selectionSource:DatumSelectionSource=observable;
const highlight:DatumHighlight=mountDatumHighlight(selectionSource,root);
const currentDatum:DatumSelection|undefined=observable.getSelection();
observable.on('change',()=>observable.getSelection());
observable.on('destroy',()=>{});
highlight.destroy();
// @ts-expect-error a basic structural navigator is not observable
mountDatumHighlight(navigator,root);
// @ts-expect-error unknown navigator event
observable.on('select',()=>{});
// @ts-expect-error immutable selection
if(currentDatum)currentDatum.index=2;

import {createSourceData,sourceCsv} from 'plotjs';
import type {SourceData,SourceRow,SourceCsvOptions} from 'plotjs';
const fullSource:SourceData=createSourceData(cart);
const fullRadialSource:SourceData=createSourceData(radial);
const sourceRow:SourceRow|undefined=fullSource.at(0);
const csvOptions:SourceCsvOptions={rowsPerChunk:128,formulaProtection:true};
for(const chunk of sourceCsv(fullRadialSource,csvOptions)){const text:string=chunk;}
// @ts-expect-error immutable source metadata
if(sourceRow)sourceRow.index=2;
// @ts-expect-error only numeric ordinals
fullSource.at('1');
// @ts-expect-error invalid CSV option
sourceCsv(fullSource,{formulaProtection:'yes'});

import {mountSourceTable} from 'plotjs/interaction';
import type {SourceTable,SourceTableOptions} from 'plotjs/interaction';
const sourceTableOptions:SourceTableOptions={pageSize:50,labels:{title:'All observations'}};
const sourceTable:SourceTable=mountSourceTable(fullSource,root,sourceTableOptions);
sourceTable.goToPage(1);sourceTable.update(fullRadialSource);sourceTable.getPage();sourceTable.destroy();
// @ts-expect-error a chart is not a source snapshot
mountSourceTable(pickable,root);
// @ts-expect-error numeric page size
mountSourceTable(fullSource,root,{pageSize:'25'});

import {niceLinearTicks} from 'plotjs';
const decimalTicks:readonly number[]=niceLinearTicks([-.3,.3],7);
buildScene({...cart,xAxis:{tickMode:'nice'},yAxes:[{id:'decimal',tickMode:'nice'}]});
// @ts-expect-error tick mode is a closed union
buildScene({...cart,xAxis:{tickMode:'auto'}});
// @ts-expect-error tick values are read-only
decimalTicks.push(1);

import {calendarTimeTicks} from 'plotjs';
const utcCalendarTicks:readonly number[]=calendarTimeTicks([0,86400000],5);
buildScene({...cart,xAxis:{scale:'time',tickMode:'calendar'},yAxes:[{id:'timestamp',scale:'time',tickMode:'calendar'}]});
// @ts-expect-error timestamps must be numeric
calendarTimeTicks(['2024-01-01','2024-02-01']);
// @ts-expect-error tick values are read-only
utcCalendarTicks.push(1);

import type {AxisLabelLayoutOptions,AxisLabelMeasurer,AxisLabelMetrics} from 'plotjs';
import {createCanvasTextMeasurer} from 'plotjs/canvas';
declare const measurementContext:CanvasRenderingContext2D;
const textMeasurer:AxisLabelMeasurer=createCanvasTextMeasurer(measurementContext);
const axisLabelOptions:AxisLabelLayoutOptions={measure:textMeasurer,minGap:6};
const measuredScene=buildScene({...cart,axisLabelLayout:axisLabelOptions});
const labelIsVisible:boolean|undefined=measuredScene.xTicks[0]?.labelVisible;
const textMetrics:AxisLabelMetrics=textMeasurer('Hello','12px monospace');
// @ts-expect-error metrics are read-only
textMetrics.width=1;
// @ts-expect-error minimum gap is numeric
buildScene({...cart,axisLabelLayout:{measure:textMeasurer,minGap:'6'}});
// @ts-expect-error measurer must return numeric dimensions
buildScene({...cart,axisLabelLayout:{measure:()=>({width:'10',height:12})}});

const automaticInsetOptions:AxisLabelLayoutOptions={measure:textMeasurer,autoInsets:true,minGap:6};
buildScene({...cart,axisLabelLayout:automaticInsetOptions});
// @ts-expect-error automatic inset option must be boolean
buildScene({...cart,axisLabelLayout:{measure:textMeasurer,autoInsets:'yes'}});

const automaticAxisOptions:AxisLabelLayoutOptions={measure:textMeasurer,autoInsets:true,autoAxisSpacing:true,avoidCornerCollisions:true};
buildScene({...cart,axisLabelLayout:automaticAxisOptions});
// @ts-expect-error axis spacing flag is boolean
buildScene({...cart,axisLabelLayout:{measure:textMeasurer,autoAxisSpacing:'yes'}});
// @ts-expect-error corner collision flag is boolean
buildScene({...cart,axisLabelLayout:{measure:textMeasurer,avoidCornerCollisions:1}});

import {previewChartLayout,solveViewportZoom} from 'plotjs';
import type {ChartLayoutPreview,ViewportZoomOptions,ViewportZoomResult} from 'plotjs';
const layoutPreview:ChartLayoutPreview=previewChartLayout(cart);
const zoomOptions:ViewportZoomOptions={position:100,nextRange:layoutPreview.navigation.x.range,previewRange:viewport=>previewChartLayout({...cart,xAxis:{viewport}}).navigation.x.range};
const solvedZoom:ViewportZoomResult|undefined=solveViewportZoom(layoutPreview.navigation.x,2,zoomOptions);
attachViewportNavigation(pickable,canvas,{previewZoomRange:zoomOptions.previewRange,onChange:request=>request.zoom?.pixelError});
// @ts-expect-error a layout preview has no built geometry
layoutPreview.marks;
// @ts-expect-error preview must be synchronous
attachViewportNavigation(pickable,canvas,{previewZoomRange:async()=>[0,100],onChange(){}});
// @ts-expect-error preview has a numeric pair, not a scalar
solveViewportZoom(layoutPreview.navigation.x,2,{...zoomOptions,previewRange:()=>123});

import {prepareViewportLayout} from 'plotjs';
import type {PreparedViewportLayout} from 'plotjs';
const preparedViewport:PreparedViewportLayout=prepareViewportLayout(cart);
preparedViewport.preview([0,1]);
attachViewportNavigation(pickable,canvas,{prepareZoomRange:()=>{const p=prepareViewportLayout(cart);return v=>p.preview(v).navigation.x.range;},onChange(){}});
// @ts-expect-error a prepared viewport requires an explicit numeric pair
preparedViewport.preview();
// @ts-expect-error factory must be synchronous
attachViewportNavigation(pickable,canvas,{prepareZoomRange:async()=>()=>[0,100],onChange(){}});

import {solveViewportPan} from 'plotjs';
import type {ViewportPanOptions,ViewportPanResult} from 'plotjs';
const panOptions:ViewportPanOptions={sourcePosition:100,targetPosition:140,nextRange:layoutPreview.navigation.x.range,previewRange:v=>preparedViewport.preview(v).navigation.x.range};
const solvedPan:ViewportPanResult|undefined=solveViewportPan(layoutPreview.navigation.x,panOptions);
attachViewportNavigation(pickable,canvas,{preparePanRange:()=>{const p=prepareViewportLayout(cart);return v=>p.preview(v).navigation.x.range;},onChange:r=>r.pan?.pixelError});
attachViewportNavigation(pickable,canvas,{previewPanRange:panOptions.previewRange,onChange(){}});
// @ts-expect-error pan positions are numeric
solveViewportPan(layoutPreview.navigation.x,{...panOptions,targetPosition:'100'});
// @ts-expect-error pan factory must be synchronous
attachViewportNavigation(pickable,canvas,{preparePanRange:async()=>()=>[0,100],onChange(){}});

import type {AxisLabelPlacement} from 'plotjs';
const rotatedSpec={...cart,xAxis:{labelRotation:-45},yAxes:[{id:'angle',labelRotation:90}],axisLabelLayout:automaticInsetOptions};
const rotatedPlacement:AxisLabelPlacement|undefined=buildScene(rotatedSpec).xTicks[0]?.labelPlacement;
// @ts-expect-error rotation is numeric
buildScene({...cart,xAxis:{labelRotation:'45'}});
// @ts-expect-error committed placements are immutable
if(rotatedPlacement)rotatedPlacement.rotation=0;

const limitedLabelSpec={...cart,xAxis:{labelMaxWidth:80,labelRotation:-30},yAxes:[{id:'limited',labelMaxWidth:40}],axisLabelLayout:automaticInsetOptions};
const displayText:string|undefined=buildScene(limitedLabelSpec).xTicks[0]?.displayLabel;
// @ts-expect-error width cap is numeric
buildScene({...cart,xAxis:{labelMaxWidth:'80'}});
// @ts-expect-error committed display label is immutable
if(measuredScene.xTicks[0])measuredScene.xTicks[0].displayLabel='new';

const adaptiveLabelSpec={...cart,xAxis:{labelRotation:'auto' as const,labelMaxWidth:'auto' as const},yAxes:[{id:'adaptive',labelRotation:'auto' as const,labelMaxWidth:'auto' as const}],axisLabelLayout:automaticInsetOptions};
buildScene(adaptiveLabelSpec);
// @ts-expect-error only auto or finite numeric rotation is supported
buildScene({...cart,xAxis:{labelRotation:'automatic'}});
// @ts-expect-error only auto or numeric width cap is supported
buildScene({...cart,yAxis:{labelMaxWidth:'fit'}});

const automaticGridSpec={...cart,xAxis:{ticks:'auto' as const,tickSpacing:60,tickMode:'nice' as const},yAxes:[{id:'grid',ticks:'auto' as const,tickSpacing:80}],axisLabelLayout:automaticInsetOptions};
buildScene(automaticGridSpec);prepareViewportLayout(automaticGridSpec);
// @ts-expect-error tick count must be numeric or auto
buildScene({...cart,xAxis:{ticks:'adaptive'}});
// @ts-expect-error tickSpacing is numeric
buildScene({...cart,xAxis:{ticks:'auto',tickSpacing:'60'}});


import {solveViewportPinch} from 'plotjs';
import type {ViewportPinchOptions,ViewportPinchResult} from 'plotjs';
const pinchOptions:ViewportPinchOptions={...panOptions};
const solvedPinch:ViewportPinchResult|undefined=solveViewportPinch(layoutPreview.navigation.x,2,pinchOptions);
attachViewportNavigation(pickable,canvas,{pinch:true,preparePinchRange:()=>{const p=prepareViewportLayout(cart);return v=>p.preview(v).navigation.x.range;},onChange:r=>r.pinch?.pixelError});
attachViewportNavigation(pickable,canvas,{pinch:true,previewPinchRange:pinchOptions.previewRange,onChange(){}});
// @ts-expect-error pinch factor must be numeric
solveViewportPinch(layoutPreview.navigation.x,'2',pinchOptions);
// @ts-expect-error pinch factory must be synchronous
attachViewportNavigation(pickable,canvas,{pinch:true,preparePinchRange:async()=>()=>[0,100],onChange(){}});
// @ts-expect-error pinch option is boolean
attachViewportNavigation(pickable,canvas,{pinch:'yes',onChange(){}});
