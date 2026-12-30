import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {homedir} from 'node:os'
import {projectReference,checkedProfile} from './setup.mjs'

// A fresh local Codex session handles OAuth itself. No tokens or command lines
// from WordPress or a browser are accepted. Never send a prompt or a write.
export async function inspectAccess(call,preferred){
 if(preferred!==undefined)projectReference(preferred)
 const check=site=>call('connection_status',{verify:true,...(site?{site}:{})})
 let result=await check(preferred)
 if(!result.verified&&result.code==='select_site'&&Array.isArray(result.sites)){
  const sites=result.sites.map(s=>JSON.parse(projectReference(s)).site)
  if(preferred)throw Error('Project site not authorized. Check the exact domain and installation path. If the site moved, review and save permissions in WordPress at its new address, then reconnect Codex.')
  return {sites}
 }
 if(result.verified!==true||result.profile!=='public_v4'||!result.permissions||result.permissions.site_info!=='read')throw Error('No verified v4 access. Check the site key, permissions and login.')
 const site=JSON.parse(projectReference(result.site)).site
 if(preferred&&preferred!==site)throw Error('Project site mismatch.')
 const info=await call('site_info',{site})
 if(info.site!==site||typeof info.fixvibe!=='string'||!/^[45678]\.\d+\.\d+(?:-(?:alpha|beta|rc)\.\d+)?$/.test(info.fixvibe)
    ||('version' in result&&result.version!==info.fixvibe)||('profile' in info&&info.profile!==result.profile)
    ||('url' in info&&info.url!=='https://'+site&&info.url!=='https://'+site+'/'))throw Error('WordPress identity or version mismatch.')
 const counts={read:0,review:0,direct_low_risk:0}
 for(const mode of Object.values(result.permissions)){
  if(!Object.hasOwn(counts,mode))throw Error('Unsupported grant.')
  counts[mode]++
 }
 if('permitted_count' in result&&result.permitted_count!==Object.keys(result.permissions).length)throw Error('Inconsistent permissions. Verify again.')
 const expiry=[result.expires,result.grant_expires].filter(Boolean).map(Date.parse)
 if(expiry.some(x=>!Number.isFinite(x)||x<=Date.now()))throw Error('Expired or invalid grant.')
 return {site,version:info.fixvibe,...counts,expires:expiry.length?new Date(Math.min(...expiry)).toISOString():null}
}
export function verificationError(code){
 if(['timeout','http_502','http_503','http_504'].includes(code))return Object.assign(Error('Temporary verification failure. Check connectivity.'),{retry:true})
 if(code==='rate_limited'||code==='http_429'||code==='busy')return Error('Verification is busy. Wait before retrying. No login changes needed.')
 if(code==='http_403')return Error('WordPress blocked verification (403). Check the site firewall and permissions.')
 if(code==='dns'||code==='tls')return Error('Check DNS and HTTPS for the selected site before retrying.')
 if(['expired_or_revoked','authorize_site','policy_changed'].includes(code))return Object.assign(Error('Review site permissions in WordPress, then use --repair to authorize access.'),{renew:true})
 return Error('Access not verified. Check WordPress, the account and gateway availability.')
}
export async function verifyOnce(preferred,cli='codex',profile='fixvibe'){
 checkedProfile(profile)
 if(profile!=='fixvibe')projectReference(preferred)
 const cwd=homedir()
 const app=spawn(cli,['app-server'],{cwd,windowsHide:true,stdio:['pipe','pipe','ignore']})
 const closed=new Promise(resolve=>app.once('close',resolve))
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
   const reply=await rpc('mcpServer/tool/call',{threadId:thread.id,server:profile,tool,arguments:args})
   let data
   try{data=JSON.parse(reply.content[0].text)}catch{throw offline()}
   if(reply.isError&&data.code!=='select_site')throw verificationError(data.code||data.error)
   return data
  },preferred)
 }finally{
  clearTimeout(timer)
  app.stdin.destroy()
  app.stdout.destroy()
  if(app.exitCode===null&&app.signalCode===null)app.kill()
  await closed
 }
}
export async function verify(preferred,run=verifyOnce){
 try{return await run(preferred)}catch(error){
  if(!error.retry)throw error
  await new Promise(resolve=>setTimeout(resolve,750))
  return run(preferred)
 }
}
