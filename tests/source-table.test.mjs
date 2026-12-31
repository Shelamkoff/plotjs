import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,createSourceData} from '../dist/index.js';
import {mountSourceTable} from '../dist/interaction.js';
class Node {
 constructor(doc,tag){this.ownerDocument=doc;this.tagName=tag;this.children=[];this.attrs=new Map();this.listeners=new Map();this.hidden=false;this.textContent='';this.value='';}
 append(...nodes){for(const node of nodes){node.parent=this;this.children.push(node);}}
 replaceChildren(...nodes){this.children=[];for(const node of nodes)this.append(...(node.isFragment?node.children:[node]));}
 remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);this.parent=undefined;}
 setAttribute(k,v){this.attrs.set(k,v);}
 getAttribute(k){return this.attrs.get(k)??null;}
 addEventListener(type,fn){this.listeners.set(type,fn);}
 removeEventListener(type,fn){if(this.listeners.get(type)===fn)this.listeners.delete(type);}
 get valueAsNumber(){return this.value.trim()===''?NaN:Number(this.value);}
 focus(){this.ownerDocument.activeElement=this;}
 fire(type,extra={}){
  const event={target:this,defaultPrevented:false,preventDefault(){this.defaultPrevented=true;},...extra};
  this.listeners.get(type)?.(event);return event;
 }
}
function fixture(){
 const doc={createElement(tag){return new Node(doc,tag);},createTextNode(text){const n=new Node(doc,'#text');n.textContent=text;return n;},createDocumentFragment(){const n=new Node(doc,'fragment');n.isFragment=true;return n;}};
 return new Node(doc,'root');
}
function walk(n){return [n,...n.children.flatMap(walk)];}
const find=(n,k,v)=>walk(n).find(x=>x.getAttribute(k)===v);
const role=(n,v)=>find(n,'data-plotjs-role',v),action=(n,v)=>find(n,'data-plotjs-action',v);
const body=n=>walk(n).find(x=>x.tagName==='tbody');
const values=n=>body(n).children.map(row=>row.children.map(td=>td.textContent));
const source=n=>createSourceData({series:[{id:'a',label:'<b>literal</b>',kind:'line',data:Array.from({length:n},(_,i)=>({x:i===0?-0:i,y:i%2?null:i,size:i%3===0?0:undefined}))}],hiddenIds:['a']});
test('native source table paginates exact values with no hidden per-row DOM',()=>{
 const root=fixture(),data=source(7),table=mountSourceTable(data,root,{pageSize:3,labels:{hidden:'Oculto'}});
 const panel=role(root,'source-table'),input=role(panel,'source-jump'),position=role(panel,'source-position');
 assert.equal(panel.getAttribute('aria-label'),'Source data');assert.equal(table.getPage(),0);assert.equal(input.getAttribute('form'),'');
 assert.equal(position.textContent,'Page: 1 / 3 (1–3 / 7)');
 assert.deepEqual(values(panel),[['a','<b>literal</b>','Oculto','1','-0','0','0'],['a','<b>literal</b>','Oculto','2','1','—','—'],['a','<b>literal</b>','Oculto','3','2','2','—']]);
 assert.equal(find(panel,'data-plotjs-column','x').scope,'col');
 assert.equal(find(panel,'data-plotjs-column','value').hidden,true);
 action(panel,'previous').fire('click');assert.equal(table.getPage(),0);
 action(panel,'next').fire('click');assert.equal(table.getPage(),1);assert.equal(values(panel)[0][4],'3');
 action(panel,'last').fire('click');assert.equal(table.getPage(),2);assert.equal(values(panel).length,1);
 action(panel,'next').fire('click');assert.equal(table.getPage(),2);
 input.value='1';
 assert.equal(panel.fire('keydown',{target:input,key:'Enter',keyCode:229}).defaultPrevented,false);
 assert.equal(table.getPage(),2);
 assert.equal(panel.fire('keydown',{target:input,key:'Enter'}).defaultPrevented,true);assert.equal(table.getPage(),0);
 input.value='2';action(panel,'go').fire('click');assert.equal(table.getPage(),1);
 for(const invalid of ['','0','4','1.5','Infinity']){input.value=invalid;action(panel,'go').fire('click');assert.equal(table.getPage(),1);}
 for(const i of [-1,3,.5,NaN,Infinity,'0'])assert.throws(()=>table.goToPage(i),/outside current source range/);
 table.destroy();assert.equal(root.children.length,0);table.destroy();assert.throws(()=>table.getPage(),/destroyed/);
});
test('source table explicit updates clamp pages, switch schemas and preserve input draft',()=>{
 const root=fixture(),table=mountSourceTable(source(9),root,{pageSize:3});
 const panel=role(root,'source-table'),input=role(panel,'source-jump'),position=role(panel,'source-position');
 table.goToPage(2);input.focus();input.value='2';table.update(source(4));
 assert.equal(table.getPage(),1);assert.equal(position.textContent,'Page: 2 / 2 (4–4 / 4)');assert.equal(input.value,'2');
 table.update(createSourceData({data:[{id:'r',value:0},{id:'s',value:3}],hiddenIds:['r']}));
 assert.equal(table.getPage(),0);assert.deepEqual(values(panel),[['r','r','Hidden','1','0'],['s','s','Visible','2','3']]);
 assert.equal(find(panel,'data-plotjs-column','x').hidden,true);assert.equal(find(panel,'data-plotjs-column','value').hidden,false);
 table.update(source(0));assert.equal(table.getPage(),0);assert.equal(position.textContent,'No source observations.');assert.equal(values(panel).length,0);assert.equal(input.readOnly,true);assert.equal(input.value,'');assert.throws(()=>table.goToPage(0),/outside/);
 table.update(source(2));assert.equal(input.value,'1');assert.equal(input.readOnly,false);
 assert.equal(find(panel,'data-plotjs-column','x').hidden,false);assert.equal(find(panel,'data-plotjs-column','value').hidden,true);
 assert.equal(root.ownerDocument.activeElement,input);table.destroy();
});
test('a million immutable rows need only current-page reads and a bounded element tree',()=>{
 const n=1000000,columns=new ColumnarData({x:Float64Array.from({length:n},(_,i)=>i),y:new Float64Array(n).fill(1)});
 const data=createSourceData({series:[{id:'a',kind:'scatter',data:columns}]});
 const original=ColumnarData.prototype.at;let reads=0;
 ColumnarData.prototype.at=function(i){reads++;return original.call(this,i);};
 const root=fixture();let table;
 try{
  table=mountSourceTable(data,root,{pageSize:25});assert.equal(reads,25);
  const panel=role(root,'source-table'),count=walk(panel).length;
  table.goToPage(39999);assert.equal(reads,50);assert.equal(values(panel)[24][4],'999999');assert.equal(walk(panel).length,count);assert.ok(count<250);
  table.goToPage(0);assert.equal(reads,75);assert.equal(walk(panel).length,count);
 }finally{table?.destroy();ColumnarData.prototype.at=original;}
});
test('failed source read preserves prior page and reader even after preparing a different candidate row',()=>{
 const root=fixture(),table=mountSourceTable(source(7),root,{pageSize:3}),panel=role(root,'source-table');
 const position=role(panel,'source-position'),input=role(panel,'source-jump');
 const before=[
  ['a','<b>literal</b>','Hidden','4','3','—','0'],
  ['a','<b>literal</b>','Hidden','5','4','4','—'],
  ['a','<b>literal</b>','Hidden','6','5','—','—']
 ];
 const failure=new Error('read failure'),candidateReads=[];
 const bad={coordinateSystem:'cartesian',length:12,at(i){
  candidateReads.push(i);
  if(i===4)throw failure;
  return {kind:'cartesian',id:'candidate',label:'New source',visible:true,index:i,point:{x:100+i,y:200+i,size:1}};
 }};
 try{
  table.goToPage(1);assert.deepEqual(values(panel),before);
  input.focus();input.value='2';
  assert.throws(()=>table.update(bad),error=>error===failure);
  assert.deepEqual(candidateReads,[3,4]);
  assert.equal(table.getPage(),1);assert.deepEqual(values(panel),before);
  assert.equal(position.textContent,'Page: 2 / 3 (4–6 / 7)');
  assert.equal(input.value,'2');assert.equal(input.max,'3');
  // Navigating only to an index that the rejected adapter can also read
  // is not enough: the old and candidate values must be distinguishable.
  table.goToPage(2);
  assert.equal(table.getPage(),2);
  assert.deepEqual(values(panel),[['a','<b>literal</b>','Hidden','7','6','6','0']]);
  assert.equal(position.textContent,'Page: 3 / 3 (7–7 / 7)');
  table.goToPage(1);assert.deepEqual(values(panel),before);
  assert.deepEqual(candidateReads,[3,4],'navigation must use only the committed reader');
 }finally{table.destroy();}
});
test('reentrant source publication is rejected without replacing the committed reader',()=>{
 const root=fixture(),good=source(7),table=mountSourceTable(good,root,{pageSize:3}),panel=role(root,'source-table');
 const reads=[];
 const nested={coordinateSystem:'cartesian',length:12,at(i){reads.push(i);table.update(source(1));return good.at(i);}};
 try{
  table.goToPage(1);const before=values(panel);
  assert.throws(()=>table.update(nested),{name:'Error',message:'Source table is busy'});
  assert.deepEqual(reads,[3]);
  assert.equal(table.getPage(),1);assert.deepEqual(values(panel),before);
  table.goToPage(2);assert.deepEqual(values(panel),[['a','<b>literal</b>','Hidden','7','6','6','0']]);
  assert.deepEqual(reads,[3]);
 }finally{table.destroy();}
});
test('source table handles initialization and cleanup failures without leaking listeners or owned nodes',()=>{
 const root=fixture(),data=source(7);
 for(const pageSize of [0,251,.5,NaN,Infinity,null])assert.throws(()=>mountSourceTable(data,root,{pageSize}),/page size/);
 assert.throws(()=>mountSourceTable(data,root,{labels:{title:4}}),/label/);
 const append=root.append;root.append=function(...nodes){append.call(this,...nodes);throw Error('append failed');};
 assert.throws(()=>mountSourceTable(data,root),/append failed/);assert.equal(root.children.length,0);root.append=append;
 const table=mountSourceTable(data,root,{pageSize:3}),panel=role(root,'source-table'),button=action(panel,'next'),stale=button.listeners.get('click');
 button.removeEventListener=()=>{throw Error('remove failed');};
 assert.throws(()=>table.destroy(),/cleanup failed/);assert.equal(root.children.length,0);assert.equal(panel.listeners.size,0);assert.equal(action(panel,'first').listeners.size,0);
 stale({});table.destroy();assert.throws(()=>table.update(data),/destroyed/);
});
test('reentrant terminal destruction during a structural data read prevents candidate publication',()=>{
 const root=fixture(),good=source(7),table=mountSourceTable(good,root,{pageSize:3}),panel=role(root,'source-table'),before=values(panel);
 const next={coordinateSystem:'cartesian',length:7,at(i){table.destroy();return good.at(i);}};
 table.update(next);assert.equal(root.children.length,0);assert.deepEqual(values(panel),before);assert.throws(()=>table.getPage(),/destroyed/);
});

