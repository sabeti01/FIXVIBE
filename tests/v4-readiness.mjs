// Publisher smoke test. Network traffic requires a deliberate --live invocation.
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import pkg from '../package.json' with {type:'json'}
import {registry,revision,previous} from '../src/v4-catalog.js'

const origin='https://fixvibe-connect.fixam01.chatgpt.site'
const audience=origin+'/api/mcp'
const resourcePath='/.well-known/oauth-protected-resource/api/mcp'
const protocol='2025-11-25'
const anonymous=['connection_status','site_info','read_content','change_content','check_approval_status']
const expectedChallenge='Bearer resource_metadata="'+origin+resourcePath+'", scope="wordpress"'
const same=(list,values)=>Array.isArray(list)&&list.length===values.length&&values.every(x=>list.includes(x))
// A deliberately separate diagnostic. It never satisfies the v6 release gate.
const gateway5=process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url&&process.argv[3]==='--gateway5'
const targetVersion=gateway5?'5.0.0-rc.3':pkg.version
const targetRevision=gateway5?previous:revision
const exactVersion=v=>v===targetVersion?null:'version_mismatch'
const release=v=>typeof v==='string'&&/^\d{1,5}\.\d{1,5}\.\d{1,5}(?:-(?:alpha|beta|rc)\.\d{1,5})?$/.test(v)?v:undefined

function health(doc,row){
 if(doc?.service!=='FIXVIBE Connect'||doc.mcp!==audience)return 'wrong_gateway'
 row.observedVersion=release(doc.version)
 if(gateway5&&(![doc.form_handoff,doc.review_rollout,doc.codex_loopback].every(v=>v===true)))return 'unsupported_handoff'
 return exactVersion(doc.version)||(doc.ready!==true?'gateway_not_ready':
   !same(doc.profiles,['legacy','public_v4'])?'profile_mismatch':doc.revision!==targetRevision?'registry_mismatch':null)
}
function home(html){
 if(!html.includes('FIXVIBE')||!html.includes('/signin-with-chatgpt?return_to=%2F')||!html.includes('id="login"'))return 'unexpected_page'
 return html.includes('GitHub · '+targetVersion+'</a>')?null:'version_mismatch'
}
function oauth(doc){
 if(doc?.issuer!==origin||doc.authorization_response_iss_parameter_supported!==true)return 'oauth_issuer'
 for(const [field,path] of [['authorization','authorize'],['token','token'],['registration','register'],['revocation','revoke']]){
  if(doc[field+'_endpoint']!==origin+'/oauth/'+path)return 'oauth_endpoint'
 }
 if(!same(doc.code_challenge_methods_supported,['S256']))return 'oauth_pkce'
 if(!same(doc.grant_types_supported,['authorization_code','refresh_token'])||
    !same(doc.response_types_supported,['code'])||!same(doc.token_endpoint_auth_methods_supported,['none'])||
    !same(doc.revocation_endpoint_auth_methods_supported,['none'])||
    !same(doc.scopes_supported,['wordpress','offline_access']))return 'oauth_metadata'
 return null
}
function resource(doc){
 return doc?.resource===audience&&same(doc.authorization_servers,[origin])&&same(doc.bearer_methods_supported,['header'])&&
   same(doc.scopes_supported,['wordpress','offline_access'])?null:'oauth_resource'
}
function init(doc,row){
 const result=doc.result
 if(result?.protocolVersion!==protocol||!result.capabilities?.tools||result.serverInfo?.name!=='FIXVIBE Connect')return 'mcp_initialize'
 row.observedVersion=release(result.serverInfo.version)
 return exactVersion(result.serverInfo.version)
}
function discovery(doc){
 const list=doc.result?.tools
 if(!Array.isArray(list)||!same(list.map(t=>t?.name),anonymous)||doc.result.nextCursor!==undefined)return 'mcp_catalog'
 for(const t of list){
  if(t.annotations?.readOnlyHint!==(t.name!=='change_content')||t.securitySchemes?.length!==1||
    t.securitySchemes[0]?.type!=='oauth2'||!same(t.securitySchemes[0].scopes,['wordpress']))return 'mcp_tool_metadata'
 }
 return null
}
function challenge(doc,row,headers){
 return doc.result?.isError===true&&headers.get('www-authenticate')===expectedChallenge&&
    same(doc.result?._meta?.['mcp/www_authenticate'],[expectedChallenge])?null:'oauth_challenge'
}
const probes=[
 {id:'health',path:'/health',validate:health},
 {id:'home',path:'/',html:true,validate:home},
 {id:'issuer',path:'/.well-known/oauth-authorization-server',validate:oauth},
 {id:'resource',path:resourcePath,validate:resource},
 {id:'resource_root',path:'/.well-known/oauth-protected-resource',validate:resource},
 {id:'initialize',path:'/api/mcp',rpc:{id:1,method:'initialize',params:{protocolVersion:protocol,capabilities:{},clientInfo:{name:'fixvibe-check',version:pkg.version}}},validate:init},
 {id:'catalog',path:'/api/mcp',rpc:{id:2,method:'tools/list'},validate:discovery},
 {id:'challenge',path:'/api/mcp',rpc:{id:3,method:'tools/call',params:{name:'connection_status',arguments:{}}},status:401,validate:challenge}
]

