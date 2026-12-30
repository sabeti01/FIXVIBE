// Isolated local Worker only. No outbound network, live credentials or real site.
import {Miniflare} from 'miniflare'
import {readFileSync,writeFileSync} from 'node:fs'
import {randomBytes,randomUUID,createHash} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {account,now,origin,seal} from '../src/central-store.js'
import {revision} from '../src/v4-catalog.js'
import {unpack} from '../src/core.js'
import pkg from '../package.json' with {type:'json'}
const script=readFileSync('dist/central/index.js','utf8')
const secret=randomBytes(32).toString('base64')
const peers=new Map(),receipts=new Map()
const start=Date.now()
const report={scope:'Single local Worker, synthetic WordPress peers, fresh local R2, 50 test subjects',sha256:createHash('sha256').update(script).digest('hex'),start:new Date(start).toISOString(),rows:[]}
const mf=new Miniflare({modules:true,script,compatibilityDate:'2026-06-01',bindings:{FXV_SECRET:secret,FXV_PUBLIC_V4_WRITES:'1',FXV_V4_PILOT:'none',FXV_REVIEW_ROLLOUT:'review'},r2Buckets:['BUCKET'],
 async outboundService(req){
   const fixture=peers.get(new URL(req.url).host)
   assert.ok(fixture,'unrecognized fixture')
   const {params:p}=await req.json()
   const {site,key,details}=fixture
   assert.equal(req.headers.get('authorization'),'Bearer '+key)
   assert.equal(p.site_id,site)
   const result=value=>Response.json({result:{content:[{type:'text',text:JSON.stringify(value)}]}})
   await delay(15)
   if(p.name==='connector_status')return result(details)
   if(p.name==='site_info')return result({site,fixvibe:pkg.version,url:'https://'+site})
   assert.equal(p.name,'draft_create')
   assert.equal(p.v4.direct,false)
   const id=site+'|'+p.request_id
   if(!receipts.has(id))receipts.set(id,{request_id:p.request_id,operation_id:randomUUID(),status:'awaiting_approval',action:'draft_create'})
   return result(receipts.get(id))
 }})
async function makePeer(i,env){
 const sub=randomBytes(32).toString('hex'),link=randomUUID(),key=randomUUID()
 const site='site-'+i+'.example.org',url='https://'+site+'/wp-json/fixvibe/v1/mcp'
 const tools={draft_create:'review',operation_status:'read',site_info:'read'}
 const v4={revision,installation_id:randomUUID(),epoch:1,rest_url:url,direct_until:0,tools}
 const details={...v4,site,read:true,central:true,profile:'public_v4',fixvibe:pkg.version,draft_direct:false,review:true,management:false,expires:new Date(Date.now()+3600000).toISOString()}
 peers.set(site,{key,site,details})
 const {state,save}=await account(env,sub)
 state.sites=[{url,key,link,expires:details.expires,profile:'public_v4',v4}]
 const grant={id:randomUUID(),cid:randomUUID(),refresh:randomUUID(),until:now()+1200,scope:'wordpress',links:[link],permissions:{[link]:tools}}
 state.grants=[grant]
 await save()
 const token=await seal(env,'access',{sub,gid:grant.id,cid:grant.cid,scope:grant.scope},now()+900)
 return async name=>{
   const args={site,...(name==='connection_status'?{verify:true}:name==='draft_create'?{type:'post',title:'Fixture',request_id:randomUUID()}:{})}
   const t=performance.now()
   const res=await mf.dispatchFetch(origin+'/api/mcp',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
     body:JSON.stringify({jsonrpc:'2.0',id:i,method:'tools/call',params:{name,arguments:args}})})
   const {result}=await res.json()
   const value=unpack(result)
   const busy=value.error==='gateway_busy'
   if(busy){
     assert.equal(value.dispatched,false)
     assert.ok(value.retry_after_ms>0)
     assert.ok(!receipts.has(site+'|'+args.request_id))
   }else if(name==='draft_create'){
     assert.equal(value.status,'awaiting_approval',value.error)
     assert.equal(receipts.get(site+'|'+args.request_id).operation_id,value.operation_id)
   }else{
     assert.equal(value.site,site,value.error)
     if(name==='connection_status')assert.equal(value.verified,true)
   }
   return {ms:Math.round((performance.now()-t)*100)/100,busy}
 }
}
try{
 const env={FXV_SECRET:secret,BUCKET:await mf.getR2Bucket('BUCKET')}
 const clients=[]
 for(let i=0;i<50;i++)clients.push(await makePeer(i,env))
 for(const n of [1,5,10,25,50]){
  for(const name of ['connection_status','site_info','draft_create']){
   const values=await Promise.all(clients.slice(0,n).map(c=>c(name)))
   const ok=values.filter(x=>!x.busy).map(x=>x.ms).sort((a,b)=>a-b)
   const pct=p=>ok[Math.ceil(ok.length*p)-1]
   assert.ok(ok.length>0)
   report.rows.push({name,n,success:ok.length,busy:n-ok.length,p50:pct(.50),p95:pct(.95),p99:pct(.99),values})
  }
  console.log('PASS isolated load step',n)
 }
 assert.equal(receipts.size,report.rows.filter(x=>x.name==='draft_create').reduce((s,x)=>s+x.success,0))
 assert.equal((await clients[0]('site_info')).busy,false)
 report.elapsedSeconds=(Date.now()-start)/1000
 writeFileSync(process.env.FXV_LOAD_FILE||'docs/rc6-load.json',JSON.stringify(report,null,2)+'\n')
 console.log('PASS after load, no cross-site reads or duplicate effects',receipts.size)
}finally{await mf.dispose()}
