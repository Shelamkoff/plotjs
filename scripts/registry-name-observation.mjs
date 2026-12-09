import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
const manifest=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));
const output=process.argv[2];
if(!output)throw Error('Expected observation output path');
const registry='https://registry.npmjs.org';
const result={name:manifest.name,registry,observedAt:new Date().toISOString(),status:'unverified'};
try{
 // Public unauthenticated GET only. A 404 is not a reservation or
 // proof that npm permits registration of this spelling.
 const response=await fetch(registry+'/'+encodeURIComponent(manifest.name),{
  headers:{accept:'application/vnd.npm.install-v1+json'},redirect:'error',signal:AbortSignal.timeout(10000)
 });
 result.httpStatus=response.status;
 if(response.status===404)result.status='not-found-public';
 else if(response.ok){
  const metadata=await response.json();
  if(metadata.name===manifest.name){
   result.status='exists-public';result.latest=metadata['dist-tags']?.latest??null;
  }else result.reason='unexpected metadata identity';
 }else result.reason='registry returned non-success status';
}catch(error){result.reason=String(error.message??error).slice(0,400);}
writeFileSync(resolve(output),JSON.stringify(result,null,2)+'\n');
console.log('PLOTJS_REGISTRY_OBSERVATION '+JSON.stringify(result));
