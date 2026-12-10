import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';

const exec=promisify(execFile);
const cli=fileURLToPath(new URL('../scripts/check-pages-revision.mjs',import.meta.url));
const commit='0123456789abcdef0123456789abcdef01234567';
async function fixture(t,status,body){
 const paths=[];
 const server=createServer((req,res)=>{
  paths.push(req.url);res.writeHead(status,{'Content-Type':'application/json'});res.end(body);
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const url='http://127.0.0.1:'+server.address().port+'/plotjs/';
 const run=()=>exec(process.execPath,[cli,url,commit],{timeout:15000});
 return {paths,run};
}

test('Pages verification accepts the expected revision at the project URL',async t=>{
 const {paths,run}=await fixture(t,200,JSON.stringify({commit}));
 const {stdout}=await run();
 assert.match(stdout,/PLOTJS_PAGES_REVISION/);
 assert.deepEqual(paths,['/plotjs/build-info.json']);
});

test('Pages verification rejects a stale revision even when the response is HTTP 200',async t=>{
 const {run}=await fixture(t,200,JSON.stringify({commit:'f'.repeat(40)}));
 await assert.rejects(run(),error=>error.code===1&&error.stderr.includes('Pages source revision mismatch'));
});

test('Pages verification rejects a missing revision response',async t=>{
 const {run}=await fixture(t,404,JSON.stringify({commit}));
 await assert.rejects(run(),error=>error.code===1&&error.stderr.includes('Pages revision HTTP 404'));
});

test('Pages verification rejects an invalid or incomplete revision document',async t=>{
 const {run}=await fixture(t,200,JSON.stringify({revision:commit}));
 await assert.rejects(run(),error=>error.code===1&&error.stderr.includes('Pages source revision mismatch'));
});
