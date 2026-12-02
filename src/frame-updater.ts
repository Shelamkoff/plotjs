import type {Chart} from './engine.js';

/** A deferred, one-shot frame callback with an opaque numeric cancellation handle. */
export interface FrameScheduler {
  request(callback:()=>void):number;
  cancel(handle:number):void;
}
export interface FrameUpdater<C> {
  /** Replace the pending complete specification; no copy is made. */
  schedule(spec:C):void;
  /** Commit the pending specification synchronously, if any. */
  flush():void;
  /** Discard pending work without changing the chart. */
  cancel():void;
  destroy():void;
}
type UpdateChart<C>=Pick<Chart<C>,'update'|'getFrame'|'on'>;
interface Ticket<C> {payload:{spec:C}|undefined;handle:number|undefined;armed:boolean;early:boolean}
function browserScheduler():FrameScheduler {
  if(typeof globalThis.requestAnimationFrame!=='function'||typeof globalThis.cancelAnimationFrame!=='function')throw new Error('requestAnimationFrame is unavailable; supply a frame scheduler');
  return {request:globalThis.requestAnimationFrame.bind(globalThis),cancel:globalThis.cancelAnimationFrame.bind(globalThis)};
}
/** Optional latest-complete-spec coalescing; chart.update remains synchronous. */
export function createFrameUpdater<C>(chart:UpdateChart<C>,scheduler:FrameScheduler=browserScheduler()):FrameUpdater<C> {
  if(typeof scheduler?.request!=='function'||typeof scheduler?.cancel!=='function')throw new TypeError('Invalid frame scheduler');
  chart.getFrame();
  const request=scheduler.request.bind(scheduler),cancelFrame=scheduler.cancel.bind(scheduler);
  let active=true,pending:Ticket<C>|undefined;
  let unsubscribe:(()=>void)|undefined;
  function requireActive():void {if(!active)throw new Error('Frame updater has been destroyed');}
  function detach(ticket:Ticket<C>):{spec:C}|undefined {
    const payload=ticket.payload;ticket.payload=undefined;
    if(pending===ticket)pending=undefined;
    return payload;
  }
  function take(cancel:boolean):{spec:C}|undefined {
    const ticket=pending;if(!ticket)return undefined;
    const payload=detach(ticket);
    // Detach before cancellation: even an already-dispatched callback is stale.
    if(cancel&&ticket.handle!==undefined)cancelFrame(ticket.handle);
    return payload;
  }
  function destroy():void {
    if(!active)return;active=false;
    const errors:unknown[]=[];
    try{take(true);}catch(error){errors.push(error);}
    try{unsubscribe?.();}catch(error){errors.push(error);}finally{unsubscribe=undefined;}
    if(errors.length===1)throw errors[0];
    if(errors.length>1)throw new AggregateError(errors,'Frame updater cleanup failed');
  }
  unsubscribe=chart.on('destroy',destroy);
  return Object.freeze({
    schedule(spec:C):void {
      requireActive();
      if(pending){pending.payload={spec};return;}
      const ticket:Ticket<C>={payload:{spec},handle:undefined,armed:false,early:false};
      pending=ticket;
      try{
        ticket.handle=request(()=>{
          if(!active||pending!==ticket)return;
          if(!ticket.armed){ticket.early=true;return;}
          const payload=detach(ticket)!;
          chart.update(payload.spec);
        });
        if(ticket.early){
          detach(ticket);cancelFrame(ticket.handle);
          throw new TypeError('Frame scheduler must defer callbacks');
        }
        ticket.armed=true;
        if(!active||pending!==ticket)cancelFrame(ticket.handle);
      }catch(error){detach(ticket);throw error;}
    },
    flush():void {requireActive();const payload=take(true);if(payload)chart.update(payload.spec);},
    cancel():void {take(true);},
    destroy,
  });
}
