import fs from 'node:fs'
import {createHash} from 'node:crypto'
import {zipSync,unzipSync} from 'fflate'
import assert from 'node:assert/strict'
import pkg from './package.json' with {type:'json'}
const ver=pkg.version,name='FIXVIBE-'+ver,dir='dist/'
const sha=data=>createHash('sha256').update(data).digest('hex')
const read=file=>fs.readFileSync(file)
const meta=JSON.parse(read(dir+'manifest.json'))
assert.equal(meta.version,ver)
assert.match(meta.hashes[name+'.zip'],/^[0-9a-f]{64}$/)
for(const [file,hash] of Object.entries(meta.hashes))assert.equal(sha(read(dir+file)),hash)
assert.equal(JSON.parse(read('reports/candidate.json')).worker_sha256,meta.hashes['server/index.js'])
const exclude=(process.env.FXV_EXCLUDE||'').split(',').filter(Boolean)
const approved={
 src:/^(?:catalog\.js|core\.js|dashboard\.html|legacy\.json|resources\.js|worker\.js|central(?:-store|-tools|-oauth|-catalog|-grant)?\.js|v4-[a-z-]+\.(?:js|json|mjs)|v6-tools\.mjs|v7-routines\.js|connect\.html)$/,
 chatgpt:/^(?:plugin\.json|mcp\.json|build\.mjs|README\.md)$/,
 codex:/^(?:(?:setup|launcher|verify|workspace|build|native|sign)\.mjs|Connect\.(?:cmd|command)|config\.example\.toml|AGENTS\.example\.md|LAUNCH\.md|README\.md)$/,
 'docs/v9':/^[\w.-]+\.(?:json|md)$/,
 chrome:/^(?:manifest\.json|worker\.js|connect\.js|README\.md)$/,
 'chatgpt/assets':/^fixvibe\.svg$/,
 'chatgpt/skills/get-started':/^SKILL\.md$/,
 fixvibe:/^[\w.-]+\.(?:txt|php|js|css|woff2)$/,
 tests:/^[\w.-]+\.(?:mjs|php|txt)$/,
 'php-tests':/^[\w.-]+\.(?:mjs|md|txt)$/,
 host:/^(?:settings\.example\.json|README\.fa\.md|fxv-host\.service|fxv-(?:recovery|wpcli)\.service\.example|fxv-monitor\.(?:service|timer)\.example|outage\.mjs|(?:wpcli|provision|test_wpcli|integration_wpcli|studio|test_studio|review_php|test_review_php|actions|managed|monitor|providers|runner|recovery|test_recovery|test_host|test_managed|test_monitor)\.py)$/,
 qa:/^(?:Dockerfile|\.gitignore|\.dockerignore|README\.md|package(?:-lock)?\.json|server\.mjs|audit\.mjs)$/,
 'qa/test':/^[\w.-]+\.test\.mjs$/,
 docs:/^[\w.-]+\.(?:json|md)$/,
 reports:/^(?:(?:initial|baseline|candidate|comparison|pass1-candidate|pass1-comparison)\.json|benchmark\.fa\.md|tests\.fa\.md)$/
}
const files=['.github/workflows/verify-connect.yml','.github/workflows/native-qa.yml','.gitattributes','.gitignore','LICENSE','SECURITY.md','README.md','README.fa.md','package.json','package-lock.json','build.mjs','build-clients.mjs','tool-reference.mjs','package-source.mjs']
files.push('version.mjs')
for(const [folder,pattern] of Object.entries(approved)){
 for(const file of fs.readdirSync(folder).sort())if(pattern.test(file))files.push(folder+'/'+file)
}
function clean(p){
 assert.ok(fs.lstatSync(p).isFile()&&!fs.lstatSync(p).isSymbolicLink())
 const bytes=read(p),s=bytes.toString('utf8').replaceAll(/https:\/\/fixvibe-connect\.fixam01\.chatgpt\.site(?=[/'"\s)]|$)/g,'')
 if(/(?:appgprj_[\da-f]{20,}|fxv_[0-9a-f]{16}_[0-9a-f]{64}|-----BEGIN (?:OPENSSH |RSA )?PRIVATE KEY-----|C:[\\/]+Users[\\/]|[\w-]+\.chatgpt\.site|[\w-]+\.workers\.dev|[a-f0-9]{32}\.[a-f0-9]{48})/i.test(s)||exclude.some(v=>s.toLowerCase().includes(v.toLowerCase())))throw Error('Remove private reference: '+p)
 return bytes
}
const archives={}
function pack(label,items){
 const data=zipSync(items,{level:8,mtime:new Date(2026,0,1)})
 const copy=unzipSync(data)
 for(const [path,value] of Object.entries(items))assert.ok(Buffer.from(copy[path]).equals(Buffer.from(value)),path)
 const file=name+'-'+label+'.zip'
 fs.writeFileSync(dir+file,data)
 archives[file]={files:Object.keys(copy).length,bytes:data.length,sha256:sha(data)}
}
const source=Object.fromEntries(files.map(file=>[name+'/'+file,clean(file)]))
pack('source',source)
// Standalone publisher artifact. Do not mix it with the private gateway.
pack('central',{
 'dist/central/index.js':clean('dist/central/index.js'),
 'dist/manifest.json':clean('dist/manifest.json'),
 'docs/V4.fa.md':gatewayGuide('docs/V4.fa.md'),
 'docs/v7.fa.md':gatewayGuide('docs/v7.fa.md'),
 'docs/v8.fa.md':gatewayGuide('docs/v8.fa.md'),
 'docs/v8-tests.fa.md':gatewayGuide('docs/v8-tests.fa.md'),
 'docs/release-operations.md':clean('docs/release-operations.md'),
 'LICENSE':clean('LICENSE')
})
// The standalone gateway does not ship every linked source file.
function gatewayGuide(file){
 const ref=ver==='8.0.0-rc.1'?'feature/8-host-operations':'v'+ver
 const base='https://github.com/sabeti01/FIXVIBE/blob/'+ref+'/'+file
 return Buffer.from(clean(file).toString('utf8').replace(/\]\((?!https?:|#)([^)]+)\)/g,(_,p)=>']('+new URL(p,base).href+')'))
}
pack('gateway',{
 'dist/server/index.js':clean('dist/server/index.js'),
 '.openai/hosting.example.json':clean('docs/hosting.example.json'),
 'README.fa.md':gatewayGuide('README.fa.md'),
 'docs/PUBLISHER.md':gatewayGuide('docs/PUBLISHER.md'),
 'dist/manifest.json':clean('dist/manifest.json'),
 'LICENSE':clean('LICENSE')
})
for(const service of ['host','qa'])pack(service,{'LICENSE':clean('LICENSE'),...Object.fromEntries(files.filter(p=>p.startsWith(service+'/')).map(p=>[p,source[name+'/'+p]]))})
await import('./chatgpt/build.mjs')
await import('./codex/build.mjs')
const app='FIXVIBE-ChatGPT-'+ver+'.zip'
const cli='FIXVIBE-Codex-'+ver+'.zip'
const lines=Object.entries({[name+'.zip']:meta.hashes[name+'.zip'],[app]:sha(read(dir+app)),[cli]:sha(read(dir+cli)),...Object.fromEntries(Object.entries(archives).map(([k,v])=>[k,v.sha256]))}).map(([file,hash])=>hash+'  '+file)
fs.writeFileSync(dir+'SHA256SUMS.txt',lines.join('\n')+'\n')
console.log(archives)
