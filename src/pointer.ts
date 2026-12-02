import type {ChartFrame} from './engine.js';

export type ChartTarget=HTMLCanvasElement|SVGSVGElement;
export interface Position {readonly x:number;readonly y:number}
export type PointerMapper=(client:Position,frame:ChartFrame,target:ChartTarget)=>Position|undefined;
export function point(x:number,y:number):Position|undefined {return Number.isFinite(x)&&Number.isFinite(y)?Object.freeze({x,y}):undefined;}
/** Maps client coordinates to the chart's physical logical pixel coordinates. */
export function mapClientPoint(target:ChartTarget,frame:ChartFrame,client:Position):Position|undefined {
  if(!Number.isFinite(client.x)||!Number.isFinite(client.y))return undefined;
  if(target.localName==='svg'){
    const rect=target.getBoundingClientRect();
    if(!(rect.width>0&&rect.height>0))return undefined;
    const matrix=(target as SVGSVGElement).getScreenCTM();
    if(!matrix||matrix.is2D===false)return undefined;
    try{const m=matrix.inverse();return point(m.a*client.x+m.c*client.y+m.e,m.b*client.x+m.d*client.y+m.f);}catch{return undefined;}
  }
  const style=target.ownerDocument.defaultView?.getComputedStyle(target);
  if(!style)return undefined;
  const rect=target.getBoundingClientRect();
  if(!(rect.width>0&&rect.height>0))return undefined;
  const px=(value:string):number=>Number.parseFloat(value);
  const left=px(style.paddingLeft)+px(style.borderLeftWidth),right=px(style.paddingRight)+px(style.borderRightWidth);
  const top=px(style.paddingTop)+px(style.borderTopWidth),bottom=px(style.paddingBottom)+px(style.borderBottomWidth);
  const borderBox=style.boxSizing==='border-box';
  const w=px(style.width)+(borderBox?0:left+right),h=px(style.height)+(borderBox?0:top+bottom);
  const contentWidth=w-left-right,contentHeight=h-top-bottom;
  if(!(Number.isFinite(w)&&Number.isFinite(h)&&contentWidth>0&&contentHeight>0))return undefined;
  return point((((client.x-rect.left)/rect.width)*w-left)/contentWidth*frame.width,(((client.y-rect.top)/rect.height)*h-top)/contentHeight*frame.height);
}
