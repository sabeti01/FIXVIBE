// Real compiled gateway and local R2. The WordPress peer is synthetic.
import test,{before,after} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {randomUUID,randomBytes} from 'node:crypto'
import {Miniflare} from 'miniflare'
import {account,admit,now,origin,seal} from '../src/central-store.js'
import {revision} from '../src/v4-catalog.js'
import {unpack} from '../src/core.js'

const secret=randomBytes(32).toString('base64')
const env={FXV_SECRET:secret}
const site='sample.example.org/shop',url='https://'+site+'/wp-json/fixvibe/v1/mcp'
const key=randomUUID()
const tools={draft_create:'review',operation_status:'read',site_info:'read'}
const installation_id=randomUUID(),epoch=1
const receipts=new Map()
const holds=new Set()
let arrivals,drain,token,failOnce=false
const mf=new Miniflare({modules:true,compatibilityDate:'2026-06-01',script:readFileSync('dist/central/index.js','utf8'),
 bindings:{FXV_SECRET:secret,FXV_PUBLIC_V4_WRITES:'1',FXV_V4_PILOT:'none',FXV_REVIEW_ROLLOUT:'review'},
 r2Buckets:['BUCKET'],async outboundService(req){
   assert.equal(req.headers.get('authorization'),'Bearer '+key)
   const {params:p}=await req.json()
   assert.equal(p.site_id,site)
   const result=value=>Response.json({result:{content:[{type:'text',text:JSON.stringify(value)}]}})
   if(p.name==='site_info')return result({site,url:'https://'+site})
   assert.equal(req.url,url.replace(/mcp$/,'intent'))
   assert.equal(p.name,'draft_create')
   const {request_id,v4}=p
   assert.equal(v4.direct,false)
   if(holds.has(request_id)){
     holds.delete(request_id)
     if(!holds.size)arrivals.resolve()
     await drain.promise
   }
   if(failOnce){failOnce=false;return new Response(null,{status:503})}
   if(!receipts.has(request_id))receipts.set(request_id,{
     operation_id:randomUUID(),request_id,action:p.name,status:'awaiting_approval',
     check:{actor:v4.actor,grant:v4.grant,proof:v4.proof,direct:false,installation_id,epoch,tool:p.name,request_id}
   })
   const {check,...receipt}=receipts.get(request_id)
   return result(receipt)
 }})
before(async()=>{
 env.BUCKET=await mf.getR2Bucket('BUCKET')
 const sub=randomBytes(32).toString('hex'),link=randomUUID()
 const {state,save}=await account(env,sub)
 state.sites=[{url,key,link,expires:new Date(Date.now()+3600000).toISOString(),profile:'public_v4',
   v4:{revision,installation_id,epoch,rest_url:url,direct_until:0,tools}}]
 const grant={id:randomUUID(),cid:randomUUID(),refresh:randomUUID(),until:now()+1200,scope:'wordpress',links:[link],permissions:{[link]:tools}}
 state.grants=[grant]
 await save()
 token=await seal(env,'access',{sub,gid:grant.id,cid:grant.cid,scope:grant.scope},now()+900)
})
after(()=>mf.dispose())
const post=(path,payload,headers={})=>mf.dispatchFetch(origin+path,{
 method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(payload)})
async function rpc(name,args){
 const response=await post('/api/mcp',{jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:{site,...args}}},{Authorization:'Bearer '+token})
 const {result}=await response.json()
 assert.ok(result)
 return unpack(result)
}
const proposal=(request_id,title='Review me')=>rpc('draft_create',{request_id,type:'post',title})
test('Unpaced public worker dispatches 125 sequential proposals, validates live grants and performs reads',async()=>{
 for(let i=1;i<=125;i++){
   const request_id=randomUUID()
   const result=await proposal(request_id)
   assert.equal(result.status,'awaiting_approval',i+' '+JSON.stringify(result))
   const check=await post('/api/grant/check',receipts.get(request_id).check)
   assert.equal((await check.json()).valid,true)
   assert.equal((await rpc('site_info',{})).site,site)
   if(i===13||i===100)assert.equal((await proposal(request_id)).operation_id,result.operation_id)
   if(i===125)assert.equal((await proposal(request_id,'Changed')).error,'request_id_reused')
 }
 assert.equal(receipts.size,125)
 assert.equal((await env.BUCKET.list({prefix:'central-v4/quota/'})).objects.length,0)
 assert.equal((await env.BUCKET.list({prefix:'central-v4/intents/'})).objects.length,125)
})
test('Worker refuses a saturated site before dispatch, frees capacity after success and failure',async()=>{
 arrivals=Promise.withResolvers()
 drain=Promise.withResolvers()
 const ids=Array.from({length:4},()=>randomUUID())
 ids.forEach(id=>holds.add(id))
 const jobs=ids.map(id=>proposal(id))
 const extra=randomUUID()
 const timer=setTimeout(()=>arrivals.reject(Error('admission timeout')),15000)
 try{
   await arrivals.promise
   const busy=await proposal(extra)
   assert.equal(busy.error,'gateway_busy')
   assert.equal(busy.dispatched,false)
   assert.ok(busy.retry_after_ms>0)
   assert.equal(receipts.has(extra),false)
 }finally{
   clearTimeout(timer)
   drain.resolve()
   assert.ok((await Promise.all(jobs)).every(r=>r.status==='awaiting_approval'))
 }
 assert.equal((await proposal(extra)).status,'awaiting_approval')
 for(let i=0;i<5;i++){
   failOnce=true
   assert.equal((await proposal(randomUUID())).error,'unknown')
 }
 assert.equal((await proposal(randomUUID())).status,'awaiting_approval')
})
test('Admission isolates accounts, installations, callbacks and bounded fanout',()=>{
 const pending=[]
 try{
   for(let i=0;i<8;i++)pending.push(admit('a',['site'+Math.floor(i/4)]))
   assert.ok(pending.every(Boolean))
   assert.equal(admit('a',['another']),null)
   assert.equal(admit('b',['site0']),null)
   pending.push(admit('b',['another']),admit('a',['site0'],'callback'))
   for(let i=0;i<2;i++)pending.push(admit('z',['site3'],'fleet'))
   assert.ok(pending.every(Boolean))
   assert.equal(admit('z',['site4'],'fleet'),null)
 }finally{for(const release of pending)release?.()}
})