test('source table captures one reader per publication and retains it during pagination',()=>{
 const root=fixture();
 function tracked(snapshot){
  const reads={kind:0,length:0,method:0,rows:0};
  const data={
   get coordinateSystem(){assert.equal(++reads.kind,1);return snapshot.coordinateSystem;},
   get length(){assert.equal(++reads.length,1);return snapshot.length;},
   get at(){assert.equal(++reads.method,1);return function(i){assert.equal(this,data);reads.rows++;return snapshot.at(i);};}
  };
  return {data,reads};
 }
 const first=tracked(source(7)),table=mountSourceTable(first.data,root,{pageSize:3}),panel=role(root,'source-table');
 assert.deepEqual(first.reads,{kind:1,length:1,method:1,rows:3});
 table.goToPage(2);assert.equal(values(panel)[0][4],'6');
 action(panel,'previous').fire('click');
 assert.deepEqual(first.reads,{kind:1,length:1,method:1,rows:7});
 const second=tracked(createSourceData({data:[{id:'r',value:2}]}));
 table.update(second.data);assert.equal(table.getPage(),0);
 assert.deepEqual(values(panel),[['r','r','Visible','1','2']]);
 table.goToPage(0);
 assert.deepEqual(second.reads,{kind:1,length:1,method:1,rows:2});
 assert.deepEqual(first.reads,{kind:1,length:1,method:1,rows:7});
 table.destroy();
});
test('invalid replacement metadata cannot change committed table or reader',()=>{
 const root=fixture(),table=mountSourceTable(source(7),root,{pageSize:3}),panel=role(root,'source-table');
 table.goToPage(1);const before=values(panel);
 for(const data of [null,{coordinateSystem:'unknown',length:0,at(){}},{coordinateSystem:'radial',length:-1,at(){}},{coordinateSystem:'radial',length:0,at:null}]){
  assert.throws(()=>table.update(data),/Invalid source data/);assert.equal(table.getPage(),1);assert.deepEqual(values(panel),before);
 }
 const nested={get coordinateSystem(){table.update(source(2));return 'cartesian';},length:0,at(){}};
 assert.throws(()=>table.update(nested),/busy/);assert.deepEqual(values(panel),before);
 table.goToPage(2);assert.equal(values(panel)[0][4],'6');table.destroy();
});


