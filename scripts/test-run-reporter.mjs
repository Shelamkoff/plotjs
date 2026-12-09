import {relative,sep} from 'node:path';
const fileOf=file=>typeof file==='string'?relative(process.cwd(),file).split(sep).join('/'):null;
// Only terminal runner events count. Test stdout and TAP-looking strings
// are never parsed as evidence of a test failure or successful execution.
export default async function* reporter(source){
 const cases=[],files=[],diagnostics=[];
 let summary,coverage,globalSummaries=0,coverageEvents=0;
 for await(const event of source){
  const d=event.data;
  if(event.type==='test:pass'||event.type==='test:fail'){
   const error=d.details?.error;
   cases.push({file:fileOf(d.file),name:d.name,line:d.line??null,column:d.column??null,nesting:d.nesting,
    kind:d.details?.type??'test',status:event.type==='test:pass'?'pass':'fail',
    skip:d.skip!==undefined&&d.skip!==false,todo:d.todo!==undefined&&d.todo!==false,
    ...(error?{failureType:error.failureType??null,message:String(error.message??error).slice(0,1200)}:{})});
  }else if(event.type==='test:summary'){
   const value={counts:d.counts,success:d.success};
   if(d.file===undefined){summary=value;globalSummaries++;}else files.push({file:fileOf(d.file),...value});
  }else if(event.type==='test:coverage'){
   coverage=d.summary;coverageEvents++;
  }else if(event.type==='test:stderr'||event.type==='test:stdout'||event.type==='test:diagnostic'){
   if(diagnostics.length<40)diagnostics.push({type:event.type,file:fileOf(d.file),message:String(d.message??'').slice(0,1200)});
  }
 }
 yield JSON.stringify({summary,globalSummaries,files,cases,diagnostics,coverage,coverageEvents})+'\n';
}