// Bound the decoded body even if the proxy compresses it or omits Content-Length.
async function bounded(response,limit){
 if(!response.body)return ''
 const reader=response.body.getReader(),decoder=new TextDecoder()
 let body='',n=0
 try{
  for(;;){
   const {value,done}=await reader.read()
   if(done)return body+decoder.decode()
   n+=value.byteLength
   if(n>limit){await reader.cancel();return null}
   body+=decoder.decode(value,{stream:true})
  }
 }finally{reader.releaseLock()}
}

async function probe(send,spec){
 const row={id:spec.id,path:spec.path,status:null,problem:null}
 const {rpc,html,path}=spec
 const signal=AbortSignal.timeout(10000)
 try{
  const headers={Accept:html?'text/html':'application/json','Cache-Control':'no-cache'}
  const options={method:rpc?'POST':'GET',headers,redirect:'manual',credentials:'omit',referrerPolicy:'no-referrer',signal}
  if(rpc){
   headers['Content-Type']='application/json'
   options.body=JSON.stringify({jsonrpc:'2.0',...rpc})
  }
  const response=await send(origin+path,options)
  const status=row.status=response.status
  const ray=response.headers.get('cf-ray')
  if(/^[a-f\d]{16,24}(?:-[A-Z]{3})?$/i.test(ray))row.ray=ray
  const media=(response.headers.get('content-type')||'').split(';')[0].trim().toLowerCase()
  const body=await bounded(response,html?524288:65536)
  if(response.redirected||(status>=300&&status<400))row.problem='redirect'
  else if(response.headers.get('cf-mitigated')==='challenge'||(
    row.ray&&[403,429,503].includes(status)&&media==='text/html'&&
    /Attention Required! \| Cloudflare|cf-error-details|\/cdn-cgi\/challenge-platform\/|Sorry, you have been blocked/i.test(body||'')))row.problem='edge_block'
  else if(status===403)row.problem='forbidden'
  else if(status===429)row.problem='rate_limited'
  else if(spec.id==='challenge'&&status!==401)row.problem='oauth_challenge_status'
  else if(status!==(spec.status||200))row.problem='unexpected_http'
  else if(body===null)row.problem='oversize_response'
  else if(media!==(html?'text/html':'application/json'))row.problem='content_type'
  else{
   let doc=body
   if(!html){
    try{doc=JSON.parse(body)}catch{row.problem='invalid_json';return row}
   }
   if(rpc&&(doc?.jsonrpc!=='2.0'||doc.id!==rpc.id||doc.error!==undefined))row.problem='mcp_response'
   else if(!html&&(!doc||typeof doc!=='object'||Array.isArray(doc)))row.problem='invalid_document'
   else row.problem=spec.validate(doc,row,response.headers)
  }
 }catch(e){
  row.problem=signal.aborted||e?.name==='TimeoutError'?'timeout':'transport_error'
 }
 return row
}

export async function checkReadiness(send){
 const report={checkedAt:new Date().toISOString(),origin,expectedVersion:targetVersion,expectedRevision:targetRevision,
   scope:gateway5?'anonymous_gateway5_compatibility_only':'anonymous_public_smoke',passed:false,checks:[]}
 if(createHash('sha256').update(JSON.stringify(registry)).digest('hex')!==revision){
  report.problems=['local_registry_mismatch']
  return report
 }
 for(const spec of probes)report.checks.push(await probe(send,spec))
 report.problems=[...new Set(report.checks.map(row=>row.problem).filter(Boolean))]
 report.passed=report.problems.length===0
 return report
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 if(process.argv.length!==(gateway5?4:3)||process.argv[2]!=='--live'){
  console.error('Usage: node tests/v4-readiness.mjs --live [--gateway5]')
  process.exitCode=2
 }else{
  const report=await checkReadiness(fetch)
  console.log(JSON.stringify(report,null,2))
  process.exitCode=report.passed?0:1
 }
}
