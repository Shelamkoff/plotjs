import type {ChartFrame} from './engine.js';
import type {HitGeometry} from './hit.js';
import {sectorDistance} from './hit.js';
import {TAU,sectorPoint} from './radial-angle.js';
import type {Position} from './pointer.js';
import type {ObservableDatumNavigator} from './datum-navigator.js';

/** The highlight consumes the navigator's existing current selection, not
 * a second lookup, another hit grid or an independent selected ordinal. */
export type DatumSelectionSource=Pick<ObservableDatumNavigator,'getSelection'|'on'>;
export interface DatumHighlight {destroy():void}
const NS='http://www.w3.org/2000/svg';
interface Marker {readonly position:Position;readonly radius:number}
/** Internal deterministic anchor in logical chart pixels. Never turn
 * an offscreen point into a synthetic point at the viewport edge. For
 * bars, the center of the visible intersection is a representative anchor. */
export function datumMarker(g:HitGeometry,frame:ChartFrame):Marker|undefined {
  const p=frame.plot,right=p.x+p.width,bottom=p.y+p.height;
  if(![frame.width,frame.height,p.x,p.y,p.width,p.height,right,bottom].every(Number.isFinite)||
     !(frame.width>0&&frame.height>0&&p.width>0&&p.height>0&&right>p.x&&bottom>p.y))return undefined;
  let x=g.x,y=g.y;
  if(!Number.isFinite(x)||!Number.isFinite(y))return undefined;
  if(g.kind==='rect'){
    if(!(Number.isFinite(g.width)&&Number.isFinite(g.height)&&g.width>0&&g.height>0))return undefined;
    const left=Math.max(x,p.x),top=Math.max(y,p.y),r=Math.min(x+g.width,right),b=Math.min(y+g.height,bottom);
    if(!(r>left&&b>top))return undefined;
    x=left+(r-left)/2;y=top+(b-top)/2;
  }else if(g.kind==='sector'){
    if(!(Number.isFinite(g.innerRadius)&&Number.isFinite(g.outerRadius)&&g.innerRadius>=0&&g.outerRadius>g.innerRadius&&
         Number.isFinite(g.startAngle)&&Number.isFinite(g.sweep)&&g.sweep>0&&g.sweep<=TAU&&
         g.startAngle+g.sweep>g.startAngle))return undefined;
    const radius=g.innerRadius+(g.outerRadius-g.innerRadius)/2,angle=g.startAngle+g.sweep/2;
    [x,y]=sectorPoint(g.x,g.y,radius,angle);
    // The representable midpoint may round outside a very thin sector
    // or collapse onto its center. Do not highlight a different datum.
    // Validate this primitive alone, without building/querying an index.
    if(!Number.isFinite(x)||!Number.isFinite(y)||(x===g.x&&y===g.y))return undefined;
    if(sectorDistance(x,y,g)!==0)return undefined;
  }else if(g.kind==='circle'&&!(Number.isFinite(g.radius)&&g.radius>0))return undefined;
  const radius=Math.min(5,p.width/4,p.height/4);
  if(!Number.isFinite(x)||!Number.isFinite(y)||!(radius>0)||x<p.x||x>right||y<p.y||y>bottom)return undefined;
  return {position:{x,y},radius};
}
interface Nodes {readonly outer:SVGSVGElement;readonly plot:SVGSVGElement;readonly rings:readonly [SVGCircleElement,SVGCircleElement]}
interface Owner {readonly source:DatumSelectionSource;readonly root:HTMLElement;readonly nodes:Nodes}
function attr(node:Element,key:string,value:string|number):void {
  const next=String(value);if(node.getAttribute(key)!==next)node.setAttribute(key,next);
}
function nodesOf(doc:Document):Nodes {
  const outer=doc.createElementNS(NS,'svg'),plot=doc.createElementNS(NS,'svg');
  outer.setAttribute('data-plotjs-role','datum-highlight');
  outer.setAttribute('aria-hidden','true');outer.setAttribute('focusable','false');outer.setAttribute('preserveAspectRatio','none');
  Object.assign(outer.style,{position:'absolute',inset:'0',width:'100%',height:'100%',pointerEvents:'none',overflow:'hidden',display:'none'});
  plot.setAttribute('data-plotjs-role','datum-highlight-plot');plot.setAttribute('preserveAspectRatio','none');plot.setAttribute('overflow','hidden');
  plot.style.overflow='hidden';plot.style.pointerEvents='none';
  function ring(color:string,width:number,name:string):SVGCircleElement {
    const node=doc.createElementNS(NS,'circle');
    node.setAttribute('data-plotjs-role',name);node.setAttribute('fill','none');node.setAttribute('stroke',color);
    node.setAttribute('stroke-width',String(width));node.setAttribute('vector-effect','non-scaling-stroke');
    node.style.pointerEvents='none';return node;
  }
  const rings=[ring('#000000',4,'datum-highlight-outer'),ring('#ffffff',2,'datum-highlight-inner')] as const;
  plot.append(...rings);outer.append(plot);
  return {outer,plot,rings};
}
/** A decorative marker in a positioned, content-aligned root. Does not
 * touch the chart target, redraw pixels, or take ownership of the source.
 * Several layers may follow one source if their chart geometry is aligned. */
