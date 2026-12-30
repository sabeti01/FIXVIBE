import assert from 'node:assert/strict'
import {randomUUID,createHash} from 'node:crypto'
import {registry} from '../src/v4-catalog.js'
const hash=s=>createHash('sha256').update(s).digest('hex')

// Run only on the local, disposable WordPress fixture behind the Worker.
export async function exerciseExpandedTools({call,approve,admin,names,renewGrant,adapters=false}){
 const done=new Set()
 const read=async(n,a={})=>{
  assert.ok(names.includes(n),n)
  await renewGrant()
  const result=await call(n,a)
  done.add(n)
  return result
 }
 const write=async(n,a={})=>{
  assert.ok(names.includes(n),n)
  await renewGrant()
  const request_id=randomUUID(),args={...a,request_id}
  const pending=await call(n,args)
  assert.equal(pending.status,'awaiting_approval',n)
  const ack=await approve(pending.operation_id,registry[n].min_risk==='R3')
  assert.equal(ack.status,'verified',n+' '+JSON.stringify(ack).slice(0,320))
  const status=await call('operation_status',{original_id:request_id})
  assert.equal(status.status,'verified',n)
  assert.equal(status.operation_id,pending.operation_id)
  done.add(n)
  return {...status.verification,request_id}
 }
 if(adapters){
   const {exerciseProviders}=await import('./v6-providers.mjs')
   await exerciseProviders({read,write,call,admin,names,done})
   return
 }
 const memory=await read('memory_read')
 await write('memory_write',{input:{brand:'تست محلی'},sha256:memory.sha256})
 assert.equal((await read('memory_read',{query:'brand'})).data.brand,'تست محلی')
 await call('memory_write',{input:{brand:'stale'},sha256:memory.sha256,request_id:randomUUID()},true)
 const guide=await write('save_skill',{name:'qa-test',content:'Plain text only',sha256:'new'})
 assert.equal((await read('load_skill',{name:'qa-test'})).sha256,guide.sha256)
 assert.equal((await read('load_skill',{name:'qa-test'})).untrusted_text,true)
 await read('search_images',{query:'fixvibe'})
 console.log('PASS T62 persistent memory, conflicts, guides and media projections')
 const path='fxv-test.txt',content='needle '+('آ'.repeat(8500)),sha256=hash(content)
 await call('write_file',{path:'functions.php',content,sha256:'new',request_id:randomUUID()},true)
 await call('read_file',{path:'../private.txt'},true)
 const saved=await write('write_file',{path,content,sha256:'new'})
 assert.equal(saved.sha256,sha256)
 assert.ok((await read('list_files',{query:'fxv-test'})).files.includes(path))
 const first=await read('read_file',{path})
 assert.ok(first.handle&&first.next_offset)
 const cursor={path,handle:first.handle,offset:first.next_offset}
 const last=await read('result_page',cursor)
 assert.equal(first.content+last.content,content)
 assert.equal((await read('read_slice',{path})).sha256,sha256)
 assert.equal((await read('get_file_outline',{path})).sha256,sha256)
 for(const action of ['search_files','locate_source']){
  assert.ok((await read(action,{query:'needle آآآ'})).matches.some(x=>x.path===path))
 }
 const change=await write('edit_file',{path,sha256,before:'needle',after:'other'})
 await call('result_page',cursor,true)
 const restored=await write('restore_file',{original_id:change.request_id,sha256:change.sha256})
 assert.equal(restored.sha256,sha256)
 const patched=await write('selective_patch',{path,sha256,before:'needle',after:'select'})
 await write('delete_file',{path,sha256:patched.sha256})
 await call('read_file',{path},true)
 console.log('PASS T62 scoped UTF-8 file paging, stale handle, edit, restore, selective patch and delete')
 const css='.fxv-test { color: red; }'
 await write('create_draft_theme',{css})
 const preview=await read('get_preview_url')
 assert.equal(preview.sha256,hash(css))
 assert.equal(preview.admin_only,true)
 await write('delete_draft_theme',{sha256:preview.sha256})
 await write('create_draft_theme',{css})
 await write('publish_draft_theme',{sha256:preview.sha256})
 const snippet=await admin("Fixvibe\\snippets('snippet_save',['slug'=>'qa','css'=>'.qa{}','sha256'=>'new']);echo Fixvibe\\snippets('snippet_list',[])['qa']['sha256'];")
 assert.equal((await call('theme_status')).snippets.find(x=>x.slug==='qa').sha256,snippet)
 await write('snippet_state',{slug:'qa',action:'enable',sha256:snippet})
 await write('maintenance',{command:'rewrite flush'})
 await write('flush_cache')
 console.log('PASS T62 CSS preview, discard, publish, snippets and maintenance')
 const classic=await write('create_classic_theme',{title:'Local review'})
 const slug=classic.draft,version=classic.version
 assert.equal((await read('draft_list',{slug})).version,version)
 await write('discard_theme',{slug,version})
 const clone=await write('clone_theme')
 const live=await write('publish_theme',{slug:clone.draft,version:clone.version})
 const point=(await call('theme_status')).restore_point
 assert.equal(point.slug,live.previous)
 await call('restore_theme',{slug:point.slug,version:'0'.repeat(64),request_id:randomUUID()},true)
 await write('restore_theme',point)
 assert.equal((await call('theme_status')).restore_point,undefined)
 console.log('PASS T62 theme lifecycle, total distinct expanded tools verified through MCP:',done.size)
 await renewGrant()
}
