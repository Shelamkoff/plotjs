import type {Chart} from './engine.js';

/** A deferred, one-shot frame callback with an opaque numeric cancellation handle. */
export interface FrameScheduler {
  request(callback:()=>void):number;
  cancel(handle:number):void;
}
export interface FrameUpdater<C> {
  /** Replace the pending complete specification; no copy is made. */
  schedule(spec:C):void;
  /** Evaluate only the latest factory at frame execution or flush. */
  scheduleLazy(factory:()=>C):void;
  /** Commit the pending specification synchronously, if any. */
  flush():void;
  /** Discard pending work without changing the chart. */
  cancel():void;
  destroy():void;
}
type UpdateChart<C>=Pick<Chart<C>,'update'|'getFrame'|'on'>;
type Payload<C>={readonly kind:'spec';readonly spec:C}|{readonly kind:'factory';readonly factory:()=>C};
interface Ticket<C> {payload:Payload<C>|undefined;handle:number|undefined;armed:boolean;early:boolean;invoke:(()=>void)|undefined}
interface UpdaterOwner<C> {readonly chart:UpdateChart<C>;readonly request:FrameScheduler['request'];readonly cancel:FrameScheduler['cancel']}
// A scheduler may keep an already dispatched or canceled callback. It
// owns only this detachable ticket, not the updater or its chart.
function callback<C>(ticket:Ticket<C>):()=>void {return ()=>ticket.invoke?.();}
function browserScheduler():FrameScheduler {
  if(typeof globalThis.requestAnimationFrame!=='function'||typeof globalThis.cancelAnimationFrame!=='function')throw new Error('requestAnimationFrame is unavailable; supply a frame scheduler');
  return {request:globalThis.requestAnimationFrame.bind(globalThis),cancel:globalThis.cancelAnimationFrame.bind(globalThis)};
}
/** Optional latest-complete-spec coalescing; chart.update remains synchronous. */
export function createFrameUpdater<C>(chart:UpdateChart<C>,scheduler:FrameScheduler=browserScheduler()):FrameUpdater<C> {
  if(typeof scheduler?.request!=='function'||typeof scheduler?.cancel!=='function')throw new TypeError('Invalid frame scheduler');
  chart.getFrame();
  return bindUpdater<C>({chart,request:scheduler.request.bind(scheduler),cancel:scheduler.cancel.bind(scheduler)});
}
function bindUpdater<C>(owner:UpdaterOwner<C>|undefined):FrameUpdater<C> {
  let committing=false,commitRevision=0,pending:Ticket<C>|undefined;
  let unsubscribe:(()=>void)|undefined;
  function requireActive():UpdaterOwner<C> {if(!owner)throw new Error('Frame updater has been destroyed');return owner;}
  function detach(ticket:Ticket<C>):Payload<C>|undefined {
    const payload=ticket.payload;ticket.payload=undefined;ticket.invoke=undefined;
    if(pending===ticket)pending=undefined;
    return payload;
  }
  function take(cancelFrame:FrameScheduler['cancel']|undefined):Payload<C>|undefined {
    const ticket=pending;if(!ticket)return undefined;
    const payload=detach(ticket);
    // Detach before cancellation: even an already-dispatched callback is stale.
    if(cancelFrame&&ticket.handle!==undefined)cancelFrame(ticket.handle);
    return payload;
  }
  function destroy():void {
    const owned=owner;if(!owned)return;
    owner=undefined;
    const off=unsubscribe;unsubscribe=undefined;
    const errors:unknown[]=[];
    try{take(owned.cancel);}catch(error){errors.push(error);}
    try{off?.();}catch(error){errors.push(error);}
    if(errors.length===1)throw errors[0];
    if(errors.length>1)throw new AggregateError(errors,'Frame updater cleanup failed');
  }
  function resolve(factory:()=>C):C {return factory();}
  function commit(payload:Payload<C>):void {
    if(!owner)return;
    if(committing)throw new Error('Frame updater is busy');
    committing=true;commitRevision++;
    try{
      const spec=payload.kind==='spec'?payload.spec:resolve(payload.factory);
      // A lazy producer may destroy this binding or its chart. Do not apply a
      // result to an owner that no longer exists.
      owner?.chart.update(spec);
    }finally{committing=false;}
  }
  function enqueue(payload:Payload<C>):void {
    const owned=requireActive();
    if(pending){pending.payload=payload;return;}
    const ticket:Ticket<C>={payload,handle:undefined,armed:false,early:false,invoke:undefined};
    pending=ticket;
    ticket.invoke=()=>{
      if(!owner||pending!==ticket)return;
      if(!ticket.armed){ticket.early=true;return;}
      commit(detach(ticket)!);
    };
    try{
      ticket.handle=owned.request(callback(ticket));
      if(ticket.early){
        detach(ticket);owned.cancel(ticket.handle);
        throw new TypeError('Frame scheduler must defer callbacks');
      }
      ticket.armed=true;
      if(!owner||pending!==ticket)owned.cancel(ticket.handle);
    }catch(error){detach(ticket);throw error;}
  }
  const off=requireActive().chart.on('destroy',destroy);
  if(owner)unsubscribe=off;else off();
  return Object.freeze({
    schedule(spec:C):void {enqueue({kind:'spec',spec});},
    scheduleLazy(factory:()=>C):void {
      requireActive();
      if(typeof factory!=='function')throw new TypeError('Expected a specification factory');
      enqueue({kind:'factory',factory});
    },
    flush():void {
      const owned=requireActive();
      if(committing)throw new Error('Frame updater is busy');
      // A custom cancel hook may synchronously dispatch or flush a newer
      // ticket. Never evaluate an older factory after that commit.
      const before=commitRevision;
      const payload=take(owned.cancel);
      if(payload&&commitRevision===before)commit(payload);
    },
    cancel():void {take(owner?.cancel);},
    destroy,
  });
}
