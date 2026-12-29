import html from './dashboard.html'
import zip from 'fxv:zip'
import version from 'fxv:version'
import {tools,byName,list,lookup} from './catalog.js'
import {registry,id,json,msg,problem,Problem,setup,wp,un,unpack,hash,probeStatus} from './core.js'
import {fleet,history,independent,service,diagnose,compact,page} from './resources.js'

function validate(spec,args){
 const schema=spec.inputSchema
 for(const k of schema.required)if(!Object.hasOwn(args,k))throw new Problem('argument','Missing '+k)
 for(const [k,v] of Object.entries(args)){
   const t=schema.properties[k]?.type
   if(!t||!(t==='array'?Array.isArray(v):t==='integer'?Number.isSafeInteger(v):typeof v===t&&v!==null&&!Array.isArray(v)))throw new Problem('argument','Invalid field '+k.slice(0,40))
   const sub=schema.properties[k]
   if(t==='object'&&sub.properties){
     if(sub.required.some(p=>!Object.hasOwn(v,p))||Object.keys(v).some(p=>!Object.hasOwn(sub.properties,p)||typeof v[p]!=='string'||!new RegExp(sub.properties[p].pattern).test(v[p])))throw new Problem('argument','Invalid '+k+' fields. Check capabilities for '+spec.name)
   }
 }
 if(!spec.annotations.readOnlyHint&&!/^[A-Za-z0-9._:-]{8,128}$/.test(args.request_id))throw new Problem('id','Provide a stable request UUID')
}
async function call(ctx,name,a){
 const {reg}=ctx
 if(name==='connection_status')return msg({...reg.status(),server:version,tools:list(ctx.profile).length,profile:ctx.profile})
 if(name==='capabilities')return msg(lookup(a))
 if(name.startsWith('fleet_'))return fleet(ctx,name,a)
 const spec=byName.get(name),write=!spec.annotations.readOnlyHint
 const c=a.site?reg.get(a.site):reg.sites.length===1&&!write?reg.sites[0]:null
 ctx.c=c
 ctx.site=c?id(c):a.site
 delete a.site
 if(!ctx.site)throw new Problem('site','Use an exact site from connection_status')
 if(name==='diagnose')return msg(await diagnose(ctx))
 if(name.startsWith('host_')||name==='visual_check')return independent(ctx,name,a)
 if(!c)throw new Problem('site','Unknown site')
 if(write&&c.mode!=='review')throw new Problem('readonly','Read-only key')
 if(name==='php_draft_request'){
   if(c.mode!=='review')throw new Problem('readonly','Read-only key')
   const status=await wp(c,'theme_status',{})
   if(status.isError)return status
   const draft=unpack(status).php_draft
   return msg({draft: draft||null,action:draft?'Use this slug for the approved private draft':'Ask the owner to enable PHP draft access in WordPress > FIXVIBE. No permission was granted.'})
 }
 if(['php_draft_patch','php_draft_slice'].includes(name)&&(!/^php-[a-f0-9]{24}$/.test(a.slug)||!a.path.endsWith('.php')))throw new Problem('argument','Use the approved PHP draft slug and path')
 if(name==='php_draft_patch')name='draft_edit'
 if(name==='php_draft_slice'){
   const response=await wp(c,'draft_read',{slug:a.slug,path:a.path})
   if(response.isError)return response
   const row=unpack(response),start=a.offset??0
   const bytes=new TextEncoder().encode(row.content)
   if(start<0||start>bytes.length||(start&&!a.sha256)||(a.sha256!==undefined&&row.sha256!==a.sha256)||(bytes[start]&192)===128)throw new Problem('argument','Invalid offset or stale hash')
   let end=Math.min(start+4096,bytes.length)
   while((bytes[end]&192)===128)end--
   return msg({...row,slug:a.slug,content:new TextDecoder('utf-8',{ignoreBOM:true}).decode(bytes.slice(start,end)),next_offset:end<bytes.length?end:null})
 }
 if(name==='result_page')return page(ctx,a)
 if(name==='recent_activity')return msg(await history(ctx))
 if(name==='locate_source'){
   if(!a.query.trim()||a.query.length>160)throw new Problem('argument','Supply a short literal')
   const search=await wp(c,'search_files',{query:a.query},undefined,undefined,{kind:'first_slice'})
   if(search.isError)return compact(ctx,search)
   const rows=unpack(search)
   if(rows?.fxv_observation==='first_slice'&&Number.isInteger(rows.matches)){
     const {fxv_observation,...data}=rows
     return compact(ctx,msg(data))
   }
   if(!Array.isArray(rows))throw new Problem('protocol','Invalid search result')
   if(!rows.length)return msg({matches:0})
   const [path,line]=rows[0]
   const slice=await wp(c,'read_slice',{path,input:{query:a.query,start:line,limit:2}})
   if(slice.isError)return compact(ctx,slice)
   return compact(ctx,msg({...unpack(slice),matches:rows.length,more:rows.slice(1,5).map(([p,n])=>[p,n])}))
 }
 if(name==='approval_readback'){
   if(!/^[a-f0-9]{24}$/.test(a.ticket)||[a.path,a.id,a.route].filter(v=>v!==undefined).length!==1)throw new Problem('argument','Supply the approval ticket and one target')
   const observe={kind:'approved',path:a.path,id:a.id,route:a.route,query:a.query}
   const status=await wp(c,'check_approval_status',{ticket:a.ticket},undefined,undefined,observe)
   const receipt=unpack(status)
   if(status.isError||receipt?.status!=='applied')return compact(ctx,status)
   if(receipt.fxv_observation==='approved'&&Object.hasOwn(receipt,'observed'))
      return compact(ctx,msg({status:receipt.status,change_id:receipt.change_id,observed:receipt.observed}))
   let result
   if(a.path)result=await wp(c,'read_slice',{path:a.path,input:{query:a.query,limit:3}})
   else if(a.id)result=await wp(c,'document_slice',{id:a.id,input:{kind:'elementor',query:a.query,limit:2}})
   else if(/^\/wp\/v2\/(posts|pages)\/[1-9]\d*$/.test(a.route))result=await wp(c,'rest_api',{method:'GET',route:a.route,params:{_fields:'id,title,status'}})
   else throw new Problem('argument','Unsupported verification target')
   return compact(ctx,msg({status:receipt.status,change_id:receipt.data?.change_id,observed:unpack(result),read_error:result.isError||undefined},result.isError))
 }
 const rid=write?a.request_id:undefined
 if(write)delete a.request_id
 if(name==='rest_api'&&!['POST','PATCH','PUT','DELETE'].includes(a.method))throw new Problem('method','Use read_content for GET')
 if(name==='change_content'){
   if(!/^\/wp\/v2\/(posts|pages)(\/\d+)?$/.test(a.route)||Object.keys(a.params).some(k=>!['title','content','excerpt','status','slug','featured_media','categories','tags'].includes(k)))throw new Problem('fields','Unsupported route or fields')
   if(!/\d$/.test(a.route)&&!a.params.status)a.params.status='draft'
 }
 const alias=['read_content','change_content'].includes(name)
 const args=alias?{route:a.route,method:write?'POST':'GET',params:a.params||{}}:a
 // Prevent automatic writes through a legacy endpoint without retry receipts.
 if(write){
   let check
   try{check=await probeStatus(c)}
   catch(e){return msg({...problem(e),state:'not_submitted',request_id:rid},true)}
   const state=unpack(check)
   if(check.isError||state?.site!==ctx.site||!state.scope_epoch||!state.review)throw new Problem('upgrade','نسخهٔ ۳.۱ و مجوز بازبینی وردپرس را بررسی کنید.')
 }
 let result
 try{result=await wp(c,alias?'rest_api':name,args,rid)}
 catch(e){
   if(!write)throw e
   if(e?.data?.status===404)return msg({code:'intent_unavailable',request_id:rid,error:'مسیر ثبت تغییر در دسترس نیست. نسخهٔ ۳.۱ و مسیر REST را بررسی کنید.'},true)
   try{
    const receipt=await wp(c,'approval_status',{request_id:rid})
    const v=unpack(receipt)
    if(!receipt.isError&&['submitted','completed'].includes(v.state))return msg({request_id:rid,reconciled:true,state:v.state,pending_approval:v.ticket,verify:true})
   }catch{}
   return msg({...problem(e),state:'uncertain',request_id:rid,action:'Check approval_status and the target before retrying. Do not generate a fresh ID.'},true)
 }
 if(name==='site_info'&&!result.isError){
   const info=unpack(result)
   if(info?.additional_css?.length>300){
     info.css_length=info.additional_css.length
     delete info.additional_css
     return msg({...info,detail:'CSS omitted. Use a scoped read for design work.'})
   }
 }
 // Small theme files fit in one MCP response. Avoid an encrypted page
 // and a fresh WordPress permission probe for every 720 characters.
 if(name==='draft_read'&&!result.isError&&a.path.endsWith('.php')&&
    new TextEncoder().encode(result.content[0].text).length<=16384)return result
 return compact(ctx,result)
}
async function dispatch(ctx,q){
 const name=q.params?.name,args={...q.params?.arguments},spec=byName.get(name)
 if(!spec||!list(ctx.profile).includes(spec))return msg({error:'Unknown tool'},true)
 validate(spec,args)
 const start=Date.now()
 let result
 try{result=await call(ctx,name,args)}
 catch(e){result=msg(problem(e),true)}
 if(ctx.site&&(ctx.c||name.startsWith('host_')&&service(ctx,'host'))&&name!=='recent_activity'&&(!spec.annotations.readOnlyHint||result.isError||name==='diagnose'||ctx.env.FXV_AUDIT_READS==='1')){
   const v=unpack(result)
   const status=result.isError?'failed':v?.pending_approval?'pending':v?.state||v?.status||'ok'
   const entry={at:start,name,ms:Date.now()-start,bytes:new TextEncoder().encode(result.content[0].text).length,status:['pending','pending_approval','ok','failed','complete','completed','applied','submitted','uncertain','passed'].includes(status)?status:'other'}
   const task=history(ctx,entry).catch(()=>{})
   if(ctx.waitUntil)ctx.waitUntil(task)
   else await task
 }
 return result
}
export default {async fetch(req,env,execution){
 const u=new URL(req.url),path=u.pathname,user=req.headers.get('oai-authenticated-user-id')
 const profile=env.FXV_PROFILE||'full'
 const http=(status)=>new Response(null,{status})
 if(path==='/plugin.zip'&&req.method==='GET'&&user)return new Response(un(zip),{headers:{'Content-Type':'application/zip','Content-Disposition':'attachment; filename=FIXVIBE-'+version+'.zip','Cache-Control':'private, no-store'}})
 if(path==='/'&&req.method==='GET'&&user)return new Response(html.replaceAll('__VERSION__',version).replaceAll('__ACCOUNT__',(await hash(user)).slice(0,12)),{headers:{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"}})
 if(req.method!=='POST')return http(405)
 if(path!=='/mcp'&&path!=='/setup')return http(404)
 if(Number(req.headers.get('Content-Length'))>2400000)return http(413)
 const q=await req.json().catch(()=>null)
 if(!q||typeof q!=='object')return http(400)
 const rpc=result=>json({jsonrpc:'2.0',id:q.id??null,result})
 if(path==='/mcp'){
   if(q.method==='server/discover')return rpc({supportedVersions:['2026-07-28'],capabilities:{tools:{}}})
   if(q.method==='initialize')return rpc({protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'FIXVIBE',version}})
   if(q.method==='tools/list'){
     const selected=list(profile)
     if(env.FXV_PAGINATE!=='1')return rpc({tools:selected})
     const cursor=Number(q.params?.cursor||0)
     if(!Number.isSafeInteger(cursor)||cursor<0||cursor>selected.length)return json({jsonrpc:'2.0',id:q.id,error:{code:-32602,message:'Invalid cursor'}})
     return rpc({tools:selected.slice(cursor,cursor+12),nextCursor:cursor+12<selected.length?String(cursor+12):undefined})
   }
   if(q.method==='ping')return rpc({})
   if(typeof q.method==='string'&&q.method.startsWith('notifications/'))return http(202)
   if(q.method!=='tools/call')return json({jsonrpc:'2.0',id:q.id,error:{code:-32601,message:'Unknown method'}})
 }
 if(!user)return http(401)
 if(path==='/setup'&&(req.headers.get('X-Fixvibe')!=='setup'||req.headers.get('Origin')!==u.origin))return http(403)
 try{
   const reg=await registry(env,user)
   const ctx={reg,user,env,profile,waitUntil:execution?.waitUntil?.bind(execution)}
   if(path==='/setup'){
    if(q.action==='inspect'){
      ctx.site=q.site;ctx.c=reg.get(q.site)
      if(!ctx.c)throw new Problem('unknown','Unknown site')
      const [health,log]=await Promise.all([diagnose(ctx),history(ctx).catch(()=>[])])
      return json({health,log})
    }
    return json(await setup(reg,q))
   }
   return rpc(await dispatch(ctx,q))
 }catch(e){return path==='/mcp'?rpc(msg(problem(e),true)):json(problem(e))}
}}
