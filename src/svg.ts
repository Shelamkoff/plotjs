import { createChartEngine, createRadialChartEngine } from './engine.js';
import type { InspectableChart } from './engine.js';
import type { Scene, ChartSpec, Tick } from './scene.js';
import type { RadialChartSpec, RadialScene, RenderScene } from './radial.js';
import { createRegistry } from './series.js';
import type { Mark, Rects, SeriesRegistry } from './series.js';
import {rectToken,rectTransition} from './rect-transition.js';
import {pathToken,pathTransition,pathReuse} from './path-transition.js';
import type {PathMark} from './path-transition.js';
import {serializeSvgPath,prepareSvgPath,SvgPathCache} from './svg-path.js';
import type {SerializedPath} from './svg-path.js';
import {TAU,sectorPoint} from './radial-angle.js';

const NS='http://www.w3.org/2000/svg';
type Attributes=Readonly<Record<string,string|number>>;
function element<K extends keyof SVGElementTagNameMap>(doc:Document,tag:K,attributes:Attributes={}):SVGElementTagNameMap[K] {
  const node=doc.createElementNS(NS,tag);
  for(const [key,value] of Object.entries(attributes))node.setAttribute(key,String(value));
  return node;
}
function paint(node:SVGElement,color:string,property:'fill'|'stroke'):void {
  // CSS color cannot refer to an SVG paint server. Even custom properties are
  // resolved as colors, not as the broader fill/stroke CSS value grammar.
  node.style.color=color;
  if(node.style.color==='')throw new TypeError('Invalid SVG color: '+color);
  node.setAttribute(property,'currentColor');
}
function line(x1:number,y1:number,x2:number,y2:number):string {return `M${x1} ${y1}L${x2} ${y2}`;}
function axisLabel(doc:Document,tick:Tick,attributes:Attributes):SVGTextElement {
  const p=tick.labelPlacement;
  const text=element(doc,'text',p===undefined?attributes:{
    x:p.x,y:p.y,'text-anchor':'middle','dominant-baseline':'central',transform:`rotate(${p.rotation} ${p.x} ${p.y})`
  });
  text.textContent=tick.displayLabel??tick.label;
  if(tick.displayLabel!==undefined)text.setAttribute('aria-label',tick.label);
  return text;
}
/** Text anchors are direction-relative in SVG, while plot sides are physical.
 * Read the target's own document style when connected; a detached target
 * can only provide explicit direction or its document's default so far. */
