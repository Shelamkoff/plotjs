/** A transient GC observation is not a functional assertion failure.
 * Keep only scalar diagnostics, never the objects being measured. */
export class RetentionMismatch extends Error {
 constructor(label,group,expected,actual,identityMismatch){
  super(label+' '+group+' retention: expected '+expected+', observed '+actual+(identityMismatch?' (unexpected identity)':''));
  this.name='RetentionMismatch';this.label=label;this.group=group;this.expected=expected;this.actual=actual;this.identityMismatch=identityMismatch;
 }
}
/** Exact set membership remains mandatory, not merely a count ceiling. */
export function assertRetention(label,group,actual,expected){
 const wanted=new Set(expected.filter(value=>value!==undefined));
 const observed=new Set(actual);
 const identityMismatch=observed.size!==actual.length||[...observed].some(value=>!wanted.has(value));
 if(actual.length!==wanted.size||identityMismatch)
  throw new RetentionMismatch(label,group,wanted.size,actual.length,identityMismatch);
}
/** WeakRef collection is not guaranteed on any particular GC cycle.
 * Require the original exact assertion after at most three independent
 * collections; only retention mismatches may retry. A persistent mismatch
 * or any unrelated failure is still fatal. No live target is returned by
 * a failed inspection, and collect() leaves the previous dereference job. */
export const RETENTION_ATTEMPTS=3;
export async function collectCheckpoint(collect,inspect,onRetry=()=>{}){
 for(let attempt=1;attempt<=RETENTION_ATTEMPTS;attempt++){
  await collect();
  try{return {value:inspect(),attempts:attempt};}
  catch(error){
   if(!(error instanceof RetentionMismatch)||attempt===RETENTION_ATTEMPTS)throw error;
   onRetry(error,attempt);
  }
 }
 throw Error('Unreachable retention checkpoint');
}
