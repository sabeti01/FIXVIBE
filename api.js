async function wp(c,name,args={}){
 const res=await fetch(c.url,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(25000),headers:{Authorization:'Bearer '+c.key,'Content-Type':'application/json',Accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})})
 if(!res.ok)throw Error('HTTP '+res.status)
 const data=await res.json()
 if(!data.result?.content?.[0]?.text)throw Error('Check tool permissions')
 return data.result
}
const tool=(name,description,props={},required=[],write=false)=>({name,description,securitySchemes:[{type:"oauth2",scopes:["wordpress"]}],inputSchema:{type:'object',properties:Object.fromEntries(Object.entries(props).map(([k,v])=>[k,{type:v}])),required,additionalProperties:false},annotations:{readOnlyHint:!write,destructiveHint:write,openWorldHint:true}})
const tools=[
 tool('connection_status','Show FIXVIBE connection status and connected WordPress domain.'),
 tool('site_info','Read live WordPress site title, URL, theme and version.'),
 tool('read_content','Read a WordPress collection or record. Route example /wp/v2/posts or /wp/v2/pages/42. params is an optional object.',{route:'string',params:'object'},['route']),
 tool('change_content','Request creation or update of a WordPress post or page. POST to /wp/v2/posts or /wp/v2/pages/42. Default to draft for new content. Confirm target and publication with user. A ticket is pending, not published.',{route:'string',params:'object'},['route','params'],true),
 tool('check_approval_status','Check a WordPress approval ticket.',{ticket:'string'},['ticket']),
 tool('audit_page','Inspect a public page or post.',{id:'integer'},['id']),
 tool('search_images','Find images in the site media library.',{query:'string'},['query'])
]
const json=x=>Response.json(x,{headers:{'Cache-Control':'no-store'}})
const msg=(text,isError=false)=>({content:[{type:'text',text}],isError})
export default {async fetch(req,env,ctx){
 const u=new URL(req.url)
 const path=u.pathname
 if(req.method!=='POST')return new Response(null,{status:405})
 const q=await req.json().catch(()=>({}))
 const rpc=result=>json({jsonrpc:'2.0',id:q.id??null,result})
 if(path==='/mcp'){
 if(q.method==='server/discover')return rpc({supportedVersions:['2026-07-28'],capabilities:{tools:{}}})
 if(q.method==='initialize')return rpc({protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'FIXVIBE',version:'1.0.0'}})
 if(q.method==='tools/list')return rpc({tools})
 if(q.method==='ping')return rpc({})
 if(q.method?.startsWith('notifications/'))return new Response(null,{status:202})
 if(q.method!=='tools/call')return json({jsonrpc:'2.0',id:q.id,error:{code:-32601,message:'Unknown method'}})
 }
 try{const c=ctx.props;const status={connected:true,host:new URL(c.url).hostname}; const name=q.params?.name,a=q.params?.arguments||{}
 if(name==='connection_status')return rpc(msg(JSON.stringify(status)))
 if(!c)return rpc(msg('Connect your WordPress site in the private FIXVIBE settings page first.',true))
 if(!tools.some(t=>t.name===name))return rpc(msg('Unknown tool',true))
 if(name==='change_content'){
 if(!/^\/wp\/v2\/(posts|pages)(\/\d+)?$/.test(a.route)||!a.params||Object.keys(a.params).some(x=>!['title','content','excerpt','status','slug','featured_media','categories','tags'].includes(x)))return rpc(msg('Unsupported route or fields',true))
 if(!/\d$/.test(a.route)&&!a.params.status)a.params.status='draft'
 }
 if(['read_content','change_content'].includes(name))return rpc(await wp(c,'rest_api',{route:a.route,method:name==='read_content'?'GET':'POST',params:a.params||{}}))
 return rpc(await wp(c,name,a))
 }catch(e){const error=/^HTTP [0-9]{3}$/.test(e.message)?e.message:'اتصال برقرار نشد. آدرس، کلید، HTTPS و دسترسی وردپرس را بررسی کن.'
 return path==='/mcp'?rpc(msg(error,true)):json({error})}
}}


