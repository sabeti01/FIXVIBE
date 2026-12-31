import {readFileSync,writeFileSync,mkdirSync,lstatSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {zipSync,unzipSync} from 'fflate'
import assert from 'node:assert/strict'
import {endpoint} from './setup.mjs'

const root=new URL('../',import.meta.url)
const version=JSON.parse(readFileSync(new URL('package.json',root))).version
const paths=['README.md','setup.mjs','launcher.mjs','verify.mjs','workspace.mjs','config.example.toml','AGENTS.example.md','LICENSE']
const files={}
for(const name of paths){
 const file=new URL(name==='LICENSE'?name:'codex/'+name,root)
 assert.ok(lstatSync(file).isFile())
 const bytes=readFileSync(file)
 assert.doesNotMatch(bytes.toString(),/BEGIN [A-Z ]*PRIVATE KEY|fxv_[0-9a-f]{16}_[0-9a-f]{64}|C:[\\/]+Users/i)
 files[name]=bytes
}
assert.ok(files['config.example.toml'].toString().includes(JSON.stringify(endpoint)))
const zip=zipSync(files,{level:8,mtime:new Date(2026,0,1)})
const extracted=unzipSync(zip)
assert.deepEqual(Object.keys(extracted),paths)
for(const name of paths)assert.ok(files[name].equals(extracted[name]))
mkdirSync(new URL('dist/',root),{recursive:true})
const name='FIXVIBE-Codex-'+version+'.zip'
writeFileSync(new URL('dist/'+name,root),zip)
console.log(createHash('sha256').update(zip).digest('hex')+'  '+name)
