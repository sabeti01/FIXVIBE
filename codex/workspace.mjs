// Local, text-only working copies. No filesystem path from a project is opened.
// The caller owns storage and must supply a fresh authenticated scope on each call.
import {createHash,randomUUID} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {projectReference} from './setup.mjs'

const requireState=(b,m)=>{if(!b)throw Error(m)}
const digest=x=>createHash('sha256').update(x).digest('hex')
const identity=s=>{
 projectReference(s.site)
 const keys=['site','installation','owner','connection','project','policy']
 requireState(keys.every(k=>typeof s[k]==='string'&&s[k].length&&s[k].length<=350),'invalid identity')
 return digest(JSON.stringify(keys.map(k=>s[k])))
}
const inspectPath=p=>{
 requireState(typeof p==='string'&&p.length<=400&&/^(?:[a-z0-9_-]+\/)*[a-z0-9_-]+(?:\.[a-z0-9_-]+)*\.(?:php|js|css|html|scss|json|md|po)$/i.test(p)
  &&!/(?:^|[\/._-])(?:wp-config|config|auth|login|secrets?|private|credentials?|passwords?|keys?|token|vendor|node_modules|fixvibe|con|prn|aux|nul|com\d|lpt\d)(?:[\/._-]|$)/i.test(p),'invalid project path')
}
function validateText(path,text){
 requireState(typeof text==='string'&&text.isWellFormed()&&!text.includes('\0')&&Buffer.byteLength(text)<=2097152,'invalid text')
 requireState(!/(?:DB_PASSWORD|AUTH_KEY|SECURE_AUTH_SALT|BEGIN [A-Z ]*PRIVATE KEY|(?:api[_-]?key|access[_-]?token|password)["']?\s*[:=])/i.test(text),'sensitive content')
 if(path.endsWith('.json'))JSON.parse(text)
}
function transaction(db,f){
 db.exec('BEGIN IMMEDIATE')
 try{const result=f();db.exec('COMMIT');return result}
 catch(e){db.exec('ROLLBACK');throw e}
}
function compare(a,b){
 const names=[...new Set([...a.keys(),...b.keys()])].sort()
 return names.filter(n=>a.get(n)!==b.get(n)).map(path=>({path,before:a.get(path)??null,after:b.get(path)??null}))
}
function stamp(files){
 return digest(JSON.stringify([...files].sort(([a],[b])=>a<b?-1:a>b?1:0)))
}
export function workingCopy(db,authorize,php='php'){
 // Dedicated local DB. Keep durability while avoiding one journal recreation per edit.
 db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=3000')
 db.exec('CREATE TABLE IF NOT EXISTS fx_projects (key TEXT PRIMARY KEY, state TEXT NOT NULL, revision INTEGER NOT NULL, scope TEXT NOT NULL); CREATE TABLE IF NOT EXISTS fx_edits (key TEXT, revision INTEGER, path TEXT, content TEXT, PRIMARY KEY(key,revision,path))')
 const get=k=>db.prepare('SELECT * FROM fx_projects WHERE key=?').get(k)
 // Seek the most recent entry for every approved path, including tombstones.
 // Do not rank every historical revision on every edit.
 db.exec('CREATE INDEX IF NOT EXISTS fx_point ON fx_edits(key,path,revision DESC)')
 const at=db.prepare('SELECT content FROM fx_edits WHERE key=? AND path=? AND revision<=? ORDER BY revision DESC LIMIT 1')
 function read(k,v){
  const files=new Map()
  for(const p of JSON.parse(get(k).scope).paths){
   const row=at.get(k,p,v)
   if(row?.content!=null)files.set(p,row.content)
  }
  return files
 }
 function save(k,v,changes){
  const insert=db.prepare('INSERT INTO fx_edits VALUES(?,?,?,?)')
  for(const c of changes)insert.run(k,v,c.path,c.after)
  db.prepare('UPDATE fx_projects SET revision=? WHERE key=?').run(v,k)
 }
 function permit(s,op){
  const key=identity(s)
  requireState(authorize(Object.freeze({...s}),op)===true,'access denied')
  return key
 }
 function open(s,op){
  const k=permit(s,op),r=get(k)
  requireState(r?.state==='active','inactive project')
  return r
 }
 return {
  // Owner-provided text and explicit new paths only. Never import a directory.
  create(s,existing,create=[],remove=[]){
   return transaction(db,()=>{
    const k=permit(s,'create'),files=new Map(Object.entries(existing))
    const paths=[...files.keys(),...create]
    paths.forEach(inspectPath)
    requireState(paths.length&&new Set(paths.map(x=>x.toLowerCase())).size===paths.length,'duplicate paths')
    requireState(remove.every(x=>files.has(x)&&!/(^|\/)(?:index|functions)\.php$/i.test(x)),'invalid removal grant')
    for(const [p,t] of files)validateText(p,t)
    db.prepare("INSERT INTO fx_projects VALUES(?,'active',0,?)").run(k,JSON.stringify({paths,create,remove}))
    save(k,0,compare(new Map(),files))
    return 0
   })
  },
  state(s,next){
   return transaction(db,()=>{
    const k=permit(s,'admin'),r=get(k)
    requireState(r&&r.state!=='revoked'&&['paused','active','revoked'].includes(next),'invalid transition')
    db.prepare('UPDATE fx_projects SET state=? WHERE key=?').run(next,k)
   })
  },
  snapshot(s,revision){
   const r=open(s,'read'),v=revision??r.revision
   requireState(Number.isSafeInteger(v)&&v>=0&&v<=r.revision,'invalid revision')
   const files=read(r.key,v)
   return {revision:v,digest:stamp(files),files:Object.fromEntries(files)}
  },
  search(s,needle){
   requireState(typeof needle==='string'&&needle.length>0,'empty query')
   const r=open(s,'read'),out=[]
   for(const [path,text] of read(r.key,r.revision)){
    const lines=text.split(/\r?\n/)
    for(let i=0;i<lines.length;i++)if(lines[i].includes(needle))out.push({path,line:i+1})
   }
   return out
  },
  edit(s,revision,ops){
   return transaction(db,()=>{
    const r=open(s,'edit')
    requireState(revision===r.revision,'stale revision')
    const {paths,create,remove}=JSON.parse(r.scope)
    const prior=read(r.key,revision),next=new Map(prior)
    if(!Array.isArray(ops)){
     const target=ops?.restore
     requireState(Number.isSafeInteger(target)&&target>=0&&target<revision,'invalid restore')
     next.clear()
     for(const [p,t] of read(r.key,target))next.set(p,t)
    }else for(const a of ops){
     const p=a.path
     requireState(paths.includes(p),'outside project')
     const old=next.get(p)
     if(a.op==='write'){
      requireState(old!==undefined||create.includes(p),'creation denied')
      validateText(p,a.text);next.set(p,a.text);continue
     }
     requireState(old!==undefined,'missing file')
     if(a.op==='replace'){
      requireState(typeof a.before==='string'&&a.before&&typeof a.after==='string'&&old.indexOf(a.before)>=0&&old.indexOf(a.before)===old.lastIndexOf(a.before),'ambiguous match')
      const text=old.replace(a.before,()=>a.after)
      validateText(p,text);next.set(p,text);continue
     }
     if(['copy','move'].includes(a.op)){
      requireState(create.includes(a.to)&&!next.has(a.to)&&p.split('.').pop()===a.to.split('.').pop(),'invalid destination')
      next.set(a.to,old)
      if(a.op==='copy')continue
     }
     requireState(['move','delete'].includes(a.op)&&(remove.includes(p)||create.includes(p)),'removal denied')
     next.delete(p)
    }
    const changes=compare(prior,next)
    requireState(changes.length,'no changes')
    requireState(permit(s,'edit')===r.key,'scope changed')
    save(r.key,revision+1,changes)
    return revision+1
   })
  },
  // Only produces a review document. No deployment or code execution.
  preparePhpDraft(s,revision,receipt,requestId){
   // The WordPress draft must already exist and be bound to this exact client.
   // Never send a request here. Caller passes the plan to the ordinary MCP review flow.
   const key=permit(s,'prepare')
   requireState(key===identity(receipt)&&receipt.slug===s.project&&/^php-[a-f0-9]{24}$/.test(s.project)
    &&typeof receipt.revision==='string'&&/^[a-f0-9]{32}$/.test(receipt.revision),'invalid draft binding')
   requireState(typeof requestId==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(requestId),'invalid request id')
   const review=this.review(s,revision)
   requireState(review.key===key&&review.changes.length>0&&review.changes.length<=32,'invalid batch size')
   const changes=review.changes.map(({path,before,after})=>{
    requireState(path.endsWith('.php')&&path.length<=512,'mixed or unsupported project')
    const sha256=before===null?'new':digest(before)
    requireState(Object.hasOwn(receipt.files,path)&&receipt.files[path]===sha256,'remote source changed')
    if(after===null)return {op:'delete',path,sha256}
    if(before===null)requireState(/(?:^|\/)fxv-[a-z0-9_-]+\.php$/.test(path),'invalid new file')
    requireState(Array.from(after).length<=48000,'file too large for batch')
    return {op:'write',path,sha256,content:after}
   })
   return {name:'php_project_batch',arguments:{site:s.site,slug:s.project,revision:receipt.revision,mode:'dry_run',request_id:requestId,changes}}
  },
  async savePhpDraft(s,revision,receipt,requestId,call){
   // Only the authenticated client supplies call. No live publish operation here.
   const prepare=()=>this.preparePhpDraft(s,revision,receipt,requestId).arguments
   const plan=prepare(),encoded=JSON.stringify(plan)
   requireState(plan.changes.every(c=>c.op==='write'),'deletions require separate review')
   const preview=await call('php_project_batch',{...structuredClone(plan),request_id:randomUUID()})
   requireState(preview?.status==='planned','draft planning failed')
   requireState(encoded===JSON.stringify(prepare()),'project changed')
   const {mode,...args}=plan
   const saved=await call('php_project_batch',args)
   requireState(saved?.status==='verified','draft not verified')
   let next
   for(const c of plan.changes){
    open(s,'review')
    const file=await call('php_draft_slice',{site:plan.site,path:c.path})
    requireState(file?.slug===plan.slug&&file.sha256===digest(c.content)
     &&typeof file.revision==='string'&&/^[a-f0-9]{32}$/.test(file.revision)
     &&file.revision!==plan.revision&&(!next||next===file.revision),'draft readback mismatch')
    next=file.revision
   }
   requireState(open(s,'review').revision===revision,'project changed during save')
   return {revision:next,operation_id:saved.operation_id,published:false}
  },
  review(s,revision){
   const r=open(s,'review')
   requireState(r.revision===revision,'stale revision')
   const files=read(r.key,revision),base=read(r.key,0)
   for(const [path,text] of files)if(/\.php$/i.test(path)){
    requireState(/<\?php\b/i.test(text),'missing PHP tag')
    const lint=spawnSync(php,['-n','-l'],{input:text,encoding:'utf8',windowsHide:true,timeout:5000})
    requireState(!lint.error&&lint.status===0,'PHP validation failed: '+path)
   }
   const latest=open(s,'review')
   requireState(latest.key===r.key&&latest.revision===revision,'project changed')
   return {key:r.key,revision,base:stamp(base),digest:stamp(files),changes:compare(base,files),published:false}
  }
 }
}
