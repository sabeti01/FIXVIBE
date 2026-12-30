// An evidence checker, never a deployment command or a source of approval.
import fs from 'node:fs'
import {resolve,dirname,relative,isAbsolute} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import {checkVersion} from '../version.mjs'
const series=(p,n)=>Array.from({length:n},(_,i)=>p+'-'+String(i+1).padStart(2,'0'))
export const checklist=[...series('R5',8),...series('R6',10),...series('R7',10),...series('R8',6),...series('R9',11),...series('ST',13)]
const hex=/^[a-f0-9]{64}$/
const hash=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const present=x=>typeof x==='string'&&x.trim().length>0
const validDate=x=>present(x)&&Number.isFinite(Date.parse(x))&&Date.parse(x)<=Date.now()+1000
export function evaluate({rows,manifest,root,stage='limited',version,expectedCommit}){
 const errors=[]
 const phases={limited:52,public:55,complete:58}
 if(!Object.hasOwn(phases,stage))return ['unknown stage']
 const required=checklist.slice(0,phases[stage])
 const need=(v,why)=>{if(!v)errors.push(why)}
 const checked=new Map()
 const verify=(item,id)=>{
   const path=item?.path
   if(!present(path)||isAbsolute(path)||path.includes('\\')||path.split('/').some(s=>['','.','..'].includes(s))||!hex.test(item?.sha256))return need(false,id+' evidence format')
   if(checked.get(path)===item.sha256)return
   try{
     const abs=fs.realpathSync(resolve(root,path)),rel=relative(fs.realpathSync(root),abs)
     if(!!rel&&!rel.startsWith('..')&&!isAbsolute(rel)&&fs.statSync(abs).isFile()&&fs.statSync(abs).size>0&&hash(abs)===item.sha256)checked.set(path,item.sha256)
     else need(false,id+' digest '+path)
   }catch{need(false,id+' missing '+path)}
 }
 need(/^[678]\.\d+\.\d+$/.test(version)&&manifest.version===version,'stable version')
 need(/^[a-f0-9]{40}$/.test(expectedCommit)&&manifest.commit===expectedCommit,'source commit')
 need(hex.test(manifest.contract),'contract')
 need(manifest.securityReviewed===true&&manifest.rollbackRehearsed===true&&manifest.authorized?.[stage]===true,'security, recovery or authorization')
 need(Array.isArray(manifest.openMajor)&&manifest.openMajor.length===0,'open defects')
 need(manifest.signatures?.windows==='Valid'&&manifest.signatures?.updates==='Valid','trusted signatures')
 need(validDate(manifest.builtAtUtc),'build date')
 const items=manifest.artifacts
 need(Array.isArray(items)&&items.length>=11&&new Set(items.map(x=>x.path)).size===items.length,'artifacts')
 for(const x of items||[])verify(x,'build')
 need(rows.length===58&&new Set(rows.map(r=>r.id)).size===58&&checklist.every(id=>rows.some(r=>r.id===id)),'checklist identity')
 function check(r,id){
   need(r?.state==='PASS'&&r.required===true&&!r.blocker,id+' incomplete')
   if(r?.state!=='PASS')return
   need(r.build===manifest.commit&&r.artifactSet===manifest.artifactSet&&hex.test(r.artifactSet)&&validDate(r.testedAtUtc)&&Date.parse(r.testedAtUtc)>=Date.parse(manifest.builtAtUtc),id+' stale')
   need(['scope','command','expected','actual'].every(k=>present(r[k]))&&r.exit===0&&r.skipped===0,id+' missing execution')
   need(Array.isArray(r.evidence)&&r.evidence.length>0,id+' unproved')
   for(const e of r.evidence||[])verify(e,id)
   if(r.subtests)for(const t of r.subtests)if(t.required!==false||t.state!=='N/A'||!present(t.reason))check(t,id+'/'+t.id)
 }
 const set=createHash('sha256').update(JSON.stringify((items||[]).map(x=>[x.path,x.sha256]).sort())).digest('hex')
 need(manifest.artifactSet===set,'artifact set')
 for(const id of required)check(rows.find(r=>r.id===id),id)
 if(stage!=='limited'){
   check(manifest.prepublish,'ST-11 prepublish')
   check(manifest.recoveryDrill,'ST-12 drill')
 }
 return errors
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const [file,stage='limited']=process.argv.slice(2)
 if(!file)throw Error('Usage: node tests/verify-stable.mjs /path/to/matrix.json limited|public|complete')
 const root=dirname(resolve(file))
 const read=p=>JSON.parse(fs.readFileSync(p,'utf8'))
 const {execFileSync}=await import('node:child_process')
 const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim()
 const errors=evaluate({rows:read(file),manifest:read(resolve(root,'release-manifest.json')),root,stage,version:checkVersion(),expectedCommit:git('rev-parse','HEAD')})
 if(git('status','--porcelain'))errors.push('dirty checkout')
 console.log(JSON.stringify({stage,decision:errors.length?'NO-GO':'PASS',errors},null,2))
 if(errors.length)process.exitCode=1
}
