import http from 'node:http'
import fs from 'node:fs/promises'
import path from 'node:path'
import { timingSafeEqual } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { WIDTHS, comparePng, inspect, sha, validPage, verdict } from './audit.mjs'

const runPattern=/^[a-f0-9]{64}$/
const namePattern=/^[a-zA-Z0-9._-]{1,120}$/
function validSiteId(id){
  if(typeof id!=='string'||id.length>512)return false
  const [host,...segments]=id.split('/')
  return /^[a-zA-Z0-9_-]+(?:[.][a-zA-Z0-9_-]+)*$/.test(host)&&
    segments.every(s=>s!=='.'&&s!=='..'&&/^[a-zA-Z0-9._~-]+$/.test(s))
}
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'",'Referrer-Policy':'no-referrer'}
const HOUR=3600000
function reply(res,code,body) {
  res.writeHead(code,{...headers,'Content-Type':'application/json'})
  res.end(JSON.stringify(body))
}
async function cloudCheck(url) {
  if(process.env.FXV_QA_ISOLATED!=='1'||process.env.FXV_QA_EGRESS_FILTERED!=='1')throw Error('Missing isolated deployment')
  const {chromium}=await import('playwright')
  const b=await chromium.launch({headless:true,chromiumSandbox:true,timeout:15000,env:{PATH:process.env.PATH,HOME:'/tmp',LANG:'C.UTF-8'}})
  const timeout=setTimeout(()=>b.close().catch(()=>{}),55000)
  try{return await Promise.all(WIDTHS.map(w=>inspect(b,url,w)))}
  finally{clearTimeout(timeout);await b.close()}
}

