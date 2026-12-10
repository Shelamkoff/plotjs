import {copyFileSync,cpSync,mkdirSync,statSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';

// Run from the repository root after a clean TypeScript build.
const [destination,commit,...extra]=process.argv.slice(2);
if(!destination||commit?.length!==40||!/^[0-9a-f]{40}$/.test(commit)||extra.length)throw Error('Usage: node scripts/stage-pages.mjs <new-output-directory> <source-commit>');
const root=process.cwd(),site=resolve(destination);
for(const path of ['demo/index.html','LICENSE','dist/index.js','dist/canvas.js','dist/svg.js','dist/interaction.js']){
 if(!statSync(join(root,path)).isFile())throw Error('Missing build input: '+path);
}
// Do not remove or overwrite an existing destination.
mkdirSync(site);
mkdirSync(join(site,'demo'));
copyFileSync(join(root,'demo/index.html'),join(site,'demo/index.html'));
cpSync(join(root,'dist'),join(site,'dist'),{recursive:true,errorOnExist:true,force:false});
copyFileSync(join(root,'LICENSE'),join(site,'LICENSE'));
writeFileSync(join(site,'.nojekyll'),'');
writeFileSync(join(site,'build-info.json'),JSON.stringify({commit})+'\n');
writeFileSync(join(site,'index.html'),'<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>PlotJS demo</title><meta http-equiv="refresh" content="0; url=./demo/index.html"></head><body><main><h1>PlotJS demo</h1><p><a href="./demo/index.html">Open the chart gallery</a></p></main></body></html>\n');
