<?php
namespace Fixvibe;
defined('ABSPATH')||exit;

// A WP author may have several ChatGPT accounts. Ownership of an unpublished
// draft is bound to the exact installation, actor, grant, key and policy epoch.
function v4_scope_marker($scope,$marker){
    v4_assert(is_string($scope)&&preg_match('/^[a-f0-9]{64}$/D',$scope)&&is_string($marker)&&preg_match('/^[a-f0-9]{64}$/D',$marker),'draft_scope_required');
    return hash_hmac('sha256','fixvibe/editor/v1/'.$scope.'/'.$marker,wp_salt('secure_auth'));
}
function v4_editor_snapshot($id,$scope,$publishing=false){
    v4_assert(is_int($id)&&$id>0&&current_user_can('manage_options'));
    clean_post_cache($id);
    $p=get_post($id);
    v4_assert($p&&in_array($p->post_type,['post','page'],true)&&$p->post_password===''
        &&(int)$p->post_author===get_current_user_id()&&current_user_can('read_post',$id)&&current_user_can('edit_post',$id)
        &&wp_revisions_enabled($p)&&!get_post_meta($id,'_elementor_edit_mode',true)&&!(int)$p->post_parent
        &&($p->post_status==='draft'||($publishing&&central_public($p,$p->post_type))),'managed_draft_required');
    if($publishing)v4_assert(current_user_can(get_post_type_object($p->post_type)->cap->publish_posts),'publish_denied');
    $marker=get_post_meta($id,'_fxv_v4_marker',true);
    $owner=get_post_meta($id,'_fxv_v4_editor',true);
    v4_assert(is_string($owner)&&hash_equals(v4_scope_marker($scope,$marker),$owner)
        &&array_map('intval',v4_draft_matches($marker))===[$id],'draft_scope_required');
    $value=['status'=>$p->post_status,'title'=>$p->post_title,'content'=>$p->post_content,'excerpt'=>$p->post_excerpt];
    v4_editor_validate($value);
    $terms=checked(wp_get_object_terms($id,get_object_taxonomies($p->post_type),['fields'=>'tt_ids','orderby'=>'term_id']));
    $guard=v4_obj_hash([$p->post_type,$p->post_author,$p->post_parent,$marker,$owner,$terms,get_post_thumbnail_id($id)]);
    return ['id'=>$id,'type'=>$p->post_type,'value'=>$value,'guard'=>$guard,
        'version'=>v4_obj_hash([(array)$p,get_post_meta($id)])];
}
function v4_editor_validate($value){
    v4_assert(v4_plain($value['title'],960)&&trim($value['title'])!==''&&v4_plain($value['content'],128000,true)
        &&v4_plain($value['excerpt'],4000,true),'plain_draft_required');
}
function v4_editor_read($id,$scope){
    $post=get_post($id);
    if($post&&$post->post_status==='publish'){
        central_post($id);
        return ['id'=>$id,'type'=>$post->post_type,'status'=>'publish','editable_draft'=>false];
    }
    $state=v4_editor_snapshot($id,$scope);
    return ['id'=>$id,'type'=>$state['type'],'sha256'=>v4_obj_hash($state),'editable_draft'=>true]+$state['value'];
}
function v4_editor_plan($name,$a,$scope){
    $publish=$name==='draft_publish';
    $state=v4_editor_snapshot($a['id'],$scope,$publish);
    v4_assert($state['value']['status']==='draft'&&hash_equals(v4_obj_hash($state),$a['sha256']),'draft_changed');
    $next=$state['value'];
    $extra=['editor_scope'=>$scope];
    if($publish){
        $p=get_post($a['id']);
        v4_assert(!isset($a['input'])&&!trim($p->to_ping)&&!trim($p->pinged)&&trim($p->post_title)!=='');
        $extra['initial_dates']=['post_date'=>$p->post_date,'post_date_gmt'=>$p->post_date_gmt,'post_name'=>$p->post_name];
        $next['status']='publish';
        $fields=['status'];
    }else{
        $input=$a['input'];
        v4_assert($input&&!array_diff(array_keys($input),['title','content','excerpt']),'draft_fields');
        $next=array_replace($next,$input);
        v4_editor_validate($next);
        $fields=array_keys($input);
    }
    return v4_new_plan('post:'.$a['id'],$state,$next,$fields,$publish?'R3':'R2',
        ['type'=>$state['type'],'public_on_approval'=>$publish,'undo'=>$publish?'return_to_draft_only':'restore_text'])+$extra;
}
function v4_editor_apply($name,$a,$next,$source,$undo){
    $id=$a['id'];
    $changes=['ID'=>$id];
    if($name==='draft_publish'){
        v4_assert($next['status']===($undo?'draft':'publish'));
        $changes['post_status']=$next['status'];
        if($undo)$changes+=['edit_date'=>true]+$source['initial_dates'];
    }else{
        foreach(array_keys($a['input']) as $field){
            v4_assert(in_array($field,['title','content','excerpt'],true));
            $changes['post_'.$field]=$next[$field];
        }
    }
    // Preserve a native WordPress revision as well as the encrypted preimage.
    v4_assert((bool)checked(_wp_put_post_revision(get_post($id))),'revision_unavailable');
    v4_assert(checked(wp_update_post(wp_slash($changes),true))===$id,'save_failed');
    return ['id'=>$id];
}