function rtlAxisLabels(svg:SVGSVGElement):boolean {
  const doc=svg.ownerDocument,view=doc.defaultView;
  const direction=svg.isConnected?view?.getComputedStyle?.(svg).direction:undefined;
  if(direction==='rtl'||direction==='ltr')return direction==='rtl';
  for(let node:Element|null=svg;node;node=node.parentElement){
    const explicit=(node as HTMLElement|SVGElement).style?.direction||node.getAttribute?.('direction')||node.getAttribute?.('dir');
    if(explicit==='rtl'||explicit==='ltr')return explicit==='rtl';
  }
  const root=doc.documentElement;
  return !!root&&(view?.getComputedStyle?.(root).direction||root.getAttribute('dir'))==='rtl';
}
function axes(doc:Document,scene:Scene,rtl:boolean):SVGGElement {
  const {x,y,width,height}=scene.plot,bottom=y+height,right=x+width;
  const group=element(doc,'g',{'data-plotjs-role':'axes'});
  const grid=element(doc,'path',{d:[...scene.xTicks.map(t=>line(t.position,y,t.position,bottom)),...scene.yTicks.map(t=>line(x,t.position,right,t.position))].join(''),fill:'none','stroke-width':scene.theme.gridWidth,'data-plotjs-role':'grid'});
  paint(grid,scene.theme.grid,'stroke');group.append(grid);
  const frame=element(doc,'path',{d:line(x,y,x,bottom)+line(x,bottom,right,bottom)+scene.valueAxes.slice(1).map(a=>a.side==='right'?line(a.position,y,a.position,bottom):line(x,a.position,right,a.position)).join(''),fill:'none','stroke-width':scene.theme.axisWidth,'data-plotjs-role':'frame'});
  paint(frame,scene.theme.axis,'stroke');group.append(frame);
  const labels=element(doc,'g',{'data-plotjs-role':'labels'});
  labels.style.font=scene.theme.font;
  if(labels.style.font==='')throw new TypeError('Invalid SVG font: '+scene.theme.font);
  paint(labels,scene.theme.foreground,'fill');
  for(const tick of scene.xTicks){if(tick.labelVisible===false)continue;labels.append(axisLabel(doc,tick,{x:tick.position,y:bottom+scene.theme.tickGap,'text-anchor':'middle','dominant-baseline':'hanging'}));}
  for(const tick of scene.yTicks){if(tick.labelVisible===false)continue;labels.append(axisLabel(doc,tick,{x:x-scene.theme.tickGap,y:tick.position,'text-anchor':rtl?'start':'end','dominant-baseline':'central'}));}
  for(const axis of scene.valueAxes.slice(1))for(const tick of axis.ticks) {
    if(tick.labelVisible===false)continue;
    labels.append(axisLabel(doc,tick,axis.side==='right'
      ?{x:axis.position+scene.theme.tickGap,y:tick.position,'text-anchor':rtl?'end':'start','dominant-baseline':'central'}
      :{x:tick.position,y:axis.position-scene.theme.tickGap,'text-anchor':'middle','dominant-baseline':'text-after-edge'}));
  }
  group.append(labels);return group;
}
function drawRectNodes(doc:Document,mark:Rects,start:number,append:(node:SVGElement)=>void):void {
  const c=mark.coordinates;
  for(let i=start*4;i<c.length;i+=4){
    const rect=element(doc,'rect',{x:c[i]!,y:c[i+1]!,width:c[i+2]!,height:c[i+3]!});
    paint(rect,mark.color,'fill');append(rect);
  }
}
function drawMark(doc:Document,mark:Mark,append:(node:SVGElement)=>void,preparedD?:string):void {
  const c=mark.coordinates;
  if(mark.type==='rects') {
    drawRectNodes(doc,mark,0,append);
    return;
  }
  let d=preparedD,translation:string|undefined;
  if(mark.type==='sector'){
    const commands:string[]=[];
    const cx=c[0]!,cy=c[1]!,inner=c[2]!,outer=c[3]!,start=c[4]!,sweep=c[5]!;
    // Keep small offsets out of large absolute additions. In particular
    // a positive donut hole must not serialize as coincident endpoints
    // just because its center lies on a coarser coordinate lattice.
    // Use the smallest positive boundary radius for both contours, so
    // every mark of a generated ring chooses the same coordinate basis.
    const local=Math.max(Math.abs(cx),Math.abs(cy))*2**-20>(inner>0?inner:outer);
    const x=local?0:cx,y=local?0:cy;
    if(local)translation=`translate(${cx} ${cy})`;
    const point=(r:number,a:number):string=>{const [px,py]=sectorPoint(x,y,r,a);return `${px} ${py}`;};
    const arc=(r:number,a:number,clockwise:number):string=>`A${r} ${r} 0 0 ${clockwise} ${point(r,a)}`;
    if(sweep===TAU){
      // Quarter-circle endpoints avoid the ill-conditioned antipodal
      // SVG endpoint-to-center conversion. Keep the independent closed
      // contours and opposite winding of the full-ring sentinel.
      const full=(r:number,clockwise:number):void=>{
        commands.push(`M${point(r,0)}`);
        for(let i=1;i<4;i++)commands.push(arc(r,(clockwise?i:4-i)*Math.PI/2,clockwise));
        commands.push(arc(r,0,clockwise),'Z');
      };
      full(outer,1);if(inner>0)full(inner,0);
    }else{
      // Bound the nominal angle of every native arc by 3PI/4, away
      // from the diameter where tiny chord errors amplify center error.
      // Dyadic subdivisions preserve the prior midpoint and use the
      // original encoded endpoints on both annular contours.
      const steps=sweep>3*Math.PI/2?4:sweep>3*Math.PI/4?2:1;
      const angles=[start];
      for(let i=1;i<steps;i++)angles.push(start+sweep*(i/steps));
      angles.push(start+sweep);
      commands.push(`M${point(outer,start)}`);
      for(let i=1;i<=steps;i++)commands.push(arc(outer,angles[i]!,1));
      if(inner>0){
        commands.push(`L${point(inner,angles[steps]!)}`);
        for(let i=steps-1;i>=0;i--)commands.push(arc(inner,angles[i]!,0));
        commands.push('Z');
      }else commands.push(`L${x} ${y}Z`);
    }
    d=commands.join('');
  }else if(d===undefined){
    d=serializeSvgPath(mark);
  }
  const path=element(doc,'path',{d:d!,'data-plotjs-role':mark.type});
  if(translation!==undefined)path.setAttribute('transform',translation);
  if(mark.type==='polyline') {
    path.setAttribute('fill','none');path.setAttribute('stroke-width',String(mark.lineWidth));path.setAttribute('stroke-linejoin','round');path.setAttribute('stroke-linecap','butt');paint(path,mark.color,'stroke');
  } else paint(path,mark.color,'fill');
  append(path);
}
function markNodes(doc:Document,mark:Mark,preparedD?:string):readonly SVGElement[] {
  const nodes:SVGElement[]=[];drawMark(doc,mark,node=>nodes.push(node),preparedD);return nodes;
}
function checkTarget(svg:SVGSVGElement):void {
  if(svg?.namespaceURI!==NS||svg.localName!=='svg')throw new TypeError('Expected an SVG element');
}
function background(doc:Document,scene:RenderScene):SVGRectElement {
  const bg=element(doc,'rect',{x:0,y:0,width:scene.width,height:scene.height,'data-plotjs-role':'background'});
  paint(bg,scene.theme.background,'fill');return bg;
}
function plotAttributes(scene:RenderScene):Attributes {
  const {x,y,width,height}=scene.plot;
  return {x,y,width,height,viewBox:`${x} ${y} ${width} ${height}`,overflow:'hidden','data-plotjs-role':'plot'};
}
function sizeTarget(svg:SVGSVGElement,scene:RenderScene):void {
  svg.setAttribute('width',String(scene.width));svg.setAttribute('height',String(scene.height));svg.setAttribute('viewBox',`0 0 ${scene.width} ${scene.height}`);
}
/** The caller must exclusively own the target and provide a valid Scene. */
export function renderSvg(svg:SVGSVGElement,scene:RenderScene):void {
  checkTarget(svg);
  const doc=svg.ownerDocument;
  // Prepare and validate everything off-DOM. No markup parsing or URL references.
  const group=element(doc,'g',{'data-plotjs-role':'chart'});
  group.append(background(doc,scene));if(scene.coordinateSystem==='cartesian')group.append(axes(doc,scene,rtlAxisLabels(svg)));
  const plot=element(doc,'svg',plotAttributes(scene));
  for(const mark of scene.marks)drawMark(doc,mark,node=>plot.append(node));
  group.append(plot);svg.replaceChildren(group);sizeTarget(svg,scene);
}
function plotKey(scene:RenderScene):readonly number[] {
  const {x,y,width,height}=scene.plot;return [x,y,width,height];
}
function axesKey(scene:Scene,rtl:boolean):readonly (string|number)[] {
  const t=scene.theme,key:(string|number)[]=[...plotKey(scene),rtl?1:0,t.grid,t.axis,t.foreground,t.font,t.gridWidth,t.axisWidth,t.tickGap];
  function ticks(values:Scene['xTicks']):void {
    key.push(values.length);
    for(const v of values){
      const p=v.labelPlacement;
      key.push(v.position,v.label,v.displayLabel===undefined?0:1,v.displayLabel??v.label,v.labelVisible===false?0:1,p===undefined?0:1);
      if(p!==undefined)key.push(p.x,p.y,p.rotation);
    }
  }
  ticks(scene.xTicks);ticks(scene.yTicks);key.push(scene.valueAxes.length);
  for(const a of scene.valueAxes.slice(1)){key.push(a.side,a.position);ticks(a.ticks);}
  return key;
}
function equalKey(a:readonly unknown[]|undefined,b:readonly unknown[]):boolean {
  return a!==undefined&&a.length===b.length&&a.every((v,i)=>Object.is(v,b[i]));
}
interface RetainedSvg {
  readonly doc:Document;readonly group:SVGGElement;readonly plot:SVGSVGElement;
  readonly bg:SVGRectElement;readonly backgroundKey:readonly (string|number)[];
  readonly axes:SVGGElement|undefined;readonly axesKey:readonly (string|number)[]|undefined;
  readonly plotKey:readonly number[];readonly marks:ReadonlyMap<Mark,readonly SVGElement[]>;
  readonly paths:ReadonlyMap<PathMark,SerializedPath>;
}
/** Engine-only renderer: identity implies immutable, validated geometry. */
function retainedRenderer(svg:SVGSVGElement):{render(scene:RenderScene):void;destroy():void} {
  let committed:RetainedSvg|undefined;
  return {
    render(scene){
      checkTarget(svg);const doc=svg.ownerDocument;
      const previous=committed?.doc===doc?committed:undefined;
      const bk=[scene.width,scene.height,scene.theme.background],pk=plotKey(scene);
      const rtl=scene.coordinateSystem==='cartesian'&&rtlAxisLabels(svg);
      const ak=scene.coordinateSystem==='cartesian'?axesKey(scene,rtl):undefined;
      // All potentially invalid colors/fonts and geometry are checked on detached nodes.
      const bg=previous&&equalKey(previous.backgroundKey,bk)?previous.bg:background(doc,scene);
      const nextAxes=scene.coordinateSystem==='cartesian'?(previous&&equalKey(previous.axesKey,ak!)?previous.axes:axes(doc,scene,rtl)):undefined;
      const marks=new Map<Mark,readonly SVGElement[]>(),pathCache=new SvgPathCache();
      let pathSources:Map<object,SerializedPath>|undefined;
      // A replacement may borrow only the proven retained suffix of an
      // immediately committed native rectangle block. A detached token
      // authenticates the exact predecessor without retaining its geometry.
      const expired=new Map<Mark,number>(),prefix=new Map<Mark,number>();
      let sources:Map<object,Rects>|undefined,current:ReadonlySet<Mark>|undefined;
      for(const mark of scene.marks){
        const same=previous?.marks.get(mark);
        if(same){
          marks.set(mark,same);prefix.set(mark,same.length);
          if(pathReuse(mark)==='fifo'&&pathCache.eligible(mark)){
            const cache=previous?.paths.get(mark);
            if(cache)pathCache.retain(mark,cache);
          }
          continue;
        }
        const transition=mark.type==='rects'?rectTransition(mark):undefined;
        if(previous&&mark.type==='rects'&&transition){
          if(!sources){
            sources=new Map();
            for(const old of previous.marks.keys())if(old.type==='rects'){
              const token=rectToken(old);
              if(token)sources.set(token,old);
            }
            current=new Set(scene.marks);
          }
          const old=sources.get(transition.previous);
          const nodes=old&&previous.marks.get(old);
          if(old&&nodes&&!current!.has(old)&&!expired.has(old)&&old.color===mark.color&&
            nodes.length===transition.expired+transition.retained&&transition.retained<=mark.coordinates.length/4){
            const retained=nodes.slice(transition.expired);
            drawRectNodes(doc,mark,transition.retained,node=>retained.push(node));
            marks.set(mark,retained);expired.set(old,transition.expired);prefix.set(mark,transition.retained);
            continue;
          }
        }
        if(pathReuse(mark)==='fifo'&&pathCache.eligible(mark)){
          const proof=pathTransition(mark);
          let old:SerializedPath|undefined;
          if(proof&&previous){
            if(!pathSources){
              pathSources=new Map();
              for(const [prior,cache] of previous.paths){
                const token=pathToken(prior);
                if(token)pathSources.set(token,cache);
              }
            }
            old=pathSources.get(proof.previous);
          }
          const prepared=prepareSvgPath(mark,old,proof,pathCache.remainingCharacters);
          marks.set(mark,markNodes(doc,mark,prepared.d));
          if(prepared.cache)pathCache.retain(mark,prepared.cache);
        }else marks.set(mark,markNodes(doc,mark));
      }
      const group=previous?.group??element(doc,'g',{'data-plotjs-role':'chart'});
      const plot=previous?.plot??element(doc,'svg',plotAttributes(scene));
      // Host DOM failures may leave pixels/DOM partially changed. Invalidate retained
      // references so a subsequent successful update performs a full replacement.
      try {
        if(!previous){
          group.append(bg);if(nextAxes)group.append(nextAxes);
          for(const nodes of marks.values())for(const node of nodes)plot.append(node);
          group.append(plot);svg.replaceChildren(group);sizeTarget(svg,scene);
        }else{
          if(previous.bg!==bg)group.replaceChild(bg,previous.bg);
          if(previous.axes!==nextAxes){
            if(previous.axes&&nextAxes)group.replaceChild(nextAxes,previous.axes);
            else if(previous.axes)group.removeChild(previous.axes);
            else if(nextAxes)group.insertBefore(nextAxes,plot);
          }
          if(!equalKey(previous.plotKey,pk))for(const [k,v] of Object.entries(plotAttributes(scene)))plot.setAttribute(k,String(v));
          for(const [mark,nodes] of previous.marks)if(!marks.has(mark)){
            const end=expired.get(mark)??nodes.length;
            for(let i=0;i<end;i++)plot.removeChild(nodes[i]!);
          }
          let cursor=plot.firstChild;
          for(const [mark,nodes] of marks){
            // Existing nodes form one contiguous prefix. Skip it in O(1)
            // when already ordered, then insert only detached new nodes.
            let start=0;
            const attached=prefix.get(mark)??0;
            if(attached>0&&nodes[0]===cursor){
              cursor=nodes[attached-1]!.nextSibling;start=attached;
            }
            for(let i=start;i<nodes.length;i++)plot.insertBefore(nodes[i]!,cursor);
          }
          if(previous.backgroundKey[0]!==scene.width||previous.backgroundKey[1]!==scene.height)sizeTarget(svg,scene);
        }
      }catch(error){committed=undefined;throw error;}
      committed={doc,group,plot,bg,backgroundKey:bk,axes:nextAxes,axesKey:ak,plotKey:pk,marks,paths:pathCache.paths};
    },
    destroy(){committed=undefined;}
  };
}
export interface SvgChartOptions {readonly registry?:SeriesRegistry;readonly incremental?:boolean}
const ownedSvgs=new WeakSet<SVGSVGElement>();
function chartRenderer(svg:SVGSVGElement,incremental:boolean|undefined):{render(scene:RenderScene):void;destroy():void} {
  if(incremental!==undefined&&typeof incremental!=='boolean')throw new TypeError('Invalid incremental option');
  // The public factory checks before reading options, whose accessors may
  // synchronously acquire this target themselves. Check at acquisition too.
  if(ownedSvgs.has(svg))throw new Error('SVG is already owned by a chart');
  const renderer=incremental?retainedRenderer(svg):{render(scene:RenderScene){renderSvg(svg,scene);},destroy(){}};
  ownedSvgs.add(svg);
  return {render:renderer.render,destroy(){try{renderer.destroy();}finally{ownedSvgs.delete(svg);}}};
}
export function createChart(svg:SVGSVGElement,spec:ChartSpec,options:SvgChartOptions={}):InspectableChart {
  checkTarget(svg);
  if(ownedSvgs.has(svg))throw new Error('SVG is already owned by a chart');
  const registry=options.registry??createRegistry();
  return createChartEngine(spec,chartRenderer(svg,options.incremental),registry);
}
export function createRadialChart(svg:SVGSVGElement,spec:RadialChartSpec,options:Pick<SvgChartOptions,'incremental'>={}):InspectableChart<RadialChartSpec,RadialScene> {
  checkTarget(svg);
  if(ownedSvgs.has(svg))throw new Error('SVG is already owned by a chart');
  return createRadialChartEngine(spec,chartRenderer(svg,options.incremental));
}
export type { Chart, InspectableChart } from './engine.js';
