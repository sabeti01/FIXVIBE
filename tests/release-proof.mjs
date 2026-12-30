// Verify the actual publication set, including the distributable source tree.
// No network, installation or publishing. Do not treat checksums as signatures.
import {readFileSync as read,existsSync,mkdirSync,mkdtempSync,writeFileSync,rmSync,cpSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {createRequire} from 'node:module'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {unzipSync} from 'fflate'
import pkg from '../package.json' with {type:'json'}
const root='FIXVIBE-'+pkg.version,sha=x=>createHash('sha256').update(x).digest('hex')
const manifest=JSON.parse(read('dist/manifest.json'))
assert.equal(manifest.version,pkg.version)
// Both bundled gateways must serve the exact released WordPress archive.
// The private fixture simulates a platform login only inside this process.
for(const name of ['server','central']){
 const {default:gateway}=await import('../dist/'+name+'/index.js')
 const endpoint='https://fixvibe-connect.fixam01.chatgpt.site/plugin.zip'
 const anonymous=await gateway.fetch(new Request(endpoint),{})
 if(name==='server')assert.ok([401,403,405].includes(anonymous.status))
 const response=name==='central'?anonymous:await gateway.fetch(new Request(endpoint,{headers:{'oai-authenticated-user-id':'local-release-fixture'}}),{})
 assert.equal(response.status,200)
 assert.ok(response.headers.get('content-disposition').includes(root+'.zip'))
 assert.equal(sha(Buffer.from(await response.arrayBuffer())),manifest.hashes[root+'.zip'])
}
console.log('PASS matching private and public ZIP, filenames, and private login boundary')
const expected=[root+'.zip',...['source','gateway','central','host','qa'].map(k=>root+'-'+k+'.zip'),
 ...['ChatGPT','Codex'].map(k=>'FIXVIBE-'+k+'-'+pkg.version+'.zip')]
const lines=read('dist/SHA256SUMS.txt','utf8').trim().split(/\r?\n/).map(x=>x.split('  '))
assert.deepEqual(lines.map(x=>x[1]).sort(),expected.sort())
for(const [file,hash] of Object.entries(manifest.hashes))assert.equal(sha(read('dist/'+file)),hash,file)
for(const [digest,name] of lines){
 const buffer=read('dist/'+name)
 assert.equal(sha(buffer),digest,name)
 const entries=unzipSync(buffer)
 for(const [path,data] of Object.entries(entries)){
   assert.doesNotMatch(path,/(?:^|\/)(?:\.{1,2}|\.env|\.scratch|\.git|node_modules|wp-config\.php|credentials?|.*\.(?:log|pem|key|sqlite))($|\/)|^\/|[\\:]/i)
   if(name===root+'-source.zip'){
     assert.ok(path.startsWith(root+'/'))
     const relative=path.slice(root.length+1)
     assert.ok(existsSync(relative)&&read(relative).equals(data),relative)
   }
   if(name===root+'.zip'){
     if(path==='fixvibe/fixvibe-chatgpt.zip'){
       assert.ok(read('dist/FIXVIBE-ChatGPT-'+pkg.version+'.zip').equals(data))
       continue
     }
     assert.match(path,/^fixvibe\/[a-z\d._-]+\.(php|css|js|txt|woff2)$/)
     assert.ok(read(path).equals(data),path)
   }
 }
 if(name===root+'-source.zip'){
   for(const file of ['package-lock.json','build.mjs','src/v4-handoff.js','tests/release-proof.mjs','codex/setup.mjs',
     'host/wpcli.py','host/provision.py','host/test_wpcli.py','host/integration_wpcli.py',
     'tests/v8.test.mjs','tests/v8-check.mjs','tests/v8-compat.php','tests/v8-binding.php','docs/v8.fa.md','docs/v8-tests.fa.md',
     'chatgpt/build.mjs','fixvibe/onboarding.php','docs/quick-start.md','docs/client-compatibility.md','docs/release-proof.md']){
     assert.ok(entries[root+'/'+file],file)
   }
 }
 if(name===root+'-central.zip'||name===root+'-gateway.zip'){
   const entry=name.endsWith('-central.zip')?'central/index.js':'server/index.js'
   assert.equal(sha(entries['dist/'+entry]),manifest.hashes[entry])
 }
 console.log('PASS',name,Object.keys(entries).length,'files')
}
// Use the checked local source files from the verified ZIP. Only the installed
// node dependencies are inherited. No prior build artifacts are copied.
mkdirSync('.scratch',{recursive:true})
const temp=mkdtempSync('.scratch/rebuild-')
try{
 const source=unzipSync(read('dist/'+root+'-source.zip'))
 for(const [path,data] of Object.entries(source)){
   const file=join(temp,path)
   mkdirSync(dirname(file),{recursive:true})
   writeFileSync(file,data,{flag:'wx'})
 }
 const cwd=join(temp,root)
 // esbuild includes dependency paths in its output comments. Recreate
 // the normal npm install layout for each bundled runtime dependency.
 const resolve=createRequire(import.meta.url).resolve
 for(const [name,version] of Object.entries(pkg.dependencies)){
   const packageFile=resolve(name+'/package.json')
   assert.equal(JSON.parse(read(packageFile)).version,version)
   cpSync(dirname(packageFile),join(cwd,'node_modules',name),{recursive:true})
 }
 execFileSync(process.execPath,['build.mjs'],{cwd,timeout:60000})
 assert.deepEqual(JSON.parse(read(join(cwd,'dist/manifest.json'))),manifest)
 for(const [name,hash] of Object.entries(manifest.hashes)){
   assert.equal(sha(read(join(cwd,'dist',name))),hash,name)
 }
 console.log('PASS fresh source ZIP rebuild reproduces WordPress, central and private hashes')
}finally{rmSync(temp,{recursive:true,force:true,maxRetries:3})}