export async function server({root,registry,check=cloudCheck,now=Date.now}){
  if(!root || !Array.isArray(registry)||!registry.length)throw Error('Invalid settings')
  const ids=new Set(), secrets=new Set()
  for(const entry of registry) {
    if(!validSiteId(entry.site_id)||!runPattern.test(entry.token_digest)||secrets.has(entry.token_digest)||ids.has(entry.site_id))throw Error('Site registration invalid')
    ids.add(entry.site_id);secrets.add(entry.token_digest)
    for(const [id,url] of Object.entries(entry.pages)){
      if(!namePattern.test(id))throw Error('Invalid page id')
      validPage(url)
    }
  }
  await fs.mkdir(root,{recursive:true,mode:0o700})
  const get=async(dir)=>{
    const report=JSON.parse(await fs.readFile(path.join(dir,'report.json'),'utf8'))
    return report.until>now()?report:null
  }
  async function prune(){
    for(const owner of await fs.readdir(root)){
      if(!runPattern.test(owner))continue
      const parent=path.join(root,owner)
      for(const name of await fs.readdir(parent)){
        if(!runPattern.test(name))continue
        const d=path.join(parent,name)
        if((await fs.stat(d)).mtimeMs<now()-25*HOUR)await fs.rm(d,{recursive:true,force:true})
      }
    }
  }
  await prune()
  const timer=setInterval(()=>prune().catch(()=>{}),HOUR).unref()
  let busy=false
  const svc=http.createServer(async(req,res)=>{
    try{
      const token=/^Bearer ([\x21-\x7e]{32,256})$/.exec(req.headers.authorization||'')?.[1]
      const entry=token&&registry.find(e=>timingSafeEqual(Buffer.from(e.token_digest),Buffer.from(sha(token))))
      if(!entry)return reply(res,401,{error:'Unauthorized'})
      const parent=path.join(root,sha(entry.site_id+':'+entry.token_digest))
      if(req.method==='GET'){
        const m=/^\/v1\/evidence\/([0-9a-f]{64})\/(report\.json|(?:390|1440)-(?:box|frame)\.png)$/.exec(req.url)
        if(m){
          const d=path.join(parent,m[1])
          const report=await get(d).catch(()=>null)
          if(report){
            if(m[2]==='report.json')return reply(res,200,report)
            const file=await fs.readFile(path.join(d,m[2]))
            res.writeHead(200,{...headers,'Content-Type':'image/png'})
            return res.end(file)
          }
        }
        return reply(res,404,{error:'Unknown or expired'})
      }
      if(req.method!=='POST'||req.url!=='/v1/check')return reply(res,404,{error:'Unknown endpoint'})
      if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))return reply(res,415,{error:'Expected JSON'})
      let raw=''
      for await(const part of req){raw+=part.toString();if(raw.length>2048)return reply(res,413,{error:'Too large'})}
      let data
      try{data=JSON.parse(raw)}catch{return reply(res,400,{error:'Invalid JSON'})}
      if(!data||typeof data!=='object'||Array.isArray(data))return reply(res,422,{error:'Invalid request'})
      const {site_id,page_id,request_id,phase,baseline_id}=data
      if(site_id!==entry.site_id||typeof page_id!=='string'||!Object.hasOwn(entry.pages,page_id)||
        typeof request_id!=='string'||!/^[\w.-]{12,120}$/.test(request_id)||
        !['before','after','rollback'].includes(phase)||
        (phase==='before'?baseline_id!==undefined:typeof baseline_id!=='string'||!runPattern.test(baseline_id))||
        Object.keys(data).some(k=>!['site_id','page_id','request_id','phase','baseline_id'].includes(k)))return reply(res,422,{error:'Invalid registered request'})
      const url=entry.pages[page_id]
      const run_id=sha(request_id),dir=path.join(parent,run_id)
      const targetDigest=sha(url)
      const prior=await get(dir).catch(()=>null)
      if(prior){
        if(prior.page_id!==page_id||prior.phase!==phase||prior.baseline_id!==baseline_id||prior.targetDigest!==targetDigest)return reply(res,409,{error:'Request ID conflict'})
        return reply(res,200,prior.summary)
      }
      let baseline
      if(phase!=='before'){
        baseline=await get(path.join(parent,baseline_id)).catch(()=>null)
        if(!baseline||baseline.phase!=='before'||baseline.page_id!==page_id||baseline.targetDigest!==targetDigest)return reply(res,409,{error:'Missing matching baseline'})
      }
      if(busy)return reply(res,429,{error:'Busy'})
      busy=true
      try{
        await fs.mkdir(parent,{recursive:true,mode:0o700})
        try{await fs.mkdir(dir,{mode:0o700})}catch(e){if(e.code==='EEXIST')return reply(res,409,{error:'Prior run incomplete or expired. Use a fresh request ID.'});throw e}
        const frames=await check(url)
        const results=[],details=[]
        for(const [i,width] of WIDTHS.entries()){
          const {metrics,png,frame}=frames[i]
          const old=baseline?.details[i]
          const diff=baseline?comparePng(await fs.readFile(path.join(parent,baseline_id,width+'-box.png')),png,...old.mask):undefined
          const flags=verdict(metrics,phase,old,diff)
          results.push({width,flags,center_px:Math.round(metrics.centerError*10)/10,stars:metrics.starCount,vote_mock:metrics.voteOk,changed_px:diff?.changed})
          details.push({...metrics,diff})
          for(const [suffix,buf] of [['box',png],['frame',frame]])await fs.writeFile(path.join(dir,width+'-'+suffix+'.png'),buf,{mode:0o600})
        }
        const summary={state:results.some(r=>r.flags.length)?'failed':'passed',run_id,site_id,page_id,phase,results,evidence:'/v1/evidence/'+run_id+'/report.json'}
        const report={site_id,page_id,phase,baseline_id,targetDigest,summary,details,until:now()+24*HOUR}
        await fs.writeFile(path.join(dir,'report.json'),JSON.stringify(report),{mode:0o600})
        return reply(res,200,summary)
      }finally{busy=false}
    }catch{return reply(res,502,{error:'Check did not complete',state:'unverified'})}
  })
  svc.requestTimeout=10000
  svc.on('close',()=>clearInterval(timer))
  return svc
}
if(process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
  if(process.env.FXV_QA_ISOLATED!=='1'||process.env.FXV_QA_EGRESS_FILTERED!=='1')throw Error('Deployment policy missing')
  const registry=JSON.parse(await fs.readFile('/run/secrets/qa-sites.json','utf8'))
  const svc=await server({root:'/evidence',registry})
  svc.listen(8080,'0.0.0.0')
}
