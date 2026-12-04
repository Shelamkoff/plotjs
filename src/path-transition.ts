import type {Dots,Circles,Polyline,Polygon,Mark} from './series.js';

export type PathMark=Polyline|Polygon|Dots|Circles;
export function isPathMark(mark:{readonly type:string}):mark is PathMark {
  return mark.type==='polyline'||mark.type==='polygon'||mark.type==='dots'||mark.type==='circles';
}
/** Polygon cores exclude the two baseline closing vertices. All other
 * commands are independent of their absolute index, apart from the first M
 * of a polyline (handled by serialization, not the cached core). */
export function pathCoreCount(mark:PathMark):number {
  return mark.coordinates.length/(mark.type==='circles'?3:2)-(mark.type==='polygon'?2:0);
}
interface PathTransition {
  readonly previous:object;
  readonly expired:number;
  readonly retained:number;
}
const tokens=new WeakMap<PathMark,object>();
const transitions=new WeakMap<PathMark,PathTransition>();
export function pathToken(mark:PathMark):object|undefined{return tokens.get(mark);}
export function pathTransition(mark:PathMark):PathTransition|undefined{return transitions.get(mark);}
/** Trusted native projector only. Store a detached predecessor token, not
 * its mark, coordinates, source, or serialized blocks. */
export function recordPathTransition(mark:PathMark,prior:PathMark,expired:number,retained:number):void {
  if(mark===prior||mark.type!==prior.type||mark.color!==prior.color||
    (mark.type==='dots'&&(prior.type!=='dots'||mark.radius!==prior.radius))||
    (mark.type==='polyline'&&(prior.type!=='polyline'||mark.lineWidth!==prior.lineWidth))||
    !Number.isSafeInteger(expired)||expired<0||!Number.isSafeInteger(retained)||retained<=0||
    expired+retained!==pathCoreCount(prior)||retained>pathCoreCount(mark))throw new Error('Invalid native path transition');
  let token=tokens.get(prior);
  if(!token){token=Object.freeze({});tokens.set(prior,token);}
  transitions.set(mark,Object.freeze({previous:token,expired,retained}));
}

/** The native Cartesian builder knows whether a mark may survive a frame.
 * No public snapshot, extension mark or mutable-row mark acquires this
 * admission proof. Weak keys do not retain geometry or frame history. */
export type PathReuse='identity'|'fifo';
export const PATH_REUSE_MIN_COORDINATES=64;
const reuse=new WeakMap<PathMark,PathReuse>();
export function recordPathReuse(mark:Mark,fifo:boolean):void {
  if(isPathMark(mark)&&mark.coordinates.length>=PATH_REUSE_MIN_COORDINATES)reuse.set(mark,fifo?'fifo':'identity');
}
export function pathReuse(mark:Mark):PathReuse|undefined {
  return isPathMark(mark)?reuse.get(mark):undefined;
}
