/** Internal setup helpers for a synchronous owner and its rollback stack.
 * A host may install a listener/resource and then throw. Destruction may
 * also reenter during installation, before that installation finishes. */
export function installOwnedResource(cleanups:(()=>void)[],current:()=>boolean,install:()=>void,off:()=>void,message:string):void {
  cleanups.push(off);
  try{install();}
  catch(error){
    // If reentrant destruction already drained the stack, remove again:
    // the host may have completed installation after its first cleanup.
    if(!current()){
      try{off();}catch(cleanup){throw new AggregateError([error,cleanup],message+'; rollback failed');}
    }
    throw error;
  }
  if(!current()){off();throw new Error(message);}
}
/** A synchronous subscription may invoke the destroy callback before
 * returning its unsubscribe handle. Never store that handle in a dead owner. */
export function subscribeOwned(cleanups:(()=>void)[],current:()=>boolean,subscribe:()=>()=>void,message:string):void {
  const off=subscribe();
  if(!current()){off();throw new Error(message);}
  cleanups.push(off);
}

/** Document.activeElement reports the host for controls inside a shadow tree. */
export function activeElementOf(node:Element):Element|null {
  const root=node.getRootNode?.();
  return root&&'activeElement' in root?(root as Document|ShadowRoot).activeElement:node.ownerDocument.activeElement;
}
