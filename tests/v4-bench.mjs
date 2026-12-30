import {Miniflare} from 'miniflare'
import fs from 'node:fs'
import {randomBytes,randomUUID,createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {revision as currentRevision,previous as v5Revision,classic} from '../src/v4-catalog.js'
import pkg from '../package.json' with {type:'json'}
const gateway='https://fixvibe-connect.fixam01.chatgpt.site'
const site='sample.example.org',root='https://'+site+'/wp-json/fixvibe/v1/'
const callback='https://chatgpt.com/connector_platform_oauth_redirect'
const resource=gateway+'/api/mcp'
const hex=n=>randomBytes(n).toString('hex')
const sha=value=>createHash('sha256').update(value).digest('hex')
export async function run(baseline,previous=false,rcComparison=null){
 const script=rcComparison?.script??fs.readFileSync(baseline?process.env.FXV_CENTRAL_BASELINE:previous?process.env.FXV_CENTRAL_RC1:'dist/central/index.js','utf8')
 if(previous)assert.equal(sha(script),'f910c59d8a0353d96c1cd1b4861db56b37619f99634e2070501caeb251a07aec')
 if(baseline)assert.equal(sha(script),'8d4780da365ba35685954ed8aad896bfc4ebbfef6c7c7b4cb145d0f5dd072473')
 const profile=baseline?'content':'public_v4',fixvibe=baseline?'3.3.0':rcComparison?.version??pkg.version
 // Each known historical binary needs its own matching WordPress contract.
 const revision=previous||fixvibe==='5.0.0-beta.1'?v5Revision:fixvibe==='6.0.0-rc.2'?classic:currentRevision
 const details={central:true,read:true,management:false,draft_direct:false,review:true,profile,site,fixvibe,
  expires:new Date(Date.now()+86400000).toISOString(),rest_url:root+'mcp',installation_id:randomUUID(),epoch:1,direct_until:0,revision,
  tools:{site_info:'read',read_content:'read',operation_status:'read',draft_create:'review'}}
 const key='fxv_'+hex(8)+'_'+hex(32)
 const rollout=baseline?{}:previous?{FXV_V4_PILOT:details.installation_id}:{FXV_V4_PILOT:'none',FXV_REVIEW_ROLLOUT:'review'}
 const mf=new Miniflare({modules:true,script,compatibilityDate:'2026-06-01',bindings:{...rollout,FXV_PUBLIC_V4_WRITES:'1',FXV_SECRET:randomBytes(32).toString('base64')},
 r2Buckets:['BUCKET'],outboundService:async request=>{
    if(request.url===root+'pair')return Response.json({...details,key})
    assert.equal(request.headers.get('authorization'),'Bearer '+key)
    const {params:p}=await request.json()
    const result=p.name==='connector_status'?details:p.name==='site_info'?{site,fixvibe,url:'https://'+site,central:true,mode:'review',title:'Fixture'}:
      p.request_id?(baseline?{pending_approval:hex(12)}:{status:'awaiting_approval',request_id:p.request_id,operation_id:randomUUID(),action:'draft_create'}):
      {status:200,data:[{id:1,status:'publish',title:'Article'}]}
    return Response.json({result:{content:[{type:'text',text:JSON.stringify(result)}]}})
 }})
 try{
  const owner={'oai-authenticated-user-id':'bench'}
  const post=async(path,data,headers,form=false)=>mf.dispatchFetch(gateway+path,{method:'POST',redirect:'manual',
    headers:{'Content-Type':form?'application/x-www-form-urlencoded':'application/json',...headers},
    body:form?new URLSearchParams(data).toString():JSON.stringify(data)})
  const ticket=['FX2',Buffer.from(root+'pair').toString('base64url'),hex(16),hex(24)].join('.')
  const paired=await post('/setup',{action:'pair',site,ticket,profile},{...owner,Origin:gateway,'X-Fixvibe':'setup'})
  assert.equal(paired.status,200)
  const {client_id}=await (await post('/oauth/register',{redirect_uris:[callback],token_endpoint_auth_method:'none'})).json()
  const code_verifier=randomBytes(48).toString('base64url')
  const query=new URLSearchParams({client_id,redirect_uri:callback,response_type:'code',resource,state:randomUUID(),scope:'wordpress offline_access',
    code_challenge_method:'S256',code_challenge:createHash('sha256').update(code_verifier).digest('base64url')})
  const html=await (await mf.dispatchFetch(gateway+'/oauth/authorize?'+query,{headers:owner})).text()
  const flow=html.match(/name="flow" value="([^"]+)"/)[1]
  const choices=baseline?{}:Object.fromEntries(Object.keys(details.tools).map(n=>['tool_0_'+n,'1']))
  const accept=await post('/oauth/authorize',{flow,site_0:'1',choice:'allow',...choices},{Origin:gateway,...owner},true)
  const code=new URL(accept.headers.get('Location')).searchParams.get('code')
  const {access_token}=await (await post('/oauth/token',{grant_type:'authorization_code',code,code_verifier,client_id,redirect_uri:callback,resource},{},true)).json()
  assert.ok(access_token)
  const measure=async(method,params)=>{
    const start=performance.now()
    const response=await post('/api/mcp',{jsonrpc:'2.0',id:1,method,params},{Authorization:'Bearer '+access_token})
    const data=await response.text(),ms=performance.now()-start
    const {result}=JSON.parse(data)
    assert.ok(result&&!result.isError)
    return {ms,bytes:Buffer.byteLength(data)}
  }
  const metrics={fixvibe,sha256:sha(script)}
  for(const [name,n] of rcComparison?['list','site_info','read_content','proposal','connection_status'].map(k=>[k,rcComparison.samples??9]):[['list',4],['site_info',20],['read_content',20],['proposal',10],...baseline?[]:[['connection_status',30]]]){
   const times=[]
   for(let i=0;i<n;i++){
     const request_id=randomUUID()
     const args=name==='connection_status'?{verify:true}:name==='read_content'?{site,route:'/wp/v2/posts'}:name==='proposal'?baseline?
        {site,request_id,route:'/wp/v2/posts',params:{title:'Sample'}}:{site,request_id,type:'post',title:'Sample'}:{site}
     times.push(await measure(name==='list'?'tools/list':'tools/call',name==='list'?{}:
       {name:name==='proposal'?(baseline?'change_content':'draft_create'):name,arguments:args}))
   }
   const sorted=times.map(x=>x.ms).sort((a,b)=>a-b)
   if(rcComparison){metrics[name]=rcComparison.raw?times:sorted;continue}
   metrics[name]={samples:n,p50_ms:+sorted[Math.ceil(n*.5)-1].toFixed(2),p95_ms:+sorted[Math.ceil(n*.95)-1].toFixed(2),p99_ms:+sorted[Math.ceil(n*.99)-1].toFixed(2),max_bytes:Math.max(...times.map(x=>x.bytes))}
  }
  return metrics
 }finally{await mf.dispose()}
}
if(!process.env.FXV_COMPARE_LOCAL){
const report={method:'Local Miniflare R2 and synthetic WordPress transport. OAuth PKCE. Sequential, no network or PHP. Includes cold calls.',runs:[]}
if(process.env.FXV_CENTRAL_RC1){
 report.method+=' Three ABBA blocks, previous pilot vs public approval, fresh storage for each run.'
 for(let block=0;block<3;block++)for(const previous of [true,false,false,true])report.runs.push(await run(false,previous))
}else{
 if(process.env.FXV_CENTRAL_BASELINE)report.runs.push(await run(true))
 report.runs.push(await run(false))
}
console.log(JSON.stringify(report,null,2))
fs.writeFileSync(process.env.FXV_CENTRAL_RC1?'docs/rollout-benchmark.json':'docs/v4-benchmark.json',JSON.stringify(report,null,2)+'\n')
}
