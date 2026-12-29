import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {homedir} from 'node:os'
import {projectReference} from './setup.mjs'

// A fresh local Codex session handles OAuth itself. No tokens or command lines
// from WordPress or a browser are accepted. Never send a prompt or a write.
export async function inspectAccess(call,preferred){
 if(preferred!==undefined)projectReference(preferred)
 const check=site=>call('connection_status',{verify:true,...(site?{site}:{})})
 let result=await check(preferred)
 if(!result.verified&&result.code==='select_site'&&Array.isArray(result.sites)){
  const sites=result.sites.map(s=>JSON.parse(projectReference(s)).site)
  if(preferred)throw Error('Project site not authorized. Check this project mapping and grant.')
  return {sites}
 }
 if(result.verified!==true||result.profile!=='public_v4'||!result.permissions||result.permissions.site_info!=='read')throw Error('No verified v4 access. Check the site key, permissions and login.')
 const site=JSON.parse(projectReference(result.site)).site
 if(preferred&&preferred!==site)throw Error('Project site mismatch.')
 const info=await call('site_info',{site})
 if(info.site!==site||typeof info.fixvibe!=='string'||!/^[45]\.\d+\.\d+(?:-(?:alpha|beta|rc)\.\d+)?$/.test(info.fixvibe))throw Error('WordPress identity or version mismatch.')
 const counts={read:0,review:0,direct_low_risk:0}
 for(const mode of Object.values(result.permissions)){
  if(!Object.hasOwn(counts,mode))throw Error('Unsupported grant.')
  counts[mode]++
 }
 const expiry=[result.expires,result.grant_expires].filter(Boolean).map(Date.parse)
 if(expiry.some(x=>!Number.isFinite(x)||x<=Date.now()))throw Error('Expired or invalid grant.')
 return {site,version:info.fixvibe,...counts,expires:expiry.length?new Date(Math.min(...expiry)).toISOString():null}
}
export async function verifyOnce(preferred,cli='codex'){
 const cwd=homedir()
 const app=spawn(cli,['app-server'],{cwd,windowsHide:true,stdio:['pipe','pipe','ignore']})
 let failed=false
 app.on('error',()=>{failed=true})
 app.stdin.on('error',()=>{failed=true})
 const lines=createInterface({input:app.stdout})[Symbol.asyncIterator]()
 let id=0
 const send=data=>app.stdin.write(JSON.stringify(data)+'\n')
 const offline=()=>Object.assign(Error('Codex verification unavailable. Check your network or use Repair.'),{retry:true})
 async function rpc(method,params){
  send({jsonrpc:'2.0',id:++id,method,params})
  for(;;){
   const line=await lines.next()
   if(line.done||failed)throw offline()
   const response=JSON.parse(line.value)
   if(response.id!==id||response.method)continue
   if(response.error)throw offline()
   return response.result
  }
 }
 const timer=setTimeout(()=>app.kill(),45000)
 try{
  await rpc('initialize',{clientInfo:{name:'fixvibe_check',version:'1.0.0'}})
  send({jsonrpc:'2.0',method:'initialized'})
  const {thread}=await rpc('thread/start',{cwd,ephemeral:true,sandbox:'read-only',approvalPolicy:'never'})
  return await inspectAccess(async(tool,args)=>{
   const reply=await rpc('mcpServer/tool/call',{threadId:thread.id,server:'fixvibe',tool,arguments:args})
   let data
   try{data=JSON.parse(reply.content[0].text)}catch{throw offline()}
   if(reply.isError&&data.code!=='select_site'){
    if(['timeout','http_502','http_503','http_504'].includes(data.code))throw offline()
    throw Error('Access not verified. Check WordPress, then use Repair to renew access.')
   }
   return data
  },preferred)
 }finally{clearTimeout(timer);app.kill()}
}
export async function verify(preferred,run=verifyOnce){
 try{return await run(preferred)}catch(error){
  if(!error.retry)throw error
  await new Promise(resolve=>setTimeout(resolve,750))
  return run(preferred)
 }
}
