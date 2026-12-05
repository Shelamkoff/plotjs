import {readFileSync,writeFileSync} from 'node:fs';
// Diagnostic-only instrumentation. Apply to a disposable worktree
// before compiling; never ship these probes in production source.
function edit(path,fn){
 const source=readFileSync(path,'utf8'),next=fn(source);
 if(next===source)throw Error('Missing instrumentation site: '+path);
 writeFileSync(path,next);
}
function rep(source,a,b){
 if(source.split(a).length!==2)throw Error('Missing or ambiguous site: '+a.slice(0,100));
 return source.replace(a,b);
}
const hook="const phaseProbe=(globalThis as unknown as {__plotjsPhaseProbe?:(name:string,elapsed:number)=>void}).__plotjsPhaseProbe;";
edit('src/engine.ts',s=>rep(s,
 'const candidate=owned.build(next,current);\n        owned.renderer.render(candidate.scene);',
 hook+'const modelStart=performance.now();\n        const candidate=owned.build(next,current);\n        phaseProbe?.("model",performance.now()-modelStart);\n        const rendererStart=performance.now();owned.renderer.render(candidate.scene);\n        phaseProbe?.("render",performance.now()-rendererStart);'));
edit('src/svg.ts',s=>{
 s=rep(s,'for(const [key,value] of Object.entries(attributes))node.setAttribute(key,String(value));',
 'for(const [key,value] of Object.entries(attributes)){if(key==="d"){'+hook+'const started=performance.now();node.setAttribute(key,String(value));phaseProbe?.("nativeD",performance.now()-started);}else node.setAttribute(key,String(value));}');
 s=rep(s,'render(scene){\n      checkTarget(svg);','render(scene){\n      '+hook+'const prepareStart=performance.now();\n      checkTarget(svg);');
 s=rep(s,'      const group=previous?.group??element(doc,','      phaseProbe?.("prepare",performance.now()-prepareStart);const commitStart=performance.now();\n      const group=previous?.group??element(doc,');
 s=rep(s,'plotKey:pk,marks,paths:pathCache.paths};','plotKey:pk,marks,paths:pathCache.paths};\n      phaseProbe?.("commit",performance.now()-commitStart);');
 const matches=s.match(/const prepared=prepareSvgPath\(mark,old,proof(?:,pathCache.remainingCharacters)?\);/g);
 if(matches?.length!==1)throw Error('Missing unique retained serialization site');
 s=rep(s,matches[0],'const serializeStart=performance.now();'+matches[0]+'phaseProbe?.("serialize",performance.now()-serializeStart);');
 return s;
});
