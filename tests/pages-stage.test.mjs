import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,readdirSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

const cli=fileURLToPath(new URL('../scripts/stage-pages.mjs',import.meta.url));
const commit='0123456789abcdef0123456789abcdef01234567';
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'plotjs-pages-'));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 mkdirSync(join(root,'demo'));mkdirSync(join(root,'dist'));
 const demo='<script type="module">import "../dist/index.js";</script>';
 writeFileSync(join(root,'demo','index.html'),demo);
 for(const name of ['index','canvas','svg','interaction','dependency'])writeFileSync(join(root,'dist',name+'.js'),`export const value = ${JSON.stringify(name)};`);
 writeFileSync(join(root,'LICENSE'),'MIT fixture');
 writeFileSync(join(root,'private-not-for-site.txt'),'not site content');
 const site=join(root,'site');
 const run=(sourceCommit=commit)=>spawnSync(process.execPath,[cli,site,sourceCommit],{cwd:root,encoding:'utf8'});
 return {root,site,demo,run};
}

test('Pages staging publishes the unchanged demo and its local module graph under a project URL',t=>{
 const {root,site,demo,run}=fixture(t),result=run();
 assert.ifError(result.error);assert.equal(result.status,0,result.stderr);
 assert.deepEqual(readdirSync(site).sort(),['.nojekyll','LICENSE','build-info.json','demo','dist','index.html']);
 const landing=readFileSync(join(site,'index.html'),'utf8');
 assert.match(landing,/href="\.\/demo\/index\.html"/);
 assert.match(landing,/content="0; url=\.\/demo\/index\.html"/);
 const demoUrl=new URL(landing.match(/href="([^"]+)"/)[1],'https://example.test/plotjs/');
 assert.equal(demoUrl.href,'https://example.test/plotjs/demo/index.html');
 const stagedDemo=readFileSync(join(site,'demo','index.html'),'utf8');
 assert.equal(stagedDemo,demo);
 const moduleUrl=new URL(stagedDemo.match(/import "([^"]+)"/)[1],demoUrl);
 assert.equal(moduleUrl.href,'https://example.test/plotjs/dist/index.js');
 assert.equal(readFileSync(join(site,'LICENSE'),'utf8'),'MIT fixture');
 for(const name of readdirSync(join(root,'dist')))assert.deepEqual(readFileSync(join(site,'dist',name)),readFileSync(join(root,'dist',name)));
});


test('Pages staging fails before publication when a required build entry is missing',t=>{
 const {root,site,run}=fixture(t);
 rmSync(join(root,'dist','svg.js'));
 const result=run();assert.ifError(result.error);
 assert.equal(result.status,1);assert.match(result.stderr,/svg\.js/);
 assert.equal(existsSync(site),false);
});

test('Pages staging refuses to overwrite an existing destination',t=>{
 const {site,run}=fixture(t);
 mkdirSync(site);writeFileSync(join(site,'keep.txt'),'keep');
 const result=run();assert.ifError(result.error);
 assert.equal(result.status,1);assert.match(result.stderr,/EEXIST/);
 assert.deepEqual(readdirSync(site),['keep.txt']);
 assert.equal(readFileSync(join(site,'keep.txt'),'utf8'),'keep');
});

test('Pages artifact exposes the exact supplied source revision',t=>{
 const {site,run}=fixture(t),result=run();
 assert.ifError(result.error);assert.equal(result.status,0,result.stderr);
 assert.deepEqual(JSON.parse(readFileSync(join(site,'build-info.json'),'utf8')),{commit});
});

test('Pages staging rejects abbreviated or malformed source revisions without creating a site',t=>{
 const {site,run}=fixture(t);
 for(const source of ['','0123456','g123456789abcdef0123456789abcdef01234567',commit+'0',commit+'\n']){
  const result=run(source);
  assert.ifError(result.error);assert.equal(result.status,1,source);
  assert.match(result.stderr,/source-commit/);
  assert.equal(existsSync(site),false);
 }
});