function v4_term_ids($tax,$ids){
    v4_assert(in_array($tax,['category','post_tag'],true)&&is_array($ids)&&count($ids)<=30
        &&($tax!=='category'||$ids)&&count(array_unique($ids,SORT_REGULAR))===count($ids));
    $taxonomy=get_taxonomy($tax);
    v4_assert($taxonomy&&$taxonomy->public&&current_user_can($taxonomy->cap->assign_terms),'taxonomy_denied');
    $version=[];
    sort($ids,SORT_NUMERIC);
    foreach($ids as $id){
        v4_assert(is_int($id)&&$id>0&&current_user_can('assign_term',$id),'term_denied');
        $term=checked(get_term($id,$tax));
        v4_assert($term&&$term->taxonomy===$tax);
        $version[]=[$id,$term->slug,$term->name,$term->parent];
    }
    return $version;
}
function v4_terms_version($values){
    $all=[];
    foreach($values as $tax=>$ids)$all[$tax]=v4_term_ids($tax,$ids);
    return v4_obj_hash($all);
}
function v4_check_term_signature($values,$expected){
    v4_assert(hash_equals(v4_terms_version($values),$expected),'terms_changed');
}
function v4_terms_snapshot($id){
    clean_post_cache($id);
    central_post($id);
    $post=get_post($id);
    v4_assert($post->post_type==='post'&&current_user_can('manage_options'));
    foreach(['category','post_tag'] as $tax){
        $items=checked(wp_get_object_terms($id,$tax,['fields'=>'ids','orderby'=>'term_id','order'=>'ASC']));
        $values[$tax]=array_map('intval',$items);
    }
    return ['value'=>$values,'version'=>v4_terms_version($values),'guard'=>v4_obj_hash([(array)$post])];
}
function v4_terms_read($id){
    $state=v4_terms_snapshot($id);
    $options=[];
    foreach(array_keys($state['value']) as $tax){
        $terms=checked(get_terms(['taxonomy'=>$tax,'number'=>50,'hide_empty'=>false,'orderby'=>'name']));
        foreach($terms as $term)if(current_user_can('assign_term',$term->term_id))
            $options[$tax][]=['id'=>$term->term_id,'name'=>cut_text(wp_strip_all_tags($term->name),160)];
    }
    return ['id'=>$id,'assigned'=>$state['value'],'options'=>$options,'limit_per_taxonomy'=>50,'sha256'=>v4_obj_hash($state)];
}
function v4_terms_plan($a){
    $state=v4_terms_snapshot($a['id']);
    v4_assert(hash_equals(v4_obj_hash($state),$a['sha256']),'terms_changed');
    $tax=$a['taxonomy'];
    $selected=v4_term_ids($tax,$a['term_ids']);
    $next=$state['value'];
    $next[$tax]=array_column($selected,0);
    return v4_new_plan('post:'.$a['id'],$state,$next,[$tax],'R2',['selected'=>$selected])+['expected_version'=>v4_terms_version($next)];
}
function v4_terms_apply($a,$next){
    $tax=$a['taxonomy'];
    v4_term_ids($tax,$next[$tax]);
    checked(wp_set_object_terms($a['id'],$next[$tax],$tax,false));
    return ['id'=>$a['id']];
}

function v4_logo_ready(){
    return !is_multisite()&&(current_theme_supports('custom-logo')||wp_is_block_theme())&&function_exists('_sync_custom_logo_to_site_logo');
}
function v4_logo_image_version($id){
    v4_assert(is_int($id)&&$id>0&&central_image($id)&&current_user_can('edit_post',$id)
        &&in_array(get_post_mime_type($id),['image/png','image/jpeg','image/webp'],true)&&wp_get_attachment_image($id,'full'),'logo_image_unavailable');
    return v4_obj_hash([media_digest($id),v4_media_binary($id)]);
}
function v4_logo_version($value){
    $versions=[];
    foreach(array_unique(array_filter($value)) as $id)$versions[$id]=v4_logo_image_version($id);
    return v4_obj_hash($versions);
}
function v4_logo_validate_target($value,$signature){
    v4_assert(v4_logo_version($value)===$signature,'logo_image_changed');
}
function v4_logo_snapshot(){
    v4_assert(v4_logo_ready()&&current_user_can('manage_options')&&current_user_can('upload_files')
        &&current_user_can('edit_theme_options'),'logo_unavailable');
    $mods=get_theme_mods();
    $theme=(int)($mods['custom_logo']??0);
    $site=(int)get_option('site_logo',0);
    v4_assert((!$theme||$theme===$site)&&(int)get_theme_mod('custom_logo',0)===($site?:$theme),'logo_conflict');
    unset($mods['custom_logo']);
    $value=compact('theme','site');
    return ['value'=>$value,'guard'=>v4_obj_hash([get_stylesheet(),wp_get_theme()->get('Version'),$mods]),'version'=>v4_logo_version($value)];
}
function v4_logo_read(){
    $state=v4_logo_snapshot();
    return ['stylesheet'=>get_stylesheet(),'attachment_id'=>$state['value']['site'],'sha256'=>v4_obj_hash($state)];
}
function v4_logo_plan($a){
    $state=v4_logo_snapshot();
    v4_assert(hash_equals(v4_obj_hash($state),$a['sha256'])&&hash_equals(media_digest($a['id']),$a['image_sha256']),'stale_logo');
    $next=['theme'=>$a['id'],'site'=>$a['id']];
    return v4_new_plan('theme:logo',$state,$next,['custom_logo','site_logo'],'R2',['theme'=>get_stylesheet()])+['expected_version'=>v4_logo_version($next)];
}
function v4_logo_apply($next){
    v4_logo_version($next);
    if($next['theme'])set_theme_mod('custom_logo',$next['theme']);
    else remove_theme_mod('custom_logo');
    if($next['site'])update_option('site_logo',$next['site']);
    else delete_option('site_logo');
    return ['id'=>$next['site']];
}
