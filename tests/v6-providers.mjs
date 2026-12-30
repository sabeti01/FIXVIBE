import assert from 'node:assert/strict'
import {randomUUID,createHash} from 'node:crypto'
import {registry} from '../src/v4-catalog.js'

export async function exerciseProviders({read,write,call,admin,names,done}){
 const optional=Object.entries(registry).filter(([,v])=>v.owner_module==='v6-tools'&&v.prerequisites.some(d=>['bound_ability','bound_extension','bound_host','bound_qa','approved_plugin_assets','elementor','staged_image','image_decode','webp'].includes(d))).map(([k])=>k)
 const missing=optional.filter(n=>!names.includes(n))
 console.log('T62 dependencies unavailable in this fixture',missing)
 assert.ok(missing.every(n=>['media_webp','import_image'].includes(n)),JSON.stringify(missing))
 const file={slug:'fxv-example',path:'sample.css'}
 await call('plugin_slice',{...file,slug:'fixvibe'},true)
 const old=await read('plugin_slice',file)
 await write('plugin_patch',{...file,sha256:old.sha256,before:'red',after:'blue'})
 assert.equal((await read('plugin_slice',file)).content,'.sample{color:blue}')
 const item={resource:'demo',id:7}
 const initial=await read('extension_read',item)
 assert.equal(initial.value,'first')
 assert.ok(!JSON.stringify(initial).includes('must_stay_hidden'))
 const change=await write('extension_change',{...item,value:'second',sha256:initial.sha256})
 assert.equal(change.value,'second')
 await call('extension_read',{...item,resource:'unknown'},true)
 assert.equal((await write('run_ability',{resource:'counter',id:7})).value,'8')
 console.log('PASS T62 approved plugin assets, scoped REST and registered read-only WordPress ability')
 for(const n of ['host_inventory','host_health','host_history','host_status','host_wp_core','host_wp_plugins','host_wp_themes','host_wp_counts']){
  const status=await read(n)
  assert.equal(status.provider_status,'completed')
  assert.ok(!JSON.stringify(status).includes('must_stay_hidden'))
 }
 await call('host_wp_core',{path:'not-accepted'},true)
 await call('host_wp_plugins',{command:'unused'},true)
 await admin("update_option('fxv_provider_fault','mismatch');")
 await call('host_wp_counts',{},true)
 await call('host_inventory',{},true)
 await admin("delete_option('fxv_provider_fault');")
 const target='theme',version='0'.repeat(64),snapshot=randomUUID()
 for(const [op,args] of Object.entries({snapshot:{target,version},deploy:{target,version,artifact:'candidate'},restore:{target,version,snapshot},rollback:{target,version,snapshot},db_snapshot:{},db_restore:{version,snapshot},cache_purge:{},wp_cache_flush:{}})){
  const submit=await write('host_'+op,args)
  assert.equal(submit.provider_request_id,submit.request_id)
  assert.equal(submit.provider_status,'pending_approval')
  assert.equal(submit.effect_confirmed,false)
 }
 const before=await write('visual_check',{page_id:'sample',phase:'before'})
 assert.equal(before.run_id,createHash('sha256').update(before.request_id).digest('hex'))
 assert.ok(!JSON.stringify(before).includes('must_stay_hidden'))
 await call('visual_check',{page_id:'sample',phase:'after',request_id:randomUUID()},true)
 const after=await write('visual_check',{page_id:'sample',phase:'after',baseline_id:before.run_id})
 assert.equal(after.state,'passed')
 console.log('PASS T62 simulated external host and QA transports, pending versus completed, owner mismatch and redaction')
 const media=await write('media_import',{handle:'example_sample_01'})
 assert.ok(media.id>0)
 const online=await read('search_online',{query:'fixture'})
 assert.equal(online[0].license,'CC0')
 if(names.includes('import_image')){
  const imported=await write('import_image',{title:'File:sample.png'})
  assert.ok(imported.id&&imported.id!==media.id)
 }
 if(names.includes('media_webp')){
  const converted=await write('media_webp',{id:media.id,sha256:media.sha256})
  assert.ok(converted.id&&converted.id!==media.id)
 }
 console.log('PASS T62 staged local media and simulated licensed source')
 const doc=JSON.parse(await admin(`
  $id=wp_insert_post(['post_type'=>'page','post_status'=>'publish','post_title'=>'Order test']);
  update_post_meta($id,'_elementor_edit_mode','builder');
  update_post_meta($id,'_elementor_version',ELEMENTOR_VERSION);
  $nodes=array_map(fn($uid)=>['id'=>$uid,'elType'=>'widget','widgetType'=>'button','settings'=>['text'=>'Sample'],'elements'=>[]],['a1b2c3d','b1c2d3e']);
  update_post_meta($id,'_elementor_data',wp_slash(wp_json_encode($nodes)));
  echo wp_json_encode(['id'=>$id,'sha256'=>hash('sha256',get_post_meta($id,'_elementor_data',true))]);`))
 await call('elementor_layout',{...doc,order:['a1b2c3d','unknown'],request_id:randomUUID()},true)
 const result=await write('elementor_layout',{...doc,order:['b1c2d3e','a1b2c3d']})
 assert.notEqual(result.sha256,doc.sha256)
 console.log('PASS T62 genuine Elementor reorder and reread, provider test tools verified:',done.size)
 console.log('T62 exercised',Array.from(done).sort().join(','))
}
