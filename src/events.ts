interface Subscription { invoke:((event:unknown)=>void)|undefined; remove:(()=>void)|undefined }
// Keep an unsubscribe handle independent of the registration scope.
// Clearing the record severs its last links to the listener and hub.
function unsubscribe(record:Subscription):()=>void{return ()=>record.remove?.();}
/** Internal synchronous, ordered subscriptions. Each registration has its own identity. */
export class EventHub<E extends object> {
  readonly #listeners=new Map<keyof E,Set<Subscription>>();
  on<K extends keyof E>(type:K,listener:(event:E[K])=>void):()=>void {
    if(typeof listener!=='function')throw new TypeError('Expected event listener');
    const bucket=this.#listeners.get(type)??new Set<Subscription>();
    this.#listeners.set(type,bucket);
    const record:Subscription={invoke:event=>listener(event as E[K]),remove:undefined};
    record.remove=()=>{
      record.invoke=undefined;record.remove=undefined;bucket.delete(record);
      if(bucket.size===0&&this.#listeners.get(type)===bucket)this.#listeners.delete(type);
    };
    bucket.add(record);
    // Retaining an already-unsubscribed handle does not retain its listener.
    return unsubscribe(record);
  }
  emit<K extends keyof E>(type:K,event:E[K],current?:()=>boolean):unknown[] {
    const errors:unknown[]=[],bucket=this.#listeners.get(type);
    if(bucket)for(const record of [...bucket]){
      if(current&&!current())break;
      try{record.invoke?.(event);}catch(error){errors.push(error);}
    }
    return errors;
  }
  clear():void {
    for(const bucket of this.#listeners.values()){
      for(const record of bucket){record.invoke=undefined;record.remove=undefined;}
      bucket.clear();
    }
    this.#listeners.clear();
  }
}
