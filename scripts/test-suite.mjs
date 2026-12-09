import {readdirSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runTestEvidence,requirePassingEvidence} from './test-run-evidence.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const files=readdirSync(resolve(root,'tests'),{withFileTypes:true}).filter(e=>e.isFile()&&e.name.endsWith('.test.mjs')).map(e=>'tests/'+e.name).sort();
const result=runTestEvidence(root,files,{timeout:600000,concurrency:4});
const report=requirePassingEvidence(result);
console.log('PLOTJS_TEST_DISCOVERY '+JSON.stringify({files:files.length,tests:report.summary.counts.tests,
 passed:report.summary.counts.passed,failed:report.summary.counts.failed,skipped:report.summary.counts.skipped,
 todo:report.summary.counts.todo,cancelled:report.summary.counts.cancelled,complete:true}));
