import assert from 'node:assert/strict'

// The worker sees only an authenticated management connection. Only the test
// administrator can read forms from the separate wp-admin request.
export async function testPhpDrafts({php,admin,data,rpc}){
 const screen=async(post={},before='')=>{
   const args=Buffer.from(JSON.stringify(post)).toString('base64')
   await admin(before+"$_POST=$_REQUEST=json_decode(base64_decode('"+args+"'),true);ob_start();Fixvibe\\panel();file_put_contents('/review.html',ob_get_clean());")
   return php.readFileAsText('/review.html')
 }
 function form(html,op){
   const f=html.match(/<form\b[^>]*>[\s\S]*?<\/form>/g)?.find(x=>x.includes('name="fxv_op" value="'+op+'"'))
   assert.ok(f,'missing form '+op)
   const obj=Object.fromEntries([...f.matchAll(/name="(\w+)"[^>]*?value="([^"]*)"/g)].map(([,k,v])=>[k,v]))
   assert.ok(obj.fxv_nonce&&obj.fxv_bound&&obj.fxv_digest)
   return obj
 }
 const status=()=>data('theme_status')
 const original=await status()
 assert.equal(original.php_draft,null)
 const open=form(await screen(),'php_open')
 await screen({...open,fxv_bound:'wrong'})
 assert.equal((await status()).php_draft,null)
 await screen(open)
 const slug=(await status()).php_draft?.slug
 assert.match(slug,/^php-[a-f0-9]{24}$/)
 const [path,second]=['fxv-one.php','fxv-two.php']
 const root='/wp/wp-content/themes/'+original.live+'/'
 const source='<?php /* before */'
 for(const p of [path,second])php.writeFile(root+p,source)
 const read=path=>data('draft_read',{slug,path})
 assert.ok((await data('draft_list',{slug})).includes(second))
 const old=await read(path)
 const args={slug,path,sha256:old.sha256,before:'before',after:'first',request_id:crypto.randomUUID()}
 const first=await data('draft_edit',args)
 assert.equal(first.draft_only,true)
 assert.equal(first.pending_approval,undefined)
 assert.equal((await data('draft_edit',args)).revision,first.revision)
 assert.equal((await rpc('draft_edit',{...args,request_id:crypto.randomUUID()})).isError,true)
 for(const p of ['../wp-config.php','style.css','missing.php','./fxv-one.php']){
   assert.equal((await rpc('draft_write',{slug,path:p,sha256:'new',content:'invalid'})).isError,true,p)
 }
 assert.equal((await rpc('draft_read',{slug:'php-'+'0'.repeat(24),path})).isError,true)
 const edit=async(p,content)=>data('draft_write',{slug,path:p,sha256:(await read(p)).sha256,content})
 await edit(second,'<?php if (')
 const invalid=await screen()
 assert.ok(invalid.includes('PHP syntax')&&!invalid.includes('value="php_release"'))
 const text='<?php /* </pre><script>window.untrusted=1</script> */'
 await edit(second,text)
 const review=await screen()
 assert.ok(review.includes('&lt;script&gt;')&&!review.includes('<script>window.untrusted'))
 const stale=form(review,'php_release')
 let sha=first.sha256
 for(let i=0;i<24;i++){
   const r=await data('draft_write',{slug,path,sha256:sha,content:'<?php /* iteration '+i+' */'})
   assert.equal(r.draft_only,true)
   assert.equal(r.changed_files,2)
   sha=r.sha256
 }
 await screen(stale)
 assert.equal((await status()).live,original.live)
 assert.equal(php.readFileAsText(root+path),source)
 assert.equal(php.readFileAsText(root+second),source)
 assert.equal((await status()).draft,null)
 const current=await data('php_draft_request')
 assert.equal(current.draft.slug,slug)
 const fn='functions.php', originalFn=await read(fn)
 assert.equal(originalFn.content,(await data('read_file',{path:fn})).content)
 console.log('PASS functions.php full read',Buffer.byteLength(originalFn.content),originalFn.sha256)
 const full='<?php\n/* fixture full replacement */\n'
 const rewritten=await edit(fn,full)
 assert.equal((await data('php_draft_slice',{slug,path:fn})).content,full)
 const patched=await data('php_draft_patch',{slug,path:fn,sha256:rewritten.sha256,before:'fixture',after:'verified'})
 const added='fxv-new.php',renamed='fxv-renamed.php'
 const created=await data('draft_write',{slug,path:added,sha256:'new',content:'<?php /* added */'})
 const batch=changes=>({slug,input:{changes}})
 const move={op:'rename',path:added,to:renamed,sha256:created.sha256}
 const change={op:'edit',path:fn,before:'verified',after:'final',sha256:patched.sha256}
 assert.ok((await rpc('draft_batch',batch([move,{...change,sha256:'wrong'}]))).isError)
 assert.equal((await read(added)).sha256,created.sha256)
 const group=await data('draft_batch',batch([move,change]))
 assert.equal(group.changed_files,4)
 assert.equal((await read(renamed)).sha256,created.sha256)
 assert.equal((await read(fn)).content,full.replace('fixture','final'))
 assert.equal((await data('read_file',{path:fn})).content,originalFn.content)
 const temp=await data('draft_write',{slug,path:added,sha256:'new',content:'<?php /* delete */'})
 await data('draft_delete',{slug,path:added,sha256:temp.sha256})
 assert.ok(!(await data('draft_list',{slug})).includes(added))
 console.log('PASS full rewrite, slice, patch, create, atomic rename + edit, failed batch isolation, delete')
 const removed=await read(second)
 await data('draft_delete',{slug,path:second,sha256:removed.sha256})
 assert.ok((await rpc('draft_read',{slug,path:second})).isError)
 await data('draft_write',{slug,path:second,sha256:'new',content:text})
 const approval=form(await screen(),'php_release')
 php.writeFile(root+second,source+' ')
 await screen(approval)
 assert.equal((await status()).live,original.live)
 php.writeFile(root+second,source)
 const denySecond="add_filter('wp_theme_editor_filetypes',static function($types){static $i=0;if(++$i===2)throw new RuntimeException('fixture_second_file_error');return $types;});"
 const failed=await screen(form(await screen(),'php_release'),denySecond)
 assert.ok(failed.includes('fixture_second_file_error'),'injected failure must reach the panel after cleanup')
 assert.equal((await status()).live,original.live)
 assert.equal((await status()).draft,null)
 assert.equal(php.readFileAsText(root+path),source)
 assert.ok(failed.includes('value="php_release"'))
 console.log('PASS second file editor denial cleans up the partial clone and retains the draft')
 const cached=await screen(form(await screen(),'php_release'),"$GLOBALS['fxv_test_health']='cache';")
 assert.ok(cached.includes('theme_health_failed'))
 assert.equal((await status()).live,original.live)
 const broken=await screen(form(await screen(),'php_release'),"$GLOBALS['fxv_test_health']='broken_clone';")
 assert.ok(broken.includes('theme_health_failed_previous_restored'),'failed loopback should restore previous theme')
 assert.equal((await status()).live,original.live)
 assert.equal((await status()).php_draft.changes.length,4)
 console.log('PASS T61 cached response blocked before switch, HTTP 500 after switch restores original and retains text')
 const fresh=form(await screen(),'php_release')
 const result=await screen(fresh)
 const after=await status()
 assert.notEqual(after.live,original.live,result.match(/class="note" role="status">([^<]+)/)?.[1]||'no switch')
 assert.equal((await data('read_file',{path:fn})).content,full.replace('fixture','final'))
 assert.equal((await data('read_file',{path:renamed})).sha256,created.sha256)
 console.log('PASS one admin release, four files',after.live)
 assert.equal(after.previous,original.live)
 assert.notEqual(after.php_draft.slug,slug)
 assert.deepEqual(after.php_draft.changes,[])
 assert.equal((await data('read_file',{path})).content,'<?php /* iteration 23 */')
 assert.equal((await data('read_file',{path:second})).content,text)
 assert.equal((await rpc('draft_read',{slug,path})).isError,true)
 await screen(fresh)
 assert.equal((await status()).live,after.live)
 assert.equal(php.readFileAsText(root+path),source)
 const next=after.php_draft.slug
 const row=await data('draft_read',{slug:next,path})
 assert.equal((await data('draft_write',{slug:next,path,sha256:row.sha256,content:source})).draft_only,true)
 await screen(form(await screen(),'php_drop'))
 assert.equal((await status()).php_draft,null)
 assert.equal((await rpc('draft_read',{slug:next,path})).isError,true)
 await screen(form(await screen(),'php_restore'))
 assert.equal((await data('read_file',{path:fn})).sha256,originalFn.sha256)
 assert.ok((await rpc('read_file',{path:renamed})).isError)
 console.log('PASS restore functions.php hash and new file absent')
 assert.equal((await status()).live,original.live)
 await screen(open)
 assert.equal((await status()).php_draft,null)
 await screen(form(await screen(),'php_open'))
 assert.ok((await status()).php_draft)
 await admin("Fixvibe\\v5_set_pause(true);Fixvibe\\v5_set_pause(false);")
 assert.equal((await status()).php_draft,null)
 console.log('PASS PHP draft through private Worker + WordPress admin forms, repeat, replay, stale, syntax, isolation, batch, continued grant, revoke, rollback, pause')
}