test('invalid source page exposes accessible error state until the draft changes or becomes valid',()=>{
 const root=fixture(),table=mountSourceTable(source(7),root,{pageSize:3}),panel=role(root,'source-table'),input=role(panel,'source-jump');
 const status=find(panel,'role','status');
 assert.equal(input.getAttribute('aria-invalid'),'false');
 input.focus();input.value='4';action(panel,'go').fire('click');
 assert.equal(input.getAttribute('aria-invalid'),'true');assert.match(status.textContent,/whole page number/);
 table.update(source(9));assert.equal(input.value,'4');assert.equal(input.getAttribute('aria-invalid'),'true');
 table.update(source(12));assert.equal(input.value,'4');assert.equal(input.getAttribute('aria-invalid'),'false');assert.equal(status.textContent,'');
 panel.fire('keydown',{target:input,key:'Enter'});assert.equal(table.getPage(),3);
 input.value='0';action(panel,'go').fire('click');assert.equal(input.getAttribute('aria-invalid'),'true');
 input.value='2';input.fire('input');assert.equal(input.getAttribute('aria-invalid'),'false');assert.equal(status.textContent,'');
 panel.fire('keydown',{target:input,key:'Enter'});assert.equal(table.getPage(),1);
 table.update(source(0));assert.equal(input.getAttribute('aria-invalid'),'false');assert.equal(input.value,'');
 const stale=input.listeners.get('input');table.destroy();
 input.setAttribute('aria-invalid','true');stale({});
 assert.equal(input.getAttribute('aria-invalid'),'true','removed input callback must be inert');
});
