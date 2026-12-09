import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import ts from 'typescript';

/** Verify package entry declarations using TypeScript's semantic export
 * table rather than parsing source text or merely compiling examples.
 * Runtime exports are independently checked in the installed consumer. */
export function verifyDeclarationExports(installed,manifest,inventory){
 const specs=Object.entries(inventory);
 assert.deepEqual(Object.keys(manifest.exports).sort(),specs.map(([,entry])=>entry.subpath).sort(),'Public package subpaths');
 const paths=specs.map(([,entry])=>{
  const exported=manifest.exports[entry.subpath];
  assert.deepEqual(Object.keys(exported).sort(),['import','types'],'ESM export conditions');
  assert.equal(typeof exported.types,'string');
  assert.ok(exported.types.startsWith('./dist/')&&exported.types.endsWith('.d.ts'));
  return resolve(installed,exported.types);
 });
 const program=ts.createProgram(paths,{
  noEmit:true,strict:true,noUncheckedIndexedAccess:true,exactOptionalPropertyTypes:true,verbatimModuleSyntax:true,
  target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.NodeNext,moduleResolution:ts.ModuleResolutionKind.NodeNext,
  lib:['lib.es2022.d.ts','lib.dom.d.ts'],types:[]
 });
 const diagnostics=ts.getPreEmitDiagnostics(program);
 assert.equal(diagnostics.length,0,ts.formatDiagnosticsWithColorAndContext(diagnostics,{
  getCurrentDirectory:()=>installed,getCanonicalFileName:f=>f,getNewLine:()=> '\n'
 }));
 const checker=program.getTypeChecker();
 const results=[];
 for(const [i,[specifier,entry]] of specs.entries()){
  const source=program.getSourceFile(paths[i]);
  assert.ok(source,'Missing declaration entry '+specifier);
  const module=checker.getSymbolAtLocation(source);
  assert.ok(module,'Missing declaration module '+specifier);
  const values=[],types=[];
  for(const exported of checker.getExportsOfModule(module)){
   const symbol=exported.flags&ts.SymbolFlags.Alias?checker.getAliasedSymbol(exported):exported;
   const name=exported.getName();
   if(symbol.flags&ts.SymbolFlags.Value)values.push(name);
   if(symbol.flags&ts.SymbolFlags.Type)types.push(name);
   assert.ok(symbol.flags&(ts.SymbolFlags.Type|ts.SymbolFlags.Value),'Unexpected declaration export '+specifier+': '+name);
  }
  assert.deepEqual(values.sort(),entry.values.slice().sort(),specifier+' declaration values');
  assert.deepEqual(types.sort(),entry.types.slice().sort(),specifier+' declaration types');
  results.push({specifier,values:values.length,types:types.length});
 }
 return results;
}
