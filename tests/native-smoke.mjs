import {execFileSync,spawnSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,chmodSync,unlinkSync,rmdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,delimiter,resolve} from 'node:path'
import assert from 'node:assert/strict'
import pkg from '../package.json' with {type:'json'}
const dir=mkdtempSync(join(tmpdir(),'fxv-native-'))
const binary=resolve(process.argv[2])
const win=process.platform==='win32'
const stub=join(dir,win?'codex.exe':'codex')
const script=win?join(dir,'fixture.cjs'):stub
try{
 writeFileSync(script, String.raw`#!/usr/bin/env node
const args=process.argv.slice(2)
const name=process.env.NAMED_TEST==='1'?'fixvibe_example':'fixvibe'
if(args.join(' ')==='mcp get '+name+' --json'){
 console.log(JSON.stringify({name,enabled:true,transport:{type:'streamable_http',url:'https://fixvibe-connect.fixam01.chatgpt.site/api/mcp'}}))
}else if(args.join(' ')==='mcp list --json'){
 console.log(JSON.stringify([{name,enabled:true,auth_status:process.env.SIGNED_OUT?'not_logged_in':'oauth'}]))
}else if(args.join(' ')==='app-server'){
 const site='fixture.example/shop'
 require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
  const q=JSON.parse(line)
  if(q.method==='initialized')return
  let result={}
  if(q.method==='thread/start'){
   if(!q.params.ephemeral||q.params.sandbox!=='read-only')process.exit(4)
   result={thread:{id:'local'}}
  }else if(q.method==='mcpServer/tool/call'){
   const p=q.params
   let data
   if(p.server!==name||name!=='fixvibe'&&p.arguments.site!==site)process.exit(4)
   if(p.tool==='connection_status'&&p.arguments.verify===true)data={verified:true,site,profile:'public_v4',permissions:{site_info:'read',draft_create:'review'}}
   else if(p.tool==='site_info'&&p.arguments.site===site)data={site:process.env.MISMATCH?'wrong.example':site,fixvibe:'8.1.0-rc.1'}
   else process.exit(4)
   result={content:[{type:'text',text:JSON.stringify(data)}]}
  }else if(q.method!=='initialize')process.exit(4)
  console.log(JSON.stringify({id:q.id,jsonrpc:'2.0',result}))
 })
}else process.exit(4)
`)
 if(win)execFileSync(resolve(process.argv[3]),['build','--compile','--outfile',stub,script],{cwd:dir})
 else chmodSync(stub,0o700)
 const env={PATH:dir+delimiter+process.env.PATH,HOME:dir}
 if(win)Object.assign(env,{USERPROFILE:dir,SystemRoot:process.env.SystemRoot,TEMP:dir,TMP:dir})
 const run={env,encoding:'utf8',timeout:30000,cwd:dir}
 assert.equal(execFileSync(binary,['--version'],run).trim(),'FIXVIBE '+pkg.version)
 assert.match(execFileSync(binary,['--check'],run),/Verified fixture\.example\/shop.*\nRead 1 · Review 1/)
 const named={...run,env:{...env,NAMED_TEST:'1'}}
 const selected=['--check-site','fixvibe_example','fixture.example/shop']
 assert.match(execFileSync(binary,selected,named),/Verified fixture\.example\/shop/)
 assert.equal(spawnSync(binary,['--check-site','fixvibe_example','https://other.example'],named).status,1)
 assert.equal(spawnSync(binary,['--check-site','other','fixture.example/shop'],named).status,1)
 assert.equal(spawnSync(binary,selected,{...named,env:{...named.env,SIGNED_OUT:'1'}}).status,1)
 console.log('PASS dedicated profile and exact site checks')
 for(let i=1;i<=10;i++){
  const returned=spawnSync(binary,[],run)
  assert.equal(returned.status,0,returned.stderr)
  assert.match(returned.stdout,/Verified fixture\.example\/shop.*\nRead 1 · Review 1/)
  assert.doesNotMatch(returned.stdout,/Press Enter|\[y\/N\]|Site number/)
 }
 console.log('PASS 10 native launches without input on an existing single-site CLI fixture (simulated CLI, no browser)')
 const mismatch=spawnSync(binary,['--check'],{...run,env:{...env,MISMATCH:'1'}})
 assert.equal(mismatch.status,1)
 assert.match(mismatch.stderr,/identity or version mismatch/)
 const signedOut=spawnSync(binary,['--check'],{...run,env:{...env,SIGNED_OUT:'1'}})
 assert.equal(signedOut.status,1)
 assert.match(signedOut.stderr,/Codex is signed out/)
 assert.doesNotMatch(signedOut.stdout,/Verifying WordPress/)
 console.log('PASS',process.platform,process.arch,'native launcher, isolated Codex protocol, site mismatch denied')
}finally{
 if(win)unlinkSync(script)
 try{unlinkSync(stub)}catch(e){if(e.code!=='ENOENT')throw e}
 rmdirSync(dir)
}
