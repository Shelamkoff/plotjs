import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {compareReleasePreviews} from '../scripts/compare-release-previews.mjs';

const manifest={name:'plotjs',version:'0.1.0-alpha.113',private:true,devDependencies:{typescript:'5.8.3'}};
const commit='a'.repeat(40),filename='plotjs-0.1.0-alpha.113.tgz';
const bytes=Buffer.from('synthetic package archive');
async function writePreview(dir,major,content=bytes,changes={}){
 const sha256=createHash('sha256').update(content).digest('hex');
 const integrity='sha512-'+createHash('sha512').update(content).digest('base64');
 const report={package:'plotjs',version:'0.1.0-alpha.113',filename,commit,node:'v'+major+'.1.0',npm:major===22?'10.9.9':'11.19.1',typescript:'Version 5.8.3',bytes:content.length,sha256,integrity,private:true,exact:true,repeatByteIdentical:true,files:321,...changes};
 await writeFile(join(dir,filename),content);
 await writeFile(join(dir,'verification.json'),JSON.stringify(report));
 await writeFile(join(dir,'SHA256SUMS'),sha256+'  '+filename+'\n');
 return report;
}
async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'plotjs-preview-parity-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const a=join(root,'22'),b=join(root,'24');await Promise.all([mkdir(a),mkdir(b)]);
 const reports=await Promise.all([writePreview(a,22),writePreview(b,24)]);
 return {a,b,reports,compare:()=>compareReleasePreviews(a,b,manifest,commit)};
}

test('cross-runtime preview gate checks the actual bytes and accepts different Node/npm versions',async t=>{
 const f=await fixture(t),result=await f.compare();
 assert.deepEqual(result,{commit,package:manifest.name,version:manifest.version,filename,bytes:bytes.length,sha256:f.reports[0].sha256,integrity:f.reports[0].integrity,toolchains:[{node:'v22.1.0',npm:'10.9.9',typescript:'Version 5.8.3'},{node:'v24.1.0',npm:'11.19.1',typescript:'Version 5.8.3'}],byteIdentical:true,private:true});
});
test('individually valid but different previews cannot pass cross-runtime parity',async t=>{
 const f=await fixture(t);await writePreview(f.b,24,Buffer.from('different package bytes'));
 await assert.rejects(f.compare(),/Archive bytes differ/);
});
test('each archive must independently match both reported digests and checksum record',async t=>{
 const f=await fixture(t);await writeFile(join(f.b,filename),Buffer.from('tampered package archive'));
 await assert.rejects(f.compare(),/Archive (size|SHA-256) mismatch/);
 await writePreview(f.b,24,bytes,{integrity:'sha512-forged'});
 await assert.rejects(f.compare(),/Archive integrity mismatch/);
 await writePreview(f.b,24);await writeFile(join(f.b,'SHA256SUMS'),'incorrect checksum\n');
 await assert.rejects(f.compare(),/Checksum record mismatch/);
});
test('preview identity, revision, toolchain and private guard are mandatory',async t=>{
 const f=await fixture(t);
 for(const [changes,message] of [[{commit:'b'.repeat(40)},/Source revision mismatch/],[{filename:'../other.tgz'},/Archive name mismatch/],[{package:'other'},/Package name mismatch/],[{version:'1.0.0'},/Package version mismatch/],[{node:'v22.1.0'},/Node major mismatch/],[{typescript:'Version 5.9.0'},/Compiler mismatch/],[{private:false},/Private preview required/],[{exact:false},/Verified preview required/],[{repeatByteIdentical:false},/Verified preview required/]]){
  await writePreview(f.b,24,bytes,changes);await assert.rejects(f.compare(),message);
 }
 await writePreview(f.b,24);
 await assert.rejects(compareReleasePreviews(f.a,f.b,{...manifest,private:false},commit),/Private checkout required/);
});
test('matching archives cannot conceal mismatched verification results or a missing artifact',async t=>{
 const f=await fixture(t);await writePreview(f.b,24,bytes,{files:322});
 await assert.rejects(f.compare(),/Verification reports differ/);
 await writePreview(f.b,24);await rm(join(f.b,filename));
 await assert.rejects(f.compare(),{code:'ENOENT'});
});
