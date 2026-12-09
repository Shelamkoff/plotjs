import {readFileSync,appendFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

/** Explicit groups keep related witnesses together. Validate against the
 * actual runner's catalogue, not a second hand-maintained ID list. */
export function validateMutationPlan(ids,groups){
 if(!Array.isArray(ids)||ids.length===0||ids.some(id=>typeof id!=='string'||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)))
  throw Error('Invalid mutation catalogue');
 if(new Set(ids).size!==ids.length)throw Error('Duplicate mutation catalogue ID');
 if(!Array.isArray(groups)||groups.length===0||groups.length>256)throw Error('Invalid mutation matrix size');
 const known=new Set(ids),scheduled=new Set();
 for(const group of groups){
  if(typeof group!=='string'||!group||group!==group.trim()||/[^a-z0-9 -]| {2}/.test(group))throw Error('Invalid mutation group');
  for(const id of group.split(' ')){
   if(!known.has(id))throw Error('Unknown scheduled mutant '+id);
   if(scheduled.has(id))throw Error('Duplicate scheduled mutant '+id);
   scheduled.add(id);
  }
 }
 const missing=ids.filter(id=>!scheduled.has(id));
 if(missing.length)throw Error('Unscheduled mutants: '+missing.join(', '));
 return groups.slice();
}
function main(){
 const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
 const script=join(root,'scripts/mutation-check.mjs');
 const groups=JSON.parse(readFileSync(join(root,'scripts/quality-mutation-groups.json'),'utf8'));
 const ids=execFileSync(process.execPath,[script,'--list'],{cwd:root,encoding:'utf8'}).trim().split(/\r?\n/);
 const plan=validateMutationPlan(ids,groups);
 // Also check exact source matches and witness availability before
 // starting expensive matrix jobs.
 execFileSync(process.execPath,[script,'--validate'],{cwd:root,stdio:'inherit'});
 console.log('PLOTJS_MUTATION_PLAN '+JSON.stringify({mutants:ids.length,groups:plan.length,complete:true}));
 if(process.env.GITHUB_OUTPUT)appendFileSync(process.env.GITHUB_OUTPUT,'groups='+JSON.stringify(plan)+'\n');
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)main();
