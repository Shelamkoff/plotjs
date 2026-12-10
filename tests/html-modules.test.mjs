import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import ts from 'typescript';

// Parse actual inline modules without executing browser-only host code.
// Syntax validation alone cannot detect imports of removed named exports.
function checkSyntax(source){
 const result=spawnSync(process.execPath,['--input-type=module','--check'],{input:source,encoding:'utf8'});
 assert.ifError(result.error);assert.equal(result.signal,null);
 assert.equal(result.status,0,result.stderr);
}
async function checkLocalImports(source,document){
 const ast=ts.createSourceFile('inline.mjs',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
 assert.equal(ast.parseDiagnostics.length,0);
 let local=0;
 for(const node of ast.statements){
  if(!ts.isImportDeclaration(node)||!ts.isStringLiteral(node.moduleSpecifier))continue;
  const path=node.moduleSpecifier.text;
  if(!path.startsWith('./')&&!path.startsWith('../'))continue;
  const namespace=await import(new URL(path,document).href);
  const clause=node.importClause;
  if(clause?.name)assert.ok(Object.hasOwn(namespace,'default'),'Missing default export from '+path);
  const bindings=clause?.namedBindings;
  if(bindings&&ts.isNamedImports(bindings))for(const item of bindings.elements){
   const name=(item.propertyName??item.name).text;
   assert.ok(Object.hasOwn(namespace,name),'Missing named export '+name+' from '+path);
  }
  local++;
 }
 return local;
}
for(const file of ['../demo/index.html','./browser.html'])test(`inline modules parse and link local imports: ${file}`,async()=>{
 const document=new URL(file,import.meta.url),html=readFileSync(document,'utf8');
 const modules=[...html.matchAll(/<script\b[^>]*\btype\s*=\s*["']module["'][^>]*>([\s\S]*?)<\/script\s*>/gi)];
 assert.ok(modules.length>0,'Expected at least one inline ESM script');
 let linked=0;
 for(const [,source] of modules){checkSyntax(source);linked+=await checkLocalImports(source,document);}
 assert.ok(linked>0,'Expected actual local library imports');
});
test('inline module gate rejects invalid syntax and a missing named import independently',async()=>{
 assert.throws(()=>checkSyntax('export const invalid = ;'),{code:'ERR_ASSERTION'});
 const document=new URL('../demo/index.html',import.meta.url);
 const valid="import { ColumnarData as Data } from '../dist/index.js';";
 checkSyntax(valid);assert.equal(await checkLocalImports(valid,document),1);
 const invalid="import { __plotjs_missing_test_export__ as Data } from '../dist/index.js';";
 checkSyntax(invalid);
 await assert.rejects(checkLocalImports(invalid,document),{code:'ERR_ASSERTION',message:'Missing named export __plotjs_missing_test_export__ from ../dist/index.js'});
});
