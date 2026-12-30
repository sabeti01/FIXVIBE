// Public smoke tests using only the local Worker bundle and synthetic responses.
import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import worker from '../dist/central/index.js'
import {checkReadiness} from './v4-readiness.mjs'
import pkg from '../package.json' with {type:'json'}
import {revision,rc5,rc6,rc7} from '../src/v4-catalog.js'

const origin='https://fixvibe-connect.fixam01.chatgpt.site'
const local=(url,options)=>worker.fetch(new Request(url,options),{BUCKET:{},FXV_SECRET:'synthetic'})
const script=fileURLToPath(new URL('./v4-readiness.mjs',import.meta.url))
const row=(report,id)=>report.checks.find(c=>c.id===id)
const marker='PRIVATE_REPLY_SHOULD_STAY_PRIVATE'
test('old WordPress RC5 negotiates its frozen catalog and an updated client sees the current contract',async()=>{
 for(const [headers,expected] of [[{},revision],[{'User-Agent':'FIXVIBE/4'},rc5],[{'User-Agent':'FIXVIBE/4','X-Fixvibe-Contract':revision},revision],[{'User-Agent':'FIXVIBE/4','X-Fixvibe-Contract':rc6},rc6],[{'User-Agent':'FIXVIBE/4','X-Fixvibe-Contract':rc7},rc7]]){
   const r=await local(origin+'/health',{headers})
   const d=await r.json()
   assert.equal(d.revision,expected)
   assert.equal(d.current_revision,revision)
   assert.match(r.headers.get('cache-control'),/no-store/)
   assert.match(r.headers.get('vary'),/X-Fixvibe-Contract/i)
 }
})
const redacted=report=>assert.ok(!JSON.stringify(report).includes(marker))
function modified(update){
 return checkReadiness(async(url,options)=>{
  const response=await local(url,options)
  const path=new URL(url).pathname
  const method=options.body&&JSON.parse(options.body).method
  return (await update(path,method,response))??response
 })
}
test('T33 smoke requires explicit opt-in and disallows command-line destination changes',()=>{
 for(const args of [[],['--live','https://fixture.invalid'],['--staging']]){
  const p=spawnSync(process.execPath,[script,...args],{encoding:'utf8',timeout:5000})
  assert.equal(p.status,2)
  assert.equal(p.stdout,'')
  assert.match(p.stderr,/--live/)
 }
})
test('T33 complete anonymous surface passes in the bundled Worker with no network or credentials',async()=>{
 const requests=[]
 const report=await checkReadiness((url,options)=>{
  requests.push([url,options])
  return local(url,options)
 })
 assert.deepEqual(report.problems,[])
 assert.equal(report.passed,true)
 assert.equal(report.expectedVersion,pkg.version)
 assert.equal(report.expectedRevision,revision)
 assert.equal(row(report,'challenge').status,401)
 assert.equal(requests.length,8)
 const messages=[]
 for(const [url,options] of requests){
  assert.equal(new URL(url).origin,origin)
  assert.equal(options.redirect,'manual')
  assert.equal(options.credentials,'omit')
  assert.equal(options.referrerPolicy,'no-referrer')
  assert.ok(options.signal instanceof AbortSignal)
  assert.equal(new URL(url).search,'')
  assert.ok(Object.keys(options.headers).every(k=>['Content-Type','Accept','Cache-Control'].includes(k)))
  if(options.method==='POST'){
   assert.equal(url,origin+'/api/mcp')
   const m=JSON.parse(options.body)
   messages.push(m.method)
   if(m.method==='tools/call')assert.deepEqual(m.params,{name:'connection_status',arguments:{}})
  }else assert.equal(options.method,'GET')
 }
 assert.deepEqual(messages,['initialize','tools/list','tools/call'])
})
test('T33 rate limits and generic HTTP denials stay distinct from positive edge signals',async()=>{
 const ray='0123456789abcdef-FRA'
 const report=await modified(path=>{
  if(path==='/')return new Response('Attention Required! | Cloudflare '+marker,{status:403,headers:{'content-type':'text/html','cf-ray':ray}})
  if(path==='/health')return new Response(marker,{status:403,headers:{'cf-ray':ray}})
  if(path.endsWith('authorization-server'))return new Response(marker,{status:429,headers:{'cf-ray':marker}})
  if(path.endsWith('protected-resource'))return new Response(marker,{status:503,headers:{'cf-mitigated':'challenge'}})
 })
 assert.equal(report.passed,false)
 assert.equal(row(report,'home').problem,'edge_block')
 assert.equal(row(report,'home').ray,ray)
 assert.equal(row(report,'health').problem,'forbidden')
 assert.equal(row(report,'issuer').problem,'rate_limited')
 assert.equal(row(report,'resource_root').problem,'edge_block')
 assert.equal(row(report,'challenge').problem,null)
 redacted(report)
})
test('T33 version, registry, service readiness and invalid public bootstrap are distinguished',async()=>{
 for(const [override,problem] of [
  [{version:'3.3.0'},'version_mismatch'],[{revision:'stale'},'registry_mismatch'],
  [{profiles:['legacy']},'profile_mismatch'],[{ready:false},'gateway_not_ready'],
  [{mcp:'https://fixture.invalid'},'wrong_gateway'],[{version:marker},'version_mismatch']
 ]){
  const report=await modified(async(path,method,response)=>{
   if(path==='/health')return Response.json({...await response.json(),...override})
   if(method==='tools/list'){
    const doc=await response.json()
    doc.result.tools.push({name:marker})
    return Response.json(doc)
   }
  })
  assert.equal(report.passed,false)
  assert.equal(row(report,'health').problem,problem)
  assert.equal(row(report,'catalog').problem,'mcp_catalog')
  redacted(report)
 }
})
test('T33 mismatched discovery and a missing OAuth challenge fail without logging remote data',async()=>{
 const report=await modified(async(path,method,response)=>{
  if(path.endsWith('authorization-server'))return Response.json({...await response.json(),code_challenge_methods_supported:['plain']})
  if(path.endsWith('protected-resource/api/mcp'))return Response.json({...await response.json(),resource:marker})
  if(method==='tools/call')return Response.json(await response.json(),{status:401,headers:{'www-authenticate':marker}})
 })
 assert.equal(report.passed,false)
 assert.equal(row(report,'issuer').problem,'oauth_pkce')
 assert.equal(row(report,'resource').problem,'oauth_resource')
 assert.equal(row(report,'challenge').problem,'oauth_challenge')
 assert.equal(row(report,'health').problem,null)
 redacted(report)
})
test('T33 a branded 403 can have a Ray ID without a datacenter suffix',async()=>{
 const report=await modified(path=>{
  if(path==='/')return new Response('Sorry, you have been blocked '+marker,{status:403,headers:{'content-type':'text/html','cf-ray':'abcdef1234567890'}})
 })
 assert.equal(row(report,'home').problem,'edge_block')
 assert.equal(row(report,'home').ray,'abcdef1234567890')
 redacted(report)
})
test('T33 no response bodies, redirect URLs, account data or transport errors in evidence',async()=>{
 const report=await modified((path,method)=>{
  if(path==='/')return Response.redirect('https://fixture.invalid/'+marker,302)
  if(path==='/health')return new Response(marker,{headers:{'content-type':'application/json'}})
  if(path.endsWith('authorization-server'))throw new DOMException(marker,'TimeoutError')
  if(path.endsWith('protected-resource'))throw Error(marker)
  if(method==='tools/list')return new Response(marker.repeat(4096))
  if(method==='tools/call')return Response.json({account:marker})
 })
 assert.equal(report.passed,false)
 assert.equal(row(report,'home').problem,'redirect')
 assert.equal(row(report,'health').problem,'invalid_json')
 assert.equal(row(report,'issuer').problem,'timeout')
 assert.equal(row(report,'resource_root').problem,'transport_error')
 assert.equal(row(report,'catalog').problem,'oversize_response')
 assert.equal(row(report,'challenge').problem,'oauth_challenge_status')
 redacted(report)
})
