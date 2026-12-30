import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync,mkdirSync,existsSync,mkdtempSync,unlinkSync,rmdirSync} from 'node:fs'
import {zipSync,unzipSync} from 'fflate'
import {createHash} from 'node:crypto'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
import pkg from '../package.json' with {type:'json'}
import {signConfig,signWindows} from './sign.mjs'
const signing=signConfig(pkg.version)
const staticCheck=process.argv.includes('--static-check')
if(staticCheck)assert.ok(pkg.version.includes('-rc.')&&!signing,'Static-only packaging is limited to unsigned test candidates')
const out='dist/clients'
mkdirSync(out,{recursive:true})
const bun=process.env.FXV_BUN||'bun'
const invoke=args=>execFileSync(bun,args,{windowsHide:true,encoding:'utf8',timeout:180000})
assert.equal(invoke(['--version']).trim(),'1.5.0')
const sums=[]
const all=['windows-x64']
for(const target of all){
 const win=target.startsWith('windows')
 const bin=win?'Connect.exe':'Connect'
 const host=(process.platform==='win32'?'windows':process.platform)+'-'+process.arch
 const local='.scratch/native/targets/'+target.replace('arm64','aarch64')+'/package/bin/bun'
 const work=mkdtempSync(resolve(out,'.compile-'))
 const outfile=resolve(work,bin)
 const options=target===host?[]:['--target=bun-'+target,...(existsSync(local)?['--compile-executable-path',resolve(local)]:[])]
 invoke(['build','--compile','--no-compile-autoload-dotenv','--no-compile-autoload-bunfig',...options,'--outfile',outfile,'codex/launcher.mjs'])
 if(signing)signWindows(outfile,signing)
 const bytes=readFileSync(outfile)
 if(win){
   assert.equal(bytes.toString('ascii',0,2),'MZ')
   const header=bytes.readUInt32LE(60)
   assert.equal(bytes.readUInt32LE(header),0x4550,'PE signature')
   assert.equal(bytes.readUInt16LE(header+4),0x8664,'x86-64 architecture')
   assert.equal(bytes.readUInt16LE(header+24),0x20b,'PE32+')
   if(staticCheck)console.log('Unsigned release candidate. PE headers only, no executable launched.')
 }
 else if(target.startsWith('linux')){
  assert.equal(bytes.readUInt32BE(),0x7f454c46)
  assert.equal(bytes.readUInt16LE(18),target.endsWith('x64')?62:183)
 }else{
  assert.equal(bytes.readUInt32LE(),0xfeedfacf)
  assert.equal(bytes.readUInt32LE(4),target.endsWith('x64')?0x1000007:0x100000c)
 }
 if(target===host&&!staticCheck)assert.equal(execFileSync(outfile,['--version'],{windowsHide:true,encoding:'utf8'}).trim(),'FIXVIBE '+pkg.version)
 unlinkSync(outfile)
 rmdirSync(work)
 const files={[bin]:[bytes,{os:3,attrs:0o100755*65536}],'README.md':readFileSync('codex/LAUNCH.md'),LICENSE:readFileSync('LICENSE'),'Runtime.txt':Buffer.from('Bun 1.5.0 and JavaScriptCore. Runtime notices and licenses: https://github.com/oven-sh/bun/blob/bun-v1.5.0/LICENSE.md\n')}
 const zip=zipSync(files,{level:5,mtime:new Date(2026,0,1)})
 assert.ok(bytes.equals(unzipSync(zip)[bin]))
 const name='FIXVIBE-Codex-'+target+'-'+pkg.version+'.zip'
 writeFileSync(out+'/'+name,zip)
 sums.push(createHash('sha256').update(zip).digest('hex')+'  '+name)
 console.log('PASS',name,zip.length)
}
writeFileSync(out+'/NATIVE-SHA256.txt',sums.join('\n')+'\n')
