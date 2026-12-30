import test from 'node:test'
import assert from 'node:assert/strict'
import {endpoint,projectReference,setup,loginMissing,assertProfile} from '../codex/setup.mjs'

test('only an explicit signed-out status for this enabled server suggests OAuth',()=>{
 const item={name:'fixvibe',enabled:true,auth_status:'not_logged_in'}
 const check=rows=>loginMissing(args=>{
  assert.deepEqual(args,['list','--json'])
  return {status:0,stdout:JSON.stringify(rows)}
 })
 assert.equal(check([item]),true)
 for(const rows of [[],[item,item],[{...item,name:'other'}],[{...item,enabled:false}],[{...item,auth_status:'o_auth'}],{}])assert.equal(check(rows),false)
 assert.equal(loginMissing(()=>({status:1,stdout:'error'})),false)
 assert.equal(loginMissing(()=>{throw Error('timed out')}),false)
})

const yes={status:0,stdout:JSON.stringify({name:'fixvibe',enabled:true,transport:{type:'streamable_http',url:endpoint}})}
const no={status:1,stderr:"Error: No MCP server named 'fixvibe' found.\n"}
test('a dedicated check requires the exact matching enabled public profile and cannot start login',()=>{
 const name='fixvibe_demo'
 const check=(profile,delta={},auth_status='oauth')=>assertProfile(profile,args=>{
  const row={...JSON.parse(yes.stdout),name,auth_status,...delta}
  if(args[0]==='get'){assert.deepEqual(args,['get',profile,'--json']);return {status:0,stdout:JSON.stringify(row)}}
  assert.deepEqual(args,['list','--json'])
  return {status:0,stdout:JSON.stringify([row])}
 })
 check(name)
 for(const p of ['other','--help','fixvibe_','fixvibe_../','fixvibe_abc/def','fixvibe_foo bar','fixvibe_test\n'])assert.throws(()=>check(p))
 for(const d of [{name:'fixvibe'},{enabled:false},{transport:{type:'streamable_http',url:endpoint+'/other'}},{transport:{type:'streamable_http',url:endpoint,http_headers:{custom:'x'}}}])assert.throws(()=>check(name,d))
 assert.throws(()=>check(name,{},'not_logged_in'),/signed out/)
})
test('fresh Connect finishes registration-only CLI once and never retries cancellation or touches an existing grant',async()=>{
 for(const state of ['not_logged_in','oauth','unknown','existing','cancel','login_cancel','moved','changed']){
  let config=state==='existing'?yes:no,checks=0
  const actions=[]
  const f=fixture(no)
  f.finishLogin=true
  f.run=(args,interactive)=>{
   if(args[0]==='get')return config
   if(args[1]==='--help')return {status:0,stdout:'--oauth-client-registration'}
   if(args[0]==='list'){
    checks++
    const auth_status=state==='oauth'||state==='changed'&&checks===2?'oauth':state==='unknown'?'unknown':'not_logged_in'
    return {status:0,stdout:JSON.stringify([{name:'fixvibe',enabled:true,auth_status}])}
   }
   assert.equal(interactive,true)
   actions.push(args[0])
   if(args[0]==='add'){
    config=state==='moved'?{status:0,stdout:yes.stdout.replace('/api/mcp','/other')}:yes
    return {status:state==='cancel'?1:0}
   }
   assert.deepEqual(args,['login','fixvibe','--oauth-client-registration','dcr'])
   return {status:state==='login_cancel'?1:0}
  }
  if(['cancel','login_cancel','moved','changed'].includes(state))await assert.rejects(setup([],f))
  else await setup([],f)
  assert.deepEqual(actions,state==='existing'?[]:['not_logged_in','login_cancel'].includes(state)?['add','login']:['add'],state)
 }
})
function fixture(config,enabled=true){
 const actions=[]
 return {actions,
  run(args,interactive){
   if(args[0]==='get')return config
   if(args[1]==='--help')return {status:0,stdout:'--oauth-client-registration'}
   assert.equal(interactive,true)
   actions.push(args)
   return {status:0}
  },
  request:async (url,options)=>{
   assert.equal(url.href,new URL('/health',endpoint).href)
   assert.equal(options.redirect,'error')
   return Response.json({ready:true,mcp:endpoint,codex_loopback:enabled})
  }}
}
test('retry only readiness after timeout and register once',async()=>{
 const f=fixture(no),ok=f.request
 let calls=0
 f.request=async(...args)=>{if(++calls===1)throw new DOMException('slow','TimeoutError');return ok(...args)}
 await setup([],f)
 assert.equal(calls,2)
 assert.equal(f.actions.length,1)
 const fail=fixture(no)
 fail.request=async()=>{throw new DOMException('slow','TimeoutError')}
 await assert.rejects(setup([],fail),/timed out twice/)
 assert.equal(fail.actions.length,0)
})
test('preflight distinguishes blocked, busy and cancelled login and never repeats registration',async()=>{
 for(const status of [403,429]){
  const f=fixture(no)
  f.request=async()=>new Response('',{status})
  await assert.rejects(setup([],f),new RegExp(String(status)))
  assert.equal(f.actions.length,0)
 }
 const cancelled=fixture(no),original=cancelled.run
 cancelled.run=(args,interactive)=>{const r=original(args,interactive);return interactive?{status:1}:r}
 await assert.rejects(setup([],cancelled),/cancelled/)
 assert.equal(cancelled.actions.length,1)
})
test('setup adds the verified server once and never renews automatically',async()=>{
 const fresh=fixture(no),existing=fixture(yes)
 await setup([],fresh)
 assert.deepEqual(fresh.actions,[['add','fixvibe','--url',endpoint,'--oauth-client-registration','dcr']])
 await setup([],existing)
 assert.deepEqual(existing.actions,[])
 await setup(['--reauthorize'],existing)
 assert.deepEqual(existing.actions,[['login','fixvibe','--oauth-client-registration','dcr']])
})
test('unavailable pilot, unknown configuration, disabled client or name collision cannot overwrite settings',async()=>{
 for(const profile of [fixture(no,false),fixture({status:1,stderr:'Permission denied'}),fixture({status:0,stdout:'{}'}),
   fixture({status:0,stdout:yes.stdout.replace('true','false')}),fixture({status:0,stdout:yes.stdout.replace('/api/mcp','/other')})]){
  await assert.rejects(setup([],profile))
  assert.deepEqual(profile.actions,[])
 }
})
test('project references allow only a canonical site hint and never overwrite an existing mapping',async()=>{
 for(const value of [['example.org'],'https://example.org','a@example.org','example.org/path?key=a','example.org/a/../b','example.org/','example.org#x','example.org/a\nb'])
  assert.throws(()=>projectReference(value))
 let file
 await setup(['--project-site','example.org/shop'],{write:(name,data,opts)=>{file={name,data,opts}}})
 assert.equal(file.name,'.fixvibe.project.json')
 assert.deepEqual(JSON.parse(file.data),{site:'example.org/shop'})
 assert.equal(file.opts.flag,'wx')
})
