import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {collectPublicSignatures,declarationChanges} from '../scripts/public-api-signatures.mjs';

const manifest={type:'module',exports:{'.':{types:'./dist/index.d.ts',import:'./dist/index.js'}}};
const declarations={
 'index.d.ts':"export { make, Handle } from './api.js'; export type { Options } from './options.js';",
 'api.d.ts':"import type { Options } from './options.js'; export declare function make<T extends Options>(options: T): Handle<T>; export declare class Handle<T extends Options> { private cache; constructor(value: T); readonly value: T; update(next: T): void; }",
 'options.d.ts':"interface Detail { readonly id: string; } export interface Options { readonly detail: Detail; flag?: boolean; } export interface Unused { other: number; }"
};
function build(changes={}){
 const root=mkdtempSync(join(tmpdir(),'plotjs-signatures-'));
 try{
  mkdirSync(join(root,'dist'));
  writeFileSync(join(root,'package.json'),JSON.stringify(manifest));
  for(const [name,source] of Object.entries({...declarations,...changes})){
   const path=join(root,'dist',name);
   mkdirSync(dirname(path),{recursive:true});writeFileSync(path,source);
  }
  return collectPublicSignatures(root,manifest);
 }finally{rmSync(root,{recursive:true,force:true});}
}
test('public declaration graph ignores unrelated internals, comments and private field details',()=>{
 const before=build(),after=build({
  'api.d.ts':"// unrelated comment\n"+declarations['api.d.ts'].replace('private cache;','private newCache; private scratch;'),
  'options.d.ts':declarations['options.d.ts'].replace('other: number','other: string')
 });
 assert.deepEqual(declarationChanges(before,after),[]);
 assert.deepEqual(Object.keys(before.roots),['.:Handle','.:Options','.:make']);
 assert.ok(Object.keys(before.declarations).includes('dist/options.d.ts#Detail'));
 assert.ok(!Object.keys(before.declarations).some(key=>key.endsWith('#Unused')));
});
test('public declaration graph detects transitive types, readonly/optional flags and generic signatures',()=>{
 const before=build();
 for(const [file,source,expected] of [
  ['options.d.ts',declarations['options.d.ts'].replace('id: string','id: number'),'dist/options.d.ts#Detail'],
  ['options.d.ts',declarations['options.d.ts'].replace('flag?: boolean','flag: boolean'),'dist/options.d.ts#Options'],
  ['options.d.ts',declarations['options.d.ts'].replace('readonly detail','detail'),'dist/options.d.ts#Options'],
  ['api.d.ts',declarations['api.d.ts'].replace('update(next: T): void','update(next: T): boolean'),'dist/api.d.ts#Handle'],
  ['api.d.ts',declarations['api.d.ts'].replace('constructor(value: T)','private constructor(value: T)'),'dist/api.d.ts#Handle'],
  ['api.d.ts',declarations['api.d.ts'].replace('private cache; ',''),'dist/api.d.ts#Handle'],
  ['api.d.ts',declarations['api.d.ts'].replace('make<T extends Options>','make<T extends Options & { flag: true }>'),'dist/api.d.ts#make'],
  ['api.d.ts',declarations['api.d.ts'].replace('options: T): Handle<T>;','options: T): Handle<T>; export declare function make(options: Options, force: boolean): Handle<Options>;'),'dist/api.d.ts#make']
 ]){
  assert.ok(declarationChanges(before,build({[file]:source})).some(c=>c.key===expected&&c.kind==='changed'),expected);
 }
});
test('public declaration graph detects export removals and resolves recursive referenced aliases',()=>{
 const before=build(),removed=build({'index.d.ts':"export { Handle } from './api.js'; export type { Options } from './options.js';"});
 assert.ok(declarationChanges(before,removed).some(c=>c.category==='roots'&&c.key==='.:make'&&c.kind==='removed'));
 const recursive=build({'options.d.ts':"interface Detail { next?: Detail; readonly id: string; } export interface Options { readonly detail: Detail; flag?: boolean; }"});
 assert.ok(declarationChanges(before,recursive).some(c=>c.key==='dist/options.d.ts#Detail'&&c.kind==='changed'));
});

test('external declaration dependencies are terminal even inside the checkout',()=>{
 const fixture={
  'index.d.ts':"import type { Remote } from 'remote-types'; export interface ExternalOptions { remote: Remote; element: HTMLElement; }",
  '../node_modules/remote-types/package.json':JSON.stringify({name:'remote-types',type:'module',types:'index.d.ts'}),
  '../node_modules/remote-types/index.d.ts':"export interface Remote { value: number; }"
 };
 const before=build(fixture);
 assert.deepEqual(Object.keys(before.declarations),['dist/index.d.ts#ExternalOptions']);
 const after=build({...fixture,'../node_modules/remote-types/index.d.ts':"export interface Remote { value: string; }"});
 assert.deepEqual(declarationChanges(before,after),[]);
});
