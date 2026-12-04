import {spawnSync} from 'node:child_process';
if(!process.versions.node.startsWith('22.'))process.exit(0);
const checks=[['mutation',['scripts/mutation-check.mjs'],1200000],['browser-quick',['scripts/browser-load.mjs','--quick'],1200000]];
let failed=false;
for(const [name,args,timeout] of checks){
 const r=spawnSync(process.execPath,args,{stdio:'inherit',timeout,env:{...process.env,PLOTJS_CHROME_NO_SANDBOX:'1'}});
 console.log('PLOTJS_QUALITY '+JSON.stringify({name,status:r.status,signal:r.signal,error:r.error?.message??null}));
 if(r.status!==0)failed=true;
}
if(failed)process.exitCode=1;
