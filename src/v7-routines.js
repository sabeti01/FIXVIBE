// Shared by the gateway and the generated WordPress policy. Adding an
// operation here never adds it to an owner's saved selection.
export const routines={
 post_revise:['title','excerpt'],
 text_edit:['after'],
 block_edit:['after'],
 media_attach:['post_id','previous_id'],
 media_edit:['alt'],
 seo_edit:['title','description','focus_keyword','og_title','og_description','twitter_title','twitter_description'],
 elementor_edit:['title','text','title_color','text_color','align','align_mobile','align_tablet'],
 custom_css_patch:['typed_styles'],
 shop_edit:['regular_price'],
 editorial_update:['alt','description','image_id']
}
export const editorial=['editorial_state','media_attach','media_edit','seo_edit','seo_read','operation_status','operation_rollback']
export function routineEligible(name,tools){
 return Object.hasOwn(routines,name)&&tools[name]==='review'&&tools.operation_rollback==='review'&&tools.operation_status==='read'
}
