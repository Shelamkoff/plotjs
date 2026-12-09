import assert from 'node:assert/strict';
import {resolve,relative,sep,isAbsolute} from 'node:path';
import ts from 'typescript';

const options={
 noEmit:true,strict:true,noUncheckedIndexedAccess:true,exactOptionalPropertyTypes:true,verbatimModuleSyntax:true,
 target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.NodeNext,moduleResolution:ts.ModuleResolutionKind.NodeNext,
 lib:['lib.es2022.d.ts','lib.dom.d.ts'],types:[]
};
const printer=ts.createPrinter({removeComments:true,newLine:ts.NewLineKind.LineFeed});
function tokens(text){
 const scanner=ts.createScanner(ts.ScriptTarget.ES2022,true,ts.LanguageVariant.Standard,text),out=[];
 while(scanner.scan()!==ts.SyntaxKind.EndOfFileToken)out.push(scanner.getTokenText());
 return out.join(' ');
}
function topLevel(node){
 if(!node.parent)return false;
 if(ts.isSourceFile(node.parent))return true;
 return ts.isVariableDeclaration(node)&&ts.isVariableDeclarationList(node.parent)&&
  ts.isVariableStatement(node.parent.parent)&&ts.isSourceFile(node.parent.parent.parent);
}
function privateMember(node){return node.modifiers?.some(m=>m.kind===ts.SyntaxKind.PrivateKeyword)===true;}
function visibleDeclaration(node){
 if(!ts.isClassDeclaration(node))return {node,privateBrand:false};
 // Preserve constructor accessibility, protected API and the emitted
 // ECMAScript private brand. Private member implementation details are
 // not part of this comparison, but their nominal brand presence is.
 const members=node.members.filter(m=>!privateMember(m)||ts.isConstructorDeclaration(m));
 const privateBrand=members.length!==node.members.length;
 return {node:ts.factory.updateClassDeclaration(node,node.modifiers,node.name,node.typeParameters,node.heritageClauses,members),privateBrand};
}
function ordered(entries){return Object.fromEntries([...entries].sort(([a],[b])=>a<b?-1:a>b?1:0));}

/** A conservative declaration-graph baseline, not a SemVer classifier.
 * Traverse only actual public roots and local declarations they name;
 * compiler/DOM library symbols are terminal, using the pinned compiler.
 * This captures transitive structural types and overloads without
 * comparing every unrelated internal declaration or implementation body. */
export function collectPublicSignatures(root,manifest){
 root=resolve(root);
 const entries=Object.entries(manifest.exports).sort(([a],[b])=>a<b?-1:a>b?1:0);
 const paths=entries.map(([,e])=>resolve(root,e.types));
 const program=ts.createProgram(paths,options);
 const diagnostics=ts.getPreEmitDiagnostics(program);
 assert.equal(diagnostics.length,0,ts.formatDiagnosticsWithColorAndContext(diagnostics,{
  getCurrentDirectory:()=>root,getCanonicalFileName:f=>f,getNewLine:()=> '\n'
 }));
 const checker=program.getTypeChecker(),declarations=new Map(),roots=new Map(),visited=new Map();
 function localPath(source){
  // The working checkout contains the compiler's node_modules, while
  // the archived baseline does not. Compiler and external package
  // declarations are terminal in either location.
  if(program.isSourceFileDefaultLibrary(source)||program.isSourceFileFromExternalLibrary(source))return undefined;
  const path=relative(root,source.fileName);
  return path&&path!=='..'&&!path.startsWith('..'+sep)&&!isAbsolute(path)?path.split(sep).join('/'):undefined;
 }
 function resolveAlias(symbol){
  return symbol.flags&ts.SymbolFlags.Alias?checker.getAliasedSymbol(symbol):symbol;
 }
 function localDeclarations(symbol){
  return (symbol.declarations??[]).filter(d=>topLevel(d)&&localPath(d.getSourceFile())!==undefined);
 }
 function visitSymbol(symbol){
  symbol=resolveAlias(symbol);
  if(visited.has(symbol))return visited.get(symbol);
  const defs=localDeclarations(symbol);
  if(defs.length===0)return undefined;
  const key=localPath(defs[0].getSourceFile())+'#'+symbol.getName();
  assert.ok(!declarations.has(key),'Ambiguous declaration identity '+key);
  visited.set(symbol,key);
  const references=new Set(),parts=[];
  // Register before recursion; declarations can form cycles.
  declarations.set(key,undefined);
  for(const definition of defs){
   const {node,privateBrand}=visibleDeclaration(definition);
   const variable=ts.isVariableDeclaration(definition)
    ?(definition.parent.flags&ts.NodeFlags.Const?'const':definition.parent.flags&ts.NodeFlags.Let?'let':'var'):'';
   const source=definition.getSourceFile();
   parts.push({module:localPath(source),privateBrand,variable,signature:tokens(printer.printNode(ts.EmitHint.Unspecified,node,source))});
   function walk(n){
    if(ts.isIdentifier(n)){
     const referenced=checker.getSymbolAtLocation(n);
     if(referenced){
      const dep=visitSymbol(referenced);
      if(dep!==undefined&&dep!==key)references.add(dep);
     }
    }
    ts.forEachChild(n,walk);
   }
   walk(node);
  }
  declarations.set(key,{parts,references:[...references].sort()});
  return key;
 }
 for(const [i,[subpath]] of entries.entries()){
  const source=program.getSourceFile(paths[i]);
  assert.ok(source,'Missing declaration entry '+subpath);
  const module=checker.getSymbolAtLocation(source);
  assert.ok(module,'Missing declaration module '+subpath);
  for(const exported of checker.getExportsOfModule(module)){
   const key=visitSymbol(exported);
   assert.ok(key,'Unsupported external or non-top-level public declaration '+subpath+':'+exported.getName());
   roots.set(subpath+':'+exported.getName(),key);
  }
 }
 return {roots:ordered(roots),declarations:ordered(declarations)};
}
export function declarationChanges(before,after){
 const changes=[];
 for(const category of ['roots','declarations']){
  const a=before[category],b=after[category];
  for(const key of [...new Set([...Object.keys(a),...Object.keys(b)])].sort()){
   if(!Object.hasOwn(a,key))changes.push({category,key,kind:'added'});
   else if(!Object.hasOwn(b,key))changes.push({category,key,kind:'removed'});
   else if(JSON.stringify(a[key])!==JSON.stringify(b[key]))changes.push({category,key,kind:'changed'});
  }
 }
 return changes;
}
