import {execFileSync,spawnSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,chmodSync,unlinkSync,rmdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,delimiter,resolve} from 'node:path'
import assert from 'node:assert/strict'
const dir=mkdtempSync(join(tmpdir(),'fxv-native-'))
const binary=resolve(process.argv[2])
const win=process.platform==='win32'
const stub=join(dir,win?'codex.exe':'codex')
const script=win?join(dir,'fixture.cjs'):stub
try{
 writeFileSync(script, String.raw`#!/usr/bin/env node
const args=process.argv.slice(2)
if(args.join(' ')==='mcp get fixvibe --json'){
 console.log(JSON.stringify({name:'fixvibe',enabled:true,transport:{type:'streamable_http',url:'https://fixvibe-connect.fixam01.chatgpt.site/api/mcp'}}))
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
   if(p.server!=='fixvibe')process.exit(4)
   if(p.tool==='connection_status'&&p.arguments.verify===true)data={verified:true,site,profile:'public_v4',permissions:{site_info:'read',draft_create:'review'}}
   else if(p.tool==='site_info'&&p.arguments.site===site)data={site:process.env.MISMATCH?'wrong.example':site,fixvibe:'5.0.0-beta.1'}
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
 assert.match(execFileSync(binary,['--version'],run),/^FIXVIBE 5\.0\.0-beta\.1\b/)
 assert.match(execFileSync(binary,['--check'],run),/Verified fixture\.example\/shop.*\nRead 1 · Review 1/)
 const mismatch=spawnSync(binary,['--check'],{...run,env:{...env,MISMATCH:'1'}})
 assert.equal(mismatch.status,1)
 assert.match(mismatch.stderr,/identity or version mismatch/)
 console.log('PASS',process.platform,process.arch,'native launcher, isolated Codex protocol, site mismatch denied')
}finally{
 if(win)unlinkSync(script)
 try{unlinkSync(stub)}catch(e){if(e.code!=='ENOENT')throw e}
 rmdirSync(dir)
}
