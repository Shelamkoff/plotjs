import assert from 'node:assert/strict';

const [site,expected,...extra]=process.argv.slice(2);
if(!site||expected?.length!==40||!/^[0-9a-f]{40}$/.test(expected)||extra.length)throw Error('Usage: node scripts/check-pages-revision.mjs <site-url/> <source-commit>');
const base=new URL(site);
if(!['http:','https:'].includes(base.protocol)||!base.pathname.endsWith('/')||base.search||base.hash)throw Error('Expected HTTP(S) project URL with trailing slash');
const url=new URL('build-info.json',base);
const response=await fetch(url,{headers:{'Cache-Control':'no-cache'},redirect:'error',signal:AbortSignal.timeout(10000)});
assert.ok(response.ok,'Pages revision HTTP '+response.status);
const actual=await response.json();
assert.deepEqual(actual,{commit:expected},'Pages source revision mismatch');
console.log('PLOTJS_PAGES_REVISION '+JSON.stringify({site:base.href,commit:actual.commit}));