export function mountDatumHighlight(source:DatumSelectionSource,root:HTMLElement):DatumHighlight {
  if(typeof source.getSelection!=='function'||typeof source.on!=='function')throw new TypeError('Expected observable datum navigator');
  return bind({source,root,nodes:nodesOf(root.ownerDocument)});
}
function bind(owner:Owner|undefined):DatumHighlight {
  const cleanups:(()=>void)[]=[];
  let revision=0;
  function refresh():void {
    const owned=owner;if(!owned)return;
    const token=++revision,selection=owned.source.getSelection();
    const current=()=>owner===owned&&revision===token;
    if(!current())return;
    const {outer,plot,rings}=owned.nodes;
    // Structural selection records may publish a newer frame even while
    // reading their geometry or plot. Prepare attributes without touching
    // the layer, then commit only if this observation still owns it.
    let prepared:{viewBox:string;plot:Record<string,string>;ring:Record<string,string>}|undefined;
    try{
      if(selection){
        const {frame,hit}=selection,marker=datumMarker(hit.geometry,frame);
        if(marker){
          const {x,y,width,height}=frame.plot;
          prepared={viewBox:`0 0 ${frame.width} ${frame.height}`,
            plot:{x:String(x),y:String(y),width:String(width),height:String(height),viewBox:`${x} ${y} ${width} ${height}`},
            ring:{cx:String(marker.position.x),cy:String(marker.position.y),r:String(marker.radius)}};
        }
      }
    }catch(error){
      if(current())outer.style.display='none';
      throw error;
    }
    if(!current())return;
    // Hide before updating attributes: a host failure cannot leave a
    // visibly stale selection. Only reveal after the complete update.
    outer.style.display='none';
    if(!prepared)return;
    attr(outer,'viewBox',prepared.viewBox);
    for(const [key,value] of Object.entries(prepared.plot))attr(plot,key,value);
    for(const node of rings)for(const [key,value] of Object.entries(prepared.ring))attr(node,key,value);
    if(current())outer.style.display='';
  }
  function destroy():void {
    const owned=owner;if(!owned)return;owner=undefined;revision++;
    const errors:unknown[]=[];
    for(const cleanup of cleanups.splice(0))try{cleanup();}catch(error){errors.push(error);}
    try{owned.nodes.outer.style.display='none';}catch(error){errors.push(error);}
    try{owned.nodes.outer.remove();}catch(error){errors.push(error);}
    if(errors.length)throw new AggregateError(errors,'Datum highlight cleanup failed');
  }
  function subscribe(type:'change'|'destroy',listener:()=>void):void {
    const owned=owner!,off=owned.source.on(type,listener);
    if(owner!==owned){off();throw new Error('Datum highlight destroyed during initialization');}
    cleanups.push(off);
  }
  try{
    const owned=owner!;
    subscribe('change',refresh);subscribe('destroy',destroy);
    refresh();
    try{owned.root.append(owned.nodes.outer);}finally{if(owner!==owned)owned.nodes.outer.remove();}
    if(owner!==owned)throw new Error('Datum highlight destroyed during initialization');
  }catch(error){try{destroy();}catch(cleanup){throw new AggregateError([error,cleanup],'Datum highlight initialization and cleanup failed');}throw error;}
  return Object.freeze({destroy});
}
