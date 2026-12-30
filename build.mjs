import fs from 'node:fs'
import {zipSync,unzipSync} from 'fflate'
import {build} from 'esbuild'
import {createHash} from 'node:crypto'
import pkg from './package.json' with {type:'json'}
import './src/v4-generate.mjs'
import {checkVersion} from './version.mjs'
checkVersion()
const {version}=pkg
const source='fixvibe',out='dist'
fs.mkdirSync(out+'/server',{recursive:true})
const entries={}
for(const file of fs.readdirSync(source).sort()){
 const p=source+'/'+file
 if(!/^[a-z0-9._-]+\.(txt|woff2|js|css|php)$/.test(file)||!fs.lstatSync(p).isFile())throw Error('Unexpected artifact '+file)
 const contents=new Uint8Array(fs.readFileSync(p))
 if(!file.endsWith('woff2')){
   const text=new TextDecoder().decode(contents).replaceAll(/https:\/\/fixvibe-connect\.fixam01\.chatgpt\.site(?=[/'"\s]|$)/g,'')
   if(/\.chatgpt\.site|C:[\\/]+Users|BEGIN PRIVATE KEY|fxv_[0-9a-f]{16}_[0-9a-f]{64}/i.test(text)||(process.env.FXV_EXCLUDE||'').split(',').some(s=>s&&text.toLowerCase().includes(s.toLowerCase())))throw Error('Private reference '+p)
 }
 entries[source+'/'+file]=contents
}
// Include the same static, credential-free upload used by ChatGPT web.
await import('./chatgpt/build.mjs')
entries['fixvibe/fixvibe-chatgpt.zip']=fs.readFileSync(out+'/FIXVIBE-ChatGPT-'+version+'.zip')
const zip=zipSync(entries,{level:8,mtime:new Date(2026,0,1)})
if(!fs.readFileSync('fixvibe/fixvibe.php','utf8').includes('Version: '+version))throw Error('Version mismatch')
fs.writeFileSync(out+'/FIXVIBE-'+version+'.zip',zip)
for(const [file,data] of Object.entries(unzipSync(zip))){
 if(!Buffer.from(data).equals(Buffer.from(entries[file])))throw Error('Mismatch')
}
const specs=[...fs.readFileSync('fixvibe/precision.php','utf8').matchAll(/\$add\('([^']+)','([^']+)'(?:,'([^']*)')?(?:,(true))?\);/g)].map(([,name,desc,fields,write])=>[name,desc,fields||'',!!write])
if(specs.length<18)throw Error('Missing tool declaration')
const assets={precision:specs,zip:Buffer.from(zip).toString('base64'),version}
const plugins=[{name:'assets',setup(b){
 b.onResolve({filter:/^fxv:/},a=>({path:a.path.slice(4),namespace:'asset'}))
 b.onLoad({filter:/.*/,namespace:'asset'},a=>({contents:JSON.stringify(assets[a.path]),loader:'json'}))
}}]
await build({entryPoints:['src/worker.js'],outfile:out+'/server/index.js',bundle:true,format:'esm',target:'es2022',loader:{'.html':'text'},plugins})
const manifest={version,hashes:{}}
await build({entryPoints:['src/central.js'],outfile:out+'/central/index.js',bundle:true,format:'esm',target:'es2022',plugins,loader:{'.html':'text','.woff2':'dataurl'}})
// Keep esbuild's dependency labels identical with hoisted or local npm installs.
const bundled=out+'/central/index.js'
const emitted=fs.readFileSync(bundled,'utf8')
const normalized=emitted.replace(/^\/\/ (?:\.\.\/)+node_modules\/jose\//gm,'// node_modules/jose/')
if(normalized!==emitted)fs.writeFileSync(bundled,normalized)
for(const p of ['FIXVIBE-'+version+'.zip','server/index.js','central/index.js'])manifest.hashes[p]=createHash('sha256').update(fs.readFileSync(out+'/'+p)).digest('hex')
fs.writeFileSync(out+'/manifest.json',JSON.stringify(manifest,null,2))
console.log(manifest)
