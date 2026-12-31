import test from 'node:test'
import assert from 'node:assert/strict'
import {inspectAccess,verify,verificationError} from '../codex/verify.mjs'
import {setup,endpoint} from '../codex/setup.mjs'

const site='sample.example/shop'
const live={verified:true,profile:'public_v4',site,permissions:{site_info:'read',draft_create:'review'}}
const info={site,fixvibe:'8.1.0-rc.1'}
test('v8 client supports authorized v4-v8 sites and rejects unsupported future versions',async()=>{
 const probe=fixvibe=>inspectAccess(async name=>name==='site_info'?{site,fixvibe}:live)
 assert.equal((await probe('4.0.0-beta.4')).site,site)
 assert.equal((await probe('5.1.0-rc.1')).site,site)
 assert.equal((await probe('6.0.0')).site,site)
 assert.equal((await probe('7.0.0')).site,site)
 assert.equal((await probe('8.0.0')).site,site)
 await assert.rejects(probe('9.0.0'))
})
test('only verify exact site through two reads and report effective scopes',async()=>{
 const calls=[]
 const result=await inspectAccess(async(name,args)=>{
  calls.push([name,args])
  return name==='site_info'?info:live
 },site)
 assert.deepEqual(calls,[['connection_status',{verify:true,site}],['site_info',{site}]])
 assert.deepEqual(result,{site,version:info.fixvibe,read:1,review:1,direct_low_risk:0,expires:null})
})
test('multi-site selection requires an explicit match and cannot fall back to another site',async()=>{
 const selection={verified:false,code:'select_site',sites:[site,'sample.example/other']}
 assert.deepEqual(await inspectAccess(async()=>selection),{sites:selection.sites})
 const calls=[]
 await assert.rejects(inspectAccess(async(name,args)=>{
   calls.push([name,args])
   return selection
 },'another.example'),/review and save permissions in WordPress/)
 assert.deepEqual(calls,[['connection_status',{verify:true,site:'another.example'}]])
 await assert.rejects(inspectAccess(async()=>live,'another.example'))
 await assert.rejects(inspectAccess(async()=>({...selection,sites:['https://bad.example']})))
})
test('rejected, expired, wrong version, unexpected scope and site change fail closed',async()=>{
 for(const delta of [{verified:false},{profile:'legacy'},{expires:'2020-01-01'},{grant_expires:'bad'},{permissions:{site_info:'read',other:'direct'}}]){
  await assert.rejects(inspectAccess(async name=>name==='site_info'?info:{...live,...delta}))
 }
 for(const delta of [{site:'another.example'},{fixvibe:'3.3.0'}])await assert.rejects(inspectAccess(async name=>name==='site_info'?{...info,...delta}:live))
})
test('one fresh verification on transient failure, never on a policy error',async()=>{
 let n=0
 const call=async()=>{if(!n++)throw Object.assign(Error(),{retry:true});return live}
 assert.equal(await verify(site,call),live)
 assert.equal(n,2)
 await assert.rejects(verify(site,async()=>{n++;throw Error('policy')}))
 assert.equal(n,3)
})
test('verification refuses subpath, profile, version and effective tool count mismatches',async()=>{
 const good={...live,version:info.fixvibe,permitted_count:2}
 const read=(a,b)=>inspectAccess(async name=>name==='site_info'?{...info,...b}:{...good,...a})
 await read({},{url:'https://'+site+'/'})
 for(const b of [{url:'https://sample.example/other'},{url:'http://'+site},{profile:'other'}])await assert.rejects(read({},b))
 for(const a of [{version:'4.0.0'},{version:null},{permitted_count:0}])await assert.rejects(read(a,{}))
})
test('only explicit grant errors suggest sign-in, never network, rate, policy block or ambiguity',()=>{
 for(const code of ['tls','dns','http_403','http_429','rate_limited','busy','unavailable']){
  assert.ok(!verificationError(code).renew&&!verificationError(code).retry)
 }
 assert.equal(verificationError('timeout').retry,true)
 assert.equal(verificationError('expired_or_revoked').renew,true)
})
test('uninstall only touches an exact server and confirms removal',async()=>{
 const server=url=>({status:0,stdout:JSON.stringify({name:'fixvibe',enabled:true,transport:{type:'streamable_http',url}})})
 let config=server('https://other.example')
 let calls=[]
 const run=args=>{
  calls.push(args[0])
  if(args[0]==='get')return config
  if(args[0]==='remove')config={status:1,stderr:"Error: No MCP server named 'fixvibe' found."}
  return {status:0}
 }
 await assert.rejects(setup(['--remove-confirmed'],{run}))
 assert.deepEqual(calls,['get'])
 calls=[]
 config=server(endpoint)
 await setup(['--remove-confirmed'],{run})
 assert.deepEqual(calls,['get','logout','get','remove','get'])
})
