import assert from 'node:assert/strict';
import {readdirSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve,dirname,relative,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';
import {runTestEvidence,requirePassingEvidence} from './test-run-evidence.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const output=resolve(process.argv[2]??'test-audit-results');
mkdirSync(output,{recursive:true});
const paths=readdirSync(resolve(root,'tests'),{withFileTypes:true}).filter(e=>e.isFile()&&e.name.endsWith('.test.mjs')).map(e=>'tests/'+e.name).sort();
const publicEntries=new Set(['../dist/index.js','../dist/canvas.js','../dist/svg.js','../dist/interaction.js']);

function inspect(file){
 const ast=ts.createSourceFile(file,readFileSync(resolve(root,file),'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
 assert.equal(ast.parseDiagnostics.length,0,'Unparseable test file: '+file);
 const imports=new Set(),candidates=[];
 const testNames=new Set(),assertNames=new Set();
 const line=n=>ast.getLineAndCharacterOfPosition(n.getStart(ast)).line+1;
 function flag(kind,n){candidates.push({kind,line:line(n),text:n.getText(ast).slice(0,240)});}
 for(const n of ast.statements)if(ts.isImportDeclaration(n)&&ts.isStringLiteral(n.moduleSpecifier)){
  const specifier=n.moduleSpecifier.text;imports.add(specifier);
  const c=n.importClause;
  if(specifier==='node:test'){
   if(c?.name)testNames.add(c.name.text);
   if(c?.namedBindings&&ts.isNamedImports(c.namedBindings))for(const e of c.namedBindings.elements)if(['test','it','describe','suite'].includes((e.propertyName??e.name).text))testNames.add(e.name.text);
  }
  if(['node:assert','node:assert/strict','assert','assert/strict'].includes(specifier)){
   if(c?.name)assertNames.add(c.name.text);
   if(c?.namedBindings&&ts.isNamespaceImport(c.namedBindings))assertNames.add(c.namedBindings.name.text);
  }
 }
 function visit(n){
  if(ts.isCallExpression(n)){
   const e=n.expression;
   if(e.kind===ts.SyntaxKind.ImportKeyword&&n.arguments.length===1&&ts.isStringLiteral(n.arguments[0]))imports.add(n.arguments[0].text);
   if(ts.isPropertyAccessExpression(e)){
    const object=e.expression.getText(ast),name=e.name.text;
    if(testNames.has(object)&&['skip','only','todo'].includes(name))flag('registration-modifier',n);
    if(assertNames.has(object)){
     if(['throws','rejects'].includes(name)&&n.arguments.length===1)flag('exception-without-matcher',n);
     if(['equal','strictEqual','deepEqual','deepStrictEqual'].includes(name)&&n.arguments.length>=2){
      const [a,b]=n.arguments;
      if(ts.isIdentifier(a)&&ts.isIdentifier(b)&&a.text===b.text)flag('same-identifier-comparison',n);
     }
    }
    if(object==='Math'&&name==='random')flag('unseeded-random',n);
   }
  }
  if(ts.isCatchClause(n)&&n.block.statements.length===0)flag('empty-catch',n);
  if(ts.isContinueStatement(n))flag('conditional-case-exclusion',n);
  ts.forEachChild(n,visit);
 }
 visit(ast);
 const modules=[...imports].sort();
 const directInternal=modules.filter(m=>m.startsWith('../dist/')&&!publicEntries.has(m));
 const experiment=modules.some(m=>m.startsWith('../benchmarks/'));
 const infrastructure=modules.some(m=>m.startsWith('../scripts/'));
 // Import classification is a review aid, never a quality score:
 // a public-only test can still be weak or rely on another production
 // implementation, and an internal test can protect a justified invariant.
 const category=experiment?'experimental-helper':infrastructure?'verification-infrastructure':directInternal.length?'library-internal-or-mixed':'library-public-or-host';
 return {file,category,imports:modules,directInternal,candidates};
}
const inventory=paths.map(inspect);
const result=runTestEvidence(root,paths,{timeout:600000,concurrency:4,extraArgs:['--experimental-test-coverage','--test-coverage-include=dist/*.js']});
const report=requirePassingEvidence(result);
assert.equal(report.coverageEvents,1,'Expected actual Node coverage event');
assert.ok(report.coverage?.files?.length,'Missing coverage measurements');
const normal=p=>relative(root,resolve(root,p)).split(sep).join('/');
const expectedModules=readdirSync(resolve(root,'dist'),{withFileTypes:true}).filter(e=>e.isFile()&&e.name.endsWith('.js')).map(e=>'dist/'+e.name).sort();
const files=report.coverage.files.map(f=>({...f,path:normal(f.path)}));
assert.equal(new Set(files.map(f=>f.path)).size,files.length);
assert.ok(files.every(f=>expectedModules.includes(f.path)),'Coverage include matched non-library files');
const unobserved=expectedModules.filter(p=>!files.some(f=>f.path===p));
const counts={};
for(const entry of inventory){
 const actual=report.files.find(f=>f.file===entry.file);
 assert.ok(actual,'Missing execution evidence for '+entry.file);
 entry.executedTests=actual.counts.tests;
 const total=counts[entry.category]??={files:0,tests:0};
 total.files++;total.tests+=entry.executedTests;
}
const findings={};
for(const entry of inventory)for(const c of entry.candidates)findings[c.kind]=(findings[c.kind]??0)+1;
const coverage={node:process.version,scope:'observed compiled library modules, all executed Node tests',totals:report.coverage.totals,
 expectedModules:expectedModules.length,observedModules:files.length,unobserved,files};
const summary={node:process.version,files:paths.length,tests:report.summary.counts.tests,counts,findings,
 coverage:{...coverage,files:undefined},complete:true};
writeFileSync(resolve(output,'inventory.json'),JSON.stringify(inventory,null,2)+'\n');
writeFileSync(resolve(output,'execution.json'),JSON.stringify({summary:report.summary,files:report.files,cases:report.cases},null,2)+'\n');
writeFileSync(resolve(output,'coverage.json'),JSON.stringify(coverage,null,2)+'\n');
writeFileSync(resolve(output,'summary.json'),JSON.stringify(summary,null,2)+'\n');
console.log('PLOTJS_TEST_AUDIT '+JSON.stringify(summary));
