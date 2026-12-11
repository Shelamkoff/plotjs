import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join,resolve,basename} from 'node:path';
import {pathToFileURL} from 'node:url';

async function readPreview(dir,major,manifest,commit,filename){
 const report=JSON.parse(await readFile(join(dir,'verification.json'),'utf8'));
 assert.equal(report.package,manifest.name,'Package name mismatch');
 assert.equal(report.version,manifest.version,'Package version mismatch');
 assert.equal(report.commit,commit,'Source revision mismatch');
 assert.equal(report.filename,filename,'Archive name mismatch');
 assert.match(report.node,new RegExp('^v'+major+'\\.\\d+\\.\\d+$'),'Node major mismatch');
 assert.match(report.npm,/^\d+\.\d+\.\d+$/,'Invalid npm version');
 assert.equal(report.typescript,'Version '+manifest.devDependencies.typescript,'Compiler mismatch');
 assert.equal(report.private,true,'Private preview required');
 assert.ok(report.exact===true&&report.repeatByteIdentical===true,'Verified preview required');
 const bytes=await readFile(join(dir,filename));
 assert.ok(bytes.length>0&&report.bytes===bytes.length,'Archive size mismatch');
 const sha256=createHash('sha256').update(bytes).digest('hex');
 const integrity='sha512-'+createHash('sha512').update(bytes).digest('base64');
 assert.equal(report.sha256,sha256,'Archive SHA-256 mismatch');
 assert.equal(report.integrity,integrity,'Archive integrity mismatch');
 assert.equal(await readFile(join(dir,'SHA256SUMS'),'utf8'),sha256+'  '+filename+'\n','Checksum record mismatch');
 return {report,bytes};
}

// Read-only release evidence gate. Neither publication nor manifest mutation
// is allowed here. Verify the actual downloaded bytes, not just two reports.
export async function compareReleasePreviews(node22Dir,node24Dir,manifest,commit){
 assert.equal(manifest.private,true,'Private checkout required');
 assert.match(commit,/^[0-9a-f]{40}$/,'Expected exact source revision');
 assert.equal(manifest.name,'plotjs','Unexpected package name');
 assert.match(manifest.version,/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/,'Invalid package version');
 const filename=manifest.name+'-'+manifest.version+'.tgz';
 assert.equal(basename(filename),filename,'Invalid archive filename');
 const [a,b]=await Promise.all([
  readPreview(node22Dir,22,manifest,commit,filename),readPreview(node24Dir,24,manifest,commit,filename)
 ]);
 assert.ok(a.bytes.equals(b.bytes),'Archive bytes differ between Node 22 and 24');
 const {node:nodeA,npm:npmA,...restA}=a.report,{node:nodeB,npm:npmB,...restB}=b.report;
 assert.deepEqual(restA,restB,'Verification reports differ between Node 22 and 24');
 return {commit,package:manifest.name,version:manifest.version,filename,bytes:a.bytes.length,sha256:a.report.sha256,integrity:a.report.integrity,toolchains:[{node:nodeA,npm:npmA,typescript:a.report.typescript},{node:nodeB,npm:npmB,typescript:b.report.typescript}],byteIdentical:true,private:true};
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [commit,node22Dir,node24Dir]=process.argv.slice(2);
 assert.equal(process.argv.length,5,'Usage: compare-release-previews.mjs COMMIT NODE22_DIR NODE24_DIR');
 const manifest=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8'));
 const result=await compareReleasePreviews(node22Dir,node24Dir,manifest,commit);
 console.log('PLOTJS_RELEASE_PARITY '+JSON.stringify(result));
}
