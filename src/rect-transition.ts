import type {Rects} from './series.js';

/** Internal, detached identity tokens: the current mark never owns a previous
 * mark, source, node or coordinate buffer. Only the native FIFO projector
 * records transitions, after validating new geometry and copying the exact
 * physical suffix. Public snapshots and extension marks have no proof. */
interface RectTransition {
  readonly previous:object;
  readonly expired:number;
  readonly retained:number;
}
const tokens=new WeakMap<Rects,object>();
const transitions=new WeakMap<Rects,RectTransition>();

export function rectToken(mark:Rects):object|undefined{return tokens.get(mark);}
export function rectTransition(mark:Rects):RectTransition|undefined{return transitions.get(mark);}
export function recordRectTransition(mark:Rects,prior:Rects,expired:number,retained:number):void {
  if(!Number.isSafeInteger(expired)||expired<0||!Number.isSafeInteger(retained)||retained<=0||
    (expired+retained)*4!==prior.coordinates.length||retained*4>mark.coordinates.length||
    mark.color!==prior.color||mark===prior)throw new Error('Invalid native rectangle transition');
  let token=tokens.get(prior);
  if(!token){token=Object.freeze({});tokens.set(prior,token);}
  transitions.set(mark,Object.freeze({previous:token,expired,retained}));
}
