import assert from 'node:assert/strict'
import {createHash,randomUUID} from 'node:crypto'
const sha=s=>createHash('sha256').update(s).digest('hex')
export async function testProject({admin,call,approve,action,original,renewGrant,site}){
 const existing=['fxv-one.php','fxv-two.php','fxv-three.php'],create=['fxv-new.php','fxv-moved.php']
 const text=i=>'<?php /* approved '+i+' */'
 const read=async()=>JSON.parse(await admin("echo wp_json_encode(array_map(function($name){$p=get_stylesheet_directory().'/'.$name;return file_exists($p)?hash_file('sha256',$p):null;},json_decode('"+JSON.stringify([...existing,...create])+"')));"))
 await admin("foreach(json_decode('"+JSON.stringify(existing)+"') as $i=>$name)file_put_contents(get_stylesheet_directory().'/'.$name,'<?php /* approved '.$i.' */');")
 const before=await read()
 const scope={existing,create,remove:existing.slice(1)}
 const request=(args,deny=false)=>call('php_project_request',{request_id:randomUUID(),...args},deny)
 await request({...scope,create:['fxv-new.php','fxv-NEW.php']},true)
 await request({...scope,remove:['functions.php']},true)
 await request({...scope,create:['config.php']},true)
 const ticket=await request(scope)
 assert.equal(ticket.status,'awaiting_approval')
 await call('php_draft_slice',{path:existing[0]},true)
 assert.equal((await approve(ticket.operation_id,false)).status,'verified')
 const first=await call('php_draft_slice',{path:existing[0]})
 const {slug}=first
 let revision=first.revision
 assert.match(revision,/^[0-9a-f]{32}$/)
 const batch=changes=>({request_id:randomUUID(),changes,slug,revision})
 const send=(args,deny=false)=>call('php_project_batch',args,deny)
 let source=text(0)
 if(process.env.FXV_LINT_PHP){
   const {DatabaseSync}=await import('node:sqlite')
   const {workingCopy}=await import('../codex/workspace.mjs')
   const scope={site,project:slug,installation:'fixture',owner:'test',connection:'test',policy:'1'}
   const db=new DatabaseSync(':memory:')
   try{
     const w=workingCopy(db,()=>true,process.env.FXV_LINT_PHP)
     w.create(scope,{[existing[0]]:text(0)})
     source=text(0)+' /* workspace */'
     w.edit(scope,0,[{op:'write',path:existing[0],text:source}])
     const plan=w.preparePhpDraft(scope,1,{...scope,slug,revision,files:{[existing[0]]:sha(text(0))}},randomUUID())
     assert.equal((await send(plan.arguments)).status,'planned')
     assert.equal((await call('php_draft_slice',{path:existing[0]})).revision,revision)
     assert.deepEqual(await read(),before)
     console.log('PASS local working copy to OAuth WordPress dry run without draft or live changes')
     const saved=await w.savePhpDraft(scope,1,{...scope,slug,revision,files:{[existing[0]]:first.sha256}},randomUUID(),call)
     revision=saved.revision
     assert.notEqual(revision,first.revision)
     assert.deepEqual(await read(),before)
     console.log('PASS scoped workspace draft saved, reread and verified with unchanged live theme')
   }finally{db.close()}
 }
 const edit={op:'edit',path:existing[0],sha256:sha(source),before:'approved 0',after:'تغییر ۰'}
 const rename={op:'rename',path:existing[1],to:create[1],sha256:sha(text(1))}
 const remove={op:'delete',path:existing[2],sha256:sha(text(2))}
 const write={op:'write',path:create[0],content:text(3),sha256:'new'}
 await send(batch([edit,{...rename,to:'fxv-other.php'}]),true)
 await send(batch([{...remove,path:existing[0],sha256:edit.sha256}]),true)
 await send(batch([edit,write,{...remove,sha256:edit.sha256}]),true)
 assert.equal((await call('php_draft_slice',{path:existing[0]})).revision,revision)
 assert.deepEqual(await read(),before)
 const good=batch([edit,rename,remove,write])
 const saved=await send(good)
 assert.equal(saved.status,'verified',saved.reason_code)
 assert.equal((await send(good)).operation_id,saved.operation_id)
 await send({...good,changes:[edit]},true)
 await send({...good,request_id:randomUUID()},true)
 const receipt=await call('operation_status',{original_id:good.request_id})
 assert.equal(receipt.operation_id,saved.operation_id)
 assert.equal((await call('php_draft_slice',{path:create[1]})).content,text(1))
 await call('php_draft_slice',{path:existing[2]},true)
 const current=await call('php_draft_slice',{path:existing[0]})
 assert.equal(current.content,source.replace(edit.before,edit.after))
 revision=current.revision
 const count=process.env.FXV_PHP_VOLUME==='1'?1000:2
 let prior=current.sha256
 for(let i=1;i<=count;i++){
   await renewGrant(i===Math.ceil(count/2))
   const content=text('update-'+i)
   const response=await send(batch([{op:'write',path:existing[0],sha256:prior,content}]))
   assert.equal(response.status,'verified',String(i)+' '+response.reason_code)
   assert.equal(response.verification.files[existing[0]],sha(content))
   prior=sha(content)
   revision=response.verification.revision
   if(i%50===0)console.log('verified PHP edits',i)
 }
 assert.equal((await call('php_draft_slice',{path:existing[0]})).sha256,prior)
 const index=await admin("Fixvibe\\php_project_index(Fixvibe\\raw_option(Fixvibe\\PHP_DRAFT_OPTION)['files']);")
 for(const path of [...existing,...create])assert.ok(index.includes('#fxv-file-'+sha(path)),path)
 assert.equal((index.match(/<li>/g)||[]).length,5)
 console.log('PASS WordPress project review navigation covers every changed file')
 assert.deepEqual(await read(),before)
 const outcome=await action('php_release','Fixvibe\\php_draft_digest($d)')
 assert.notEqual(await admin("echo get_stylesheet();"),original,outcome)
 assert.deepEqual(await read(),[prior,null,null,sha(text(3)),sha(text(1))])
 await call('php_draft_slice',{path:existing[0]},true)
 await admin("$_COOKIE[LOGGED_IN_COOKIE]=wp_generate_auth_cookie(1,time()+600,'logged_in');"+
   "$p=Fixvibe\\raw_option('fxv_previous');$kid=$p['key'];$digest=Fixvibe\\php_draft_rollback_id($p);"+
   "echo Fixvibe\\php_draft_action('php_restore',$kid,['fxv_digest'=>$digest,'fxv_bound'=>wp_create_nonce('php_restore'.$kid.$digest)]);")
 assert.equal(await admin("echo get_stylesheet();"),original)
 assert.deepEqual(await read(),before)
 console.log('PASS T61 named project, atomic write/rename/delete/edit, replay, revision, live hash, owner publication and restore',count,prior)
}
