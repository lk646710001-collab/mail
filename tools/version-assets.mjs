// Stamp the entrypoints and the full module graph together before publishing a static release.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
const root=new URL('../',import.meta.url);
const version=process.argv[2];
if(!/^\d+\.\d+\.\d+$/.test(version||''))throw new Error('请传入版本号，例如 3.4.0');
for(const name of readdirSync(root)){
  if(!/\.(html|js)$/.test(name))continue;
  const url=new URL(name,root),old=readFileSync(url,'utf8');
  const next=old.replace(/((?:src=|href=|from\s*|fetch\()['"](?:\.\/|\/mail\/)[\w./-]+\.(?:css|js|md))(?:\?v=[\d.]+)?(?=['"])/g,
    (_,path)=>path+'?v='+version);
  if(next!==old)writeFileSync(url,next);
}
