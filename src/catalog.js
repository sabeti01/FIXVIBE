import legacy from './legacy.json'
import extra from 'fxv:precision'

function spec(name,description,fields='',write=false){
 const properties={},required=[]
 for(const item of fields.split(' ').filter(Boolean)){
  const key=item.replace('?','')
  properties[key]={type:['input','params'].includes(key)?'object':['id','limit','offset'].includes(key)?'integer':'string'}
  if(item===key)required.push(key)
 }
 return {name,description,inputSchema:{type:'object',properties,required,additionalProperties:false},annotations:{readOnlyHint:!write,destructiveHint:write,openWorldHint:true}}
}
export const tools=[...legacy,...extra.map(t=>spec(...t)),
 spec('php_draft_request','Get private PHP draft access instructions or the existing administrator grant. Does not grant access.','site'),
 spec('php_draft_slice','Read 4096 bytes of approved PHP text. Continue with next_offset and sha256.','site slug path ?offset ?sha256'),
 spec('php_draft_patch','Replace one unique match in an approved PHP draft.','site slug path sha256 before after',true),
 spec('draft_batch','Atomic PHP draft. input.changes is an array of up to 32 objects with op write/edit/delete/rename, path, sha256 and content, before+after or to. New files use sha256 new.','site slug input',true),
 spec('capabilities','Find tools and required arguments. Use query for a name or group. Use offset for next page.','?query ?offset'),
 spec('diagnose','Probe WordPress, key, capabilities and optional independent host.','site'),
 spec('locate_source','Search theme files and fetch a slice with hash for the first match.','site query'),
 spec('approval_readback','Read a ticket and, only if applied, a fresh target. Supply path and optional query for CSS, id and query for Elementor or route for one post/page. Compare values.','site ticket ?path ?query ?id ?route'),
 spec('result_page','Get the next private page of a large result by handle.','site handle ?offset'),
 spec('recent_activity','Latest operation metadata only, for one site.','site'),
 spec('host_status','Probe the independently configured recovery service.','site'),
 spec('host_inventory','Read registered recovery inventory.','site'),
 spec('host_history','Inspect recent independent recovery receipts.','site'),
 spec('host_health','Check the monitored site via its independent host service.','site'),
 spec('host_snapshot','Request a protected asset backup.','site input',true),
 spec('host_restore','Request a version-checked restore subject to host approval.','site input',true),
 spec('host_deploy','Stage an operator-registered plugin ZIP with host approval.','site input',true),
 spec('host_rollback','Request rollback of a registered operation.','site input',true),
 spec('host_db_snapshot','Request a database snapshot.','site input',true),
 spec('host_db_restore','Request database recovery subject to operator review.','site input',true),
 spec('host_cache_purge','Request purge on a registered cache target.','site input',true),
 spec('visual_check','Run independent remote QA on a pre-registered page, phase before, after or rollback.','site page_id phase ?baseline_id',true),
 spec('fleet_progress','Inspect an existing batch by job_id.','job_id'),
 spec('fleet_continue','Resume the next site after checking the previous approval.','job_id',true),
 spec('fleet_cancel','Stop scheduling further sites. Does not revoke submitted tickets.','job_id',true)
]
const general=new Set(['capabilities','connection_status','fleet_status','fleet_request','fleet_progress','fleet_continue','fleet_cancel'])
const basic='connection_status site_info connector_status diagnose read_content change_content read_slice selective_patch undo_patch check_approval_status approval_status document_slice media_summary capabilities result_page locate_source approval_readback'.split(' ')
const workflow=new Set([...basic,'search_files','edit_file','elementor_edit','restore_file','fleet_status','visual_check','host_status','site_inventory','recent_activity',
 'php_draft_request','php_draft_slice','php_draft_patch','draft_batch','clone_theme','draft_delete','publish_theme','restore_theme','theme_status','draft_list','draft_read','draft_edit','draft_write'])
const topics={content:/text_edit|link_edit|content|elementor|block|member|seo|translation|page|media|image|shop|document|rest_api|extension|snippet|upload|redirect|site_inventory/,design:/file|theme|draft|patch|backup|slice|visual|snippet|elementor|site_inventory/,operations:/host_|fleet_|maintenance|package_|cache|plugin_|cli|ability|abilities|recent_|diagnos|visual|memory|skill|rest_route|site_inventory/}
for(const t of tools){
 const s=t.inputSchema
 if(!general.has(t.name))s.properties.site={type:'string'}
 if(!t.annotations.readOnlyHint){
   if(!general.has(t.name)&&!s.required.includes('site'))s.required.push('site')
   s.properties.request_id={type:'string',description:'Stable UUID per intent. Reuse on retry.'}
   s.required.push('request_id')
 }
 if(t.name==='fleet_request')t.description='Start a staged batch. First site only, then use fleet_continue after approval.'
 if(t.name==='site_info')t.description='Live site and theme. Long responses use result_page.'
 if(t.name==='read_content')t.description='Read an allowed REST route. Prefer params._fields.'
 if(t.name==='change_content')t.description='POST posts or pages only. New defaults to draft. Ticket means pending.'
}
const batch=tools.find(t=>t.name==='draft_batch')
batch.inputSchema.properties.input={type:'object',description:'{ "changes": [{ "op": "rename", "path": "old.php", "sha256": "<current>", "to": "new.php" }] }'}
export const byName=new Map(tools.map(t=>[t.name,t]))
const hostFields={
 host_snapshot:'target version',host_deploy:'target version artifact',host_restore:'target version snapshot',
 host_rollback:'target version snapshot',host_db_snapshot:'',host_db_restore:'snapshot version',host_cache_purge:''
}
for(const [name,fields] of Object.entries(hostFields)){
 const required=fields?fields.split(' '):[]
 const properties=Object.fromEntries(required.map(k=>[k,{type:'string',pattern:k==='version'?'^(new|[a-f0-9]{64})$':k==='snapshot'?'^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$':'^[A-Za-z0-9_-]{1,64}$'}]))
 byName.get(name).inputSchema.properties.input={type:'object',properties,required,additionalProperties:false}
}
export function list(profile='full'){
 if(profile==='full')return tools
 if(profile==='workflow')return tools.filter(t=>workflow.has(t.name))
 return tools.filter(t=>basic.includes(t.name)||topics[profile]?.test(t.name))
}
export function lookup({query='',offset=0}){
 const exact=byName.get(query)
 if(exact){
   const example={read_slice:{path:'style.css',input:{query:'.rating',limit:3}},site_inventory:{input:{fields:['theme','builders']}},document_slice:{id:42,input:{kind:'elementor',query:'el7'}},read_content:{route:'/wp/v2/posts',params:{_fields:'id,title',per_page:3}},host_snapshot:{input:{target:'approved_asset',version:'<hash from host_status>'}}}[query]
   return example?{...exact,example:{site:'stage.example.test',...example,...(!exact.annotations.readOnlyHint?{request_id:'<UUID>'}:{})}}:exact
 }
 const pool=Object.hasOwn(topics,query)?list(query):tools.filter(t=>t.name.includes(String(query).toLowerCase()))
 return {groups:['compact','workflow',...Object.keys(topics),'full'],count:pool.length,tools:pool.slice(offset,offset+12).map(t=>[t.name,t.annotations.readOnlyHint?'read':'write',t.inputSchema.required.join(',')]),next:offset+12<pool.length?offset+12:null}
}
