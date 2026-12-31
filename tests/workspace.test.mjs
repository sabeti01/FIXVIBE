import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync,unlinkSync,rmdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {workingCopy} from '../codex/workspace.mjs'
import {randomUUID,createHash} from 'node:crypto'
import {registry} from '../src/v4-catalog.js'
import {validate} from '../src/v4-public.js'
const s={site:'sample.example/shop',installation:'a',connection:'b',owner:'owner',project:'theme',policy:'1'}
const file='parts/hero.php',css='style.css',text='<?php /* نمونه */'+'\r\n'
const write=(path,text)=>({op:'write',path,text})
function fixture(t){
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 const w=workingCopy(db,()=>true,process.env.FXV_LINT_PHP)
 w.create(s,{[file]:text,[css]:'a{}'},['new.php','other.php'],[file])
 return w
}
test('working copy: atomic changes, search, diff, move, history, undo and redo',t=>{
 const w=fixture(t)
 assert.throws(()=>w.edit(s,0,[write(css,'b{}'),write('not-granted.php',text)]))
 assert.equal(w.snapshot(s).files[css],'a{}')
 assert.equal(w.edit(s,0,[{op:'copy',path:file,to:'new.php'},{op:'move',path:file,to:'other.php'},{op:'replace',path:css,before:'a',after:'b'}]),1)
 assert.equal(w.search(s,'نمونه').length,2)
 assert.equal(w.snapshot(s).files['new.php'],text)
 assert.throws(()=>w.edit(s,0,[write(css,'c')]),/stale/)
 const review=w.review(s,1)
 assert.equal(review.published,false)
 assert.equal(review.changes.length,4)
 assert.equal(w.edit(s,1,{restore:0}),2)
 assert.equal(w.snapshot(s).digest,review.base)
 w.edit(s,2,{restore:1})
 assert.equal(w.snapshot(s).digest,review.digest)
 w.edit(s,3,[{op:'delete',path:'new.php'}])
 assert.equal(w.search(s,'نمونه').length,1)
 assert.throws(()=>w.review(s,1),/stale/)
})
test('working copy: reject invalid PHP, ambiguous replacements, invalid names and leaks',t=>{
 const w=fixture(t)
 w.edit(s,0,[write(file,'<?php function broken('),write(css,'aa')])
 assert.throws(()=>w.review(s,1),/PHP validation failed/)
 assert.throws(()=>w.edit(s,1,[{op:'replace',path:css,before:'a',after:'b'}]))
 assert.throws(()=>w.edit(s,1,[write(file,"<?php $password='example';")]))
 for(const bad of ['../test.php','C:/test.php','wp-config.php','private/s.php','x.php\n','NUL.php','public/a.svg','foo\\bar.php','folder/con.php']){
  assert.throws(()=>w.create({...s,project:'other'},{[bad]:text}))
 }
})
test('working copy: 1000 revisions and durable isolation across reopen',t=>{
 const dir=mkdtempSync(join(tmpdir(),'fxv-project-')),path=join(dir,'isolated.sqlite')
 let db=new DatabaseSync(path)
 t.after(()=>{db.close();unlinkSync(path);rmdirSync(dir)})
 let w=workingCopy(db,()=>true)
 w.create(s,{[css]:'start'})
 for(let n=0;n<1000;n++)assert.equal(w.edit(s,n,[write(css,String(n))]),n+1)
 w.state(s,'paused')
 db.close()
 db=new DatabaseSync(path)
 w=workingCopy(db,()=>true)
 assert.throws(()=>w.snapshot(s))
 w.state(s,'active')
 assert.equal(w.snapshot(s).files[css],'999')
 for(const k of Object.keys(s))assert.throws(()=>w.snapshot({...s,[k]:'sibling.example'}))
 w.state(s,'revoked')
 assert.throws(()=>w.state(s,'active'))
 assert.throws(()=>w.edit(s,1000,[write(css,'x')]))
})
test('working copy: authorization revoked before commit rolls back all edits',t=>{
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 let calls=0
 const w=workingCopy(db,(_,op)=>op!=='edit'||++calls===1)
 w.create(s,{[css]:'a'})
 assert.throws(()=>w.edit(s,0,[write(css,'b')]),/denied/)
 assert.equal(w.snapshot(s).revision,0)
 assert.throws(()=>workingCopy(db,()=>Promise.resolve(true)).snapshot(s),/denied/)
})
test('draft handoff matches MCP schema and refuses stale source or a different site',t=>{
 const project={...s,project:'php-'+'a'.repeat(24)}
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 const w=workingCopy(db,()=>true,process.env.FXV_LINT_PHP)
 w.create(project,{[file]:text},['fxv-card.php'])
 w.edit(project,0,[write(file,text+'// label'),write('fxv-card.php',text)])
 const receipt={...project,slug:project.project,revision:'c'.repeat(32),files:{[file]:createHash('sha256').update(text).digest('hex'),'fxv-card.php':'new'}}
 const requestId=randomUUID()
 const plan=w.preparePhpDraft(project,1,receipt,requestId)
 const {site,request_id,mode,...input}=plan.arguments
 assert.equal(mode,'dry_run')
 assert.equal(site,s.site)
 assert.equal(request_id,requestId)
 assert.equal(input.changes.length,2)
 assert.ok(validate(input,registry.php_project_batch.schema_in))
 assert.throws(()=>w.preparePhpDraft(project,1,{...receipt,site:'other.example'},requestId),/binding/)
 assert.throws(()=>w.preparePhpDraft(project,1,{...receipt,files:{}},requestId),/changed/)
})

test('draft saving rechecks grants and readback and cannot publish',async t=>{
 const p={...s,project:'php-'+'c'.repeat(24)}
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 let allowed=true
 const w=workingCopy(db,()=>allowed,process.env.FXV_LINT_PHP)
 const hash=x=>createHash('sha256').update(x).digest('hex')
 const receipt={...p,slug:p.project,revision:'a'.repeat(32),files:{[file]:hash(text)}}
 w.create(p,{[file]:text})
 w.edit(p,0,[write(file,text+'// next')])
 for(const scenario of ['deny','conflict','ok']){
  allowed=true
  const calls=[]
  const id=randomUUID()
  const run=w.savePhpDraft(p,1,receipt,id,async(name,args)=>{
   if(name==='php_project_batch')assert.equal(args.request_id===id,args.mode!=='dry_run')
   calls.push(name)
   assert.equal(args.site,p.site)
   if(args.mode==='dry_run'){allowed=scenario!=='deny';return {status:'planned'}}
   if(name==='php_project_batch')return {status:'verified',operation_id:'receipt'}
   return {slug:p.project,sha256:hash(scenario==='ok'?text+'// next':text),revision:'b'.repeat(32)}
  })
  if(scenario==='ok')assert.equal((await run).published,false)
  else await assert.rejects(run,scenario==='deny'?/access denied/:/readback/)
  assert.deepEqual(calls,scenario==='deny'?['php_project_batch']:['php_project_batch','php_project_batch','php_draft_slice'])
 }
})
