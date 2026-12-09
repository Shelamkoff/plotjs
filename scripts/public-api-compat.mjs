import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {collectPublicSignatures,declarationChanges} from './public-api-signatures.mjs';

// Intentionally pinned review boundary, not the current parent commit.
// Advance only as an explicit API-review decision.
const baseline='5a8d251373e5f383a3d998987b87343b92f3e62a';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const temp=mkdtempSync(join(tmpdir(),'plotjs-api-baseline-'));
try{
 const archive=execFileSync('git',['archive','--format=tar',baseline,'src','tsconfig.json','package.json'],{cwd:root,maxBuffer:32*1024*1024});
 execFileSync('tar',['-xf','-','-C',temp],{input:archive});
 const compiler=join(root,'node_modules/typescript/bin/tsc');
 execFileSync(process.execPath,[compiler,'-p',join(temp,'tsconfig.json'),'--emitDeclarationOnly','--declarationMap','false','--sourceMap','false'],{cwd:temp,stdio:'inherit'});
 const readManifest=dir=>JSON.parse(readFileSync(join(dir,'package.json'),'utf8'));
 const prior=collectPublicSignatures(temp,readManifest(temp));
 const current=collectPublicSignatures(root,readManifest(root));
 const changes=declarationChanges(prior,current);
 console.log('PLOTJS_API_COMPAT '+JSON.stringify({baseline,publicNames:Object.keys(current.roots).length,
  reachableDeclarations:Object.keys(current.declarations).length,changes,exact:changes.length===0}));
 assert.equal(changes.length,0,'Public declaration graph changed; explicit API review required');
}finally{rmSync(temp,{recursive:true,force:true});}
