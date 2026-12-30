// Run after package-source.mjs, build-clients.mjs and codex/native.mjs.
import {readFileSync as read,writeFileSync,mkdirSync,copyFileSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {unzipSync} from 'fflate'
import assert from 'node:assert/strict'
import pkg from '../package.json' with {type:'json'}
const version=pkg.version
import {checkVersion} from '../version.mjs'
assert.equal(checkVersion(),version)
const out=join('dist','candidate-'+version)
mkdirSync(out,{recursive:true})
const lines=[]
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const files=read('dist/SHA256SUMS.txt','utf8').trim().split(/\r?\n/).map(x=>x.split('  ')[1])
assert.equal(files.length,8)
const clients=['Chrome-Launcher','Codex-Launcher','Codex-windows-x64'].map(k=>'FIXVIBE-'+k+'-'+version+'.zip')
for(const name of files.concat(clients)){
 assert.ok(name.endsWith('.zip')&&name.includes(version)&&!name.includes('/')&&!name.includes('\\'))
 const file=join('dist',clients.includes(name)?'clients':'',name)
 const bytes=read(file)
 const contents=unzipSync(bytes)
 for(const path in contents){
   assert.doesNotMatch(path,/(?:^|\/)(?:\.{1,2}|\.env|\.scratch|\.git|node_modules|wp-config\.php|credentials?|.*\.(?:log|pem|key|sqlite))($|\/)|^\/|[\\:]/i)
 }
 if(name===clients[0]){
   const manifest=Object.keys(contents).filter(k=>k.endsWith('manifest.json'))
   assert.equal(manifest.length,1)
   assert.equal(JSON.parse(Buffer.from(contents[manifest[0]])).version_name,version)
 }
 if(name===clients[2]){
   assert.ok(contents['Connect.exe'])
   assert.equal(Buffer.from(contents['Connect.exe']).readUInt16LE(0),0x5a4d)
   assert.equal(read('dist/clients/NATIVE-SHA256.txt','utf8').trim(),sha(bytes)+'  '+name)
 }
 if(name==='FIXVIBE-'+version+'-source.zip'){
   assert.ok(Buffer.from(contents['FIXVIBE-'+version+'/codex/sign.mjs']).equals(read('codex/sign.mjs')))
   for(const path of ['host/studio.py','host/test_studio.py','tests/v6-studio.mjs','tests/zoom-reflow.mjs',
     'tests/v4-panel.mjs','tests/v4-handoff-browser.mjs','tests/v4-grant-browser.mjs','fixvibe/panel.css',
     'src/connect.html','src/central.js','docs/project-6.md','docs/v6.md']){
     assert.ok(Buffer.from(contents['FIXVIBE-'+version+'/'+path]).equals(read(path)),path)
   }
   for(const path of ['version.mjs','fixvibe/updates.php','fixvibe/v6-project.php','tests/verify-stable.mjs','tests/v6-release.test.mjs','tests/v6-setup.mjs','tests/v6-load.mjs','tests/v6-stability.mjs','tests/v6-public-drafts.mjs','tests/v6-update.php','docs/project-6.md','docs/recovery-6.md','docs/fixtures-6.md']){
     assert.ok(Buffer.from(contents['FIXVIBE-'+version+'/'+path]).equals(read(path)),path)
   }
   for(const path of ['fixvibe/php-drafts.php','fixvibe/php-review.php','tests/php-drafts.mjs','tests/php-overlay.php','docs/php-drafts-51.md','docs/validation-51.md','docs/v6.md','fixvibe/v6-drafts.php','fixvibe/v6-health.php','tests/v6-probe-fixture.php','host/studio.py','host/test_studio.py','tests/v6-policy.test.mjs']){
     assert.ok(Buffer.from(contents['FIXVIBE-'+version+'/'+path]).equals(read(path)),path)
   }
   for(const path of ['host/review_php.py','php-tests/v5-migration.mjs','php-tests/v5-drafts.txt','php-tests/v5-admin-risk.txt','php-tests/v4-ledger.mjs','tests/public-pressure.test.mjs','tests/verify-rc.mjs','docs/v5-validation.md','docs/php-review.md','fixvibe/v5-drafts.php','fixvibe/v4-ledger.php','fixvibe/v5-session.php']){
     assert.ok(Buffer.from(contents['FIXVIBE-'+version+'/'+path]).equals(read(path)),path)
   }
 }
 const target=join(out,name)
 copyFileSync(file,target)
 assert.equal(sha(read(target)),sha(bytes))
 lines.push(sha(bytes)+'  '+name)
}
for(const file of ['README.md','README.fa.md','docs/v5-validation.md','docs/v5-sessions.md','docs/php-review.md','docs/quick-start.md','docs/v4-coverage.md','docs/rc5-benchmark.json','docs/rc5-benchmark-rc3-first.json','docs/rc5-private-pairs.json','docs/rc5-benchmark-concurrent.json','docs/release-operations.md','reports/benchmark.fa.md']){
 const target=join(out,file)
 mkdirSync(join(target,'..'),{recursive:true})
 copyFileSync(file,target)
 lines.push(sha(read(target))+'  '+file)
}
for(const file of ['docs/php-drafts-51.md','docs/validation-51.md','docs/v6.md','docs/rc6-benchmark.json','docs/v8.fa.md','docs/v8-tests.fa.md','docs/rc8-benchmark.json','docs/rc8-private-pairs.json','docs/project-6.md','docs/fixtures-6.md','docs/recovery-6.md']){
 const target=join(out,file)
 copyFileSync(file,target)
 lines.push(sha(read(target))+'  '+file)
}
writeFileSync(join(out,'SHA256SUMS.txt'),lines.sort().join('\n')+'\n')
console.log('PASS',files.length+clients.length,'candidate ZIPs checked locally, distribution still gated')
