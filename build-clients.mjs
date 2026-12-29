import {zipSync,unzipSync} from 'fflate'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import pkg from './package.json' with {type:'json'}
const dir='dist/clients/'
mkdirSync(dir,{recursive:true})
const sums=[]
for(const [kind,files] of Object.entries({Chrome:['manifest.json','worker.js','connect.js','README.md'],Codex:['setup.mjs','verify.mjs','launcher.mjs','Connect.cmd','LAUNCH.md','README.md']})){
 const data={}
 for(const file of [...files,'LICENSE']){
  const raw=readFileSync(file==='LICENSE'?file:kind.toLowerCase()+'/'+file,'utf8').replaceAll('\r\n','\n')
  data[file]=[Buffer.from(file.endsWith('.cmd')?raw.replaceAll('\n','\r\n'):raw),{os:3,attrs:(file.endsWith('.command')?0o100755:0o100644)*65536}]
 }
 const file='FIXVIBE-'+kind+'-Launcher-'+pkg.version+'.zip'
 const zip=zipSync(data,{mtime:new Date(2026,0,1),level:9})
 const check=unzipSync(zip)
 for(const [name,[bytes]] of Object.entries(data))assert.ok(bytes.equals(check[name]))
 writeFileSync(dir+file,zip)
 sums.push(createHash('sha256').update(zip).digest('hex')+'  '+file)
}
writeFileSync(dir+'CLIENTS-SHA256.txt',sums.join('\n')+'\n')
console.log(sums.join('\n'))
