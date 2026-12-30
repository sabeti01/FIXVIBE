// package.json is the only release version input. No guessed version in the workers.
import fs from 'node:fs'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
const syntax=/^[678]\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-rc\.([1-9]\d*))?$/
export function chromeVersion(v){
 const match=syntax.exec(v)
 if(!match||match[0]!==v||+match[1]>65535||+match[2]>65535||+match[3]>65434)throw Error('Invalid 6.x, 7.x or 8.x release version')
 return [+v[0],+match[1],+match[2],match[3]?100+Number(match[3]):65535].join('.')
}
const sources=['chatgpt/plugin.json','codex/launcher.mjs','fixvibe/fixvibe.php','fixvibe/readme.txt','fixvibe/tools.php','fixvibe/v4-public.php','fixvibe/precision.php','fixvibe/panel.php','README.md','docs/quick-start.md','docs/v6.md','docs/release-operations.md','tests/bench.mjs','tests/client-verify.test.mjs','tests/native-smoke.mjs','tests/v4-fleet.test.mjs']
export function checkVersion(sync=false){
 const read=p=>fs.readFileSync(p,'utf8')
 const pkg=JSON.parse(read('package.json')),v=pkg.version,num=chromeVersion(v)
 const lock=JSON.parse(read('package-lock.json'))
 const manifest=JSON.parse(read('chrome/manifest.json'))
 const prev=manifest.version_name
 assert.equal(chromeVersion(prev),manifest.version)
 if(sync&&v!==prev){
  const before=manifest.version.split('.').map(Number)
  const diff=num.split('.').map((x,i)=>Number(x)-before[i]).find(Boolean)
  assert.ok(diff>0,'Chrome version must increase')
  const edits=[]
  for(const name of [...sources,'chrome/manifest.json','package-lock.json']){
    let content=read(name)
    assert.ok(content.includes(prev),name+' missing previous version')
    if(name==='package-lock.json'){
      assert.equal(lock.version,prev);assert.equal(lock.packages[''].version,prev)
      content=content.replaceAll('"version": "'+prev+'"','"version": "'+v+'"')
    }else content=content.replaceAll(prev,v)
    if(name==='chrome/manifest.json')content=content.replace('"'+manifest.version+'"','"'+num+'"')
    edits.push([name,content])
  }
  for(const [name,data] of edits)fs.writeFileSync(name,data)
  return checkVersion()
 }
 assert.equal(prev,v);assert.equal(manifest.version,num)
 assert.equal(lock.version,v);assert.equal(lock.packages[''].version,v)
 for(const name of sources){
   const all=read(name).match(/\b[678]\.\d+\.\d+(?:-rc\.\d+)?\b/g)??[]
   assert.ok(all.includes(v),name+' missing '+v)
   if(!name.endsWith('.md')&&!name.startsWith('tests/'))assert.ok(all.every(x=>x===v||name==='fixvibe/v4-public.php'&&/^6\.0\.0-rc\.[234]$/.test(x)),name+' stale version')
 }
 return v
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)console.log(checkVersion(process.argv.includes('--sync')))
