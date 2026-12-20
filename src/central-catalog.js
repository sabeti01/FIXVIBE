// This policy is a ceiling. WordPress enforces a second, site-local allowlist on
// every call and at approval time. Private gateway credentials are never used.
import {byName} from './catalog.js'
const content='audit_page get_page_html document_slice block_edit text_edit link_edit'
const media='media_summary media_edit media_webp media_attach upload_media'
const topics={
 editor:content+' '+media+' content_types',
 seo:content+' seo_read seo_edit redirect_list redirect_save translation_link',
 design:content+' '+media+' elementor_widgets elementor_read elementor_edit elementor_restore snippet_list snippet_save snippet_state',
 shop:'shop_read shop_edit media_summary',
 operations:'content_types run_wp_cli flush_cache rest_routes maintenance'
}
const all=new Set(Object.values(topics).join(' ').split(' '))
const policies=new Map(Object.entries(topics).map(([name,value])=>[name,new Set(value.split(' '))]))
policies.set('full',all)
const statusNames=['approval_status','capabilities']
const uuid={type:'string',format:'uuid'}
const scheme=[{type:'oauth2',scopes:['wordpress']}]
const descriptions={
 capabilities:'Check the live permissions of this site. Optionally query one tool. Re-pair after changing the WordPress profile.',
 elementor_edit:'Propose a change to one supported setting of a public Elementor element by ID and document hash.',
 elementor_restore:'Propose restoring the latest eligible Elementor backup made by this connection.',
 shop_read:'Read the permitted WooCommerce fields. Do not request private customer data.',
 maintenance:'Propose one supported maintenance command for local administrator review.'
}
export const extended=[...all,...statusNames].map(name=>{
 const source=byName.get(name)
 if(!source)throw Error('Missing central tool schema: '+name)
 const {properties,required}=source.inputSchema
 const write=!source.annotations.readOnlyHint
 const props=name==='capabilities'?{query:{type:'string'}}:{...properties}
 props.site={type:'string',description:'Exact authorized site, including installation path.'}
 if(write||name==='approval_status')props.request_id=uuid
 if(!write&&!statusNames.includes(name)){
   props.result_offset={type:'integer',minimum:0,maximum:6291456}
   props.result_hash={type:'string',pattern:'^[a-f0-9]{64}$'}
 }
 return {name,title:name.replaceAll('_',' '),description:(descriptions[name]||source.description)+(write?' Requires WordPress approval. Reuse the UUID only for the same intent.':''),
   annotations:{readOnlyHint:!write,destructiveHint:write,openWorldHint:true},
   inputSchema:{type:'object',properties:props,required:[...new Set([...required,'site'])],additionalProperties:false},
   securitySchemes:scheme,_meta:{securitySchemes:scheme}}
})
export function eligible(c,name){
 if(name==='capabilities')return true
 if(name==='approval_status')return c.profile!=='read'
 if(name==='change_content')return c.profile!=='read'
 return !!policies.get(c.profile)?.has(name)&&!!c.allowed?.includes(name)
}
export function diagnostic(c,live,query){
 const current={...c,allowed:Array.isArray(live.allowed_tools)?live.allowed_tools:[]}
 const result={}
 for(const {name} of extended){
   if(query&&!name.includes(query))continue
   const available=eligible(current,name)
   result[name]=available?(eligible(c,name)?'active':'reconnect_required'):policies.get(c.profile)?.has(name)?'requires_plugin_or_wordpress_permission':'requires_profile'
 }
 return {profile:c.profile||'content',version:live.fixvibe,mode:c.profile==='read'?'read':'review',tools:result,
   note:'Only authorized tools are callable. Refresh the pairing and OAuth consent after changing extensions or permissions.'}
}
