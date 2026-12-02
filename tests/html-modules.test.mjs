import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';

// Browser smoke fixtures are not imported by the Node unit tests. Parse their
// real inline ESM source as a separate regression gate, even without Chromium.
for(const file of ['../demo/index.html','./browser.html'])test(`inline modules parse: ${file}`,()=>{
 const html=readFileSync(new URL(file,import.meta.url),'utf8');
 const modules=[...html.matchAll(/<script\b[^>]*\btype\s*=\s*["']module["'][^>]*>([\s\S]*?)<\/script\s*>/gi)];
 assert.ok(modules.length>0,'Expected at least one inline ESM script');
 for(const [,source] of modules){
  const result=spawnSync(process.execPath,['--input-type=module','--check'],{input:source,encoding:'utf8'});
  assert.equal(result.status,0,result.error?.message??result.stderr);
 }
});
