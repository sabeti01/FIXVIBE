<?php
namespace Fixvibe;
defined('ABSPATH') || exit;
require_once __DIR__.'/v4-identity.php';
require_once __DIR__.'/v4-content.php';
require_once __DIR__.'/v4-editor.php';

function v4_assert($ok,$code='action_denied'){
    if(!$ok)throw new \RuntimeException($code);
}
function v4_plain($value,$limit,$multiline=false){
    return is_string($value)&&strlen($value)<=$limit&&preg_match('//u',$value)
        &&!preg_match($multiline?'/[\x00-\x08\x0b-\x1f\x7f<>\[\]]/':'/[\x00-\x1f\x7f<>\[\]]/',$value);
}
function v4_obj_hash($value){
    $ordered=function($val)use(&$ordered){
        if(!is_array($val))return $val;
        ksort($val,SORT_STRING);
        return array_map($ordered,$val);
    };
    return hash('sha256',json_encode($ordered($value),JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES));
}
function v4_new_plan($target,$before,$expected,$fields,$risk='R2',$context=[]){
    v4_assert(v4_obj_hash($expected)!==v4_obj_hash($before['value']),'no_change');
    $preview=['changed_fields'=>array_values($fields)]+$context;
    $rollback=true;
    return compact('target','before','expected','preview','risk','rollback');
}
function v4_draft_risk($type){
    global $wp_filter;
    // A site integrating a non-core insert/save callback needs local review.
    $core=wp_normalize_path(ABSPATH.WPINC.'/');
    foreach(['save_post','save_post_'.$type,'wp_insert_post','wp_after_insert_post','transition_post_status',
        'wp_insert_post_data','new_to_draft','draft_'.$type,'added_post_meta'] as $hook){
        foreach($wp_filter[$hook]->callbacks??[] as $priority)foreach($priority as $entry){
            $fn=$entry['function'];
            try{
                $ref=is_array($fn)?new \ReflectionMethod($fn[0],$fn[1]):new \ReflectionFunction($fn);
                if(!str_starts_with(wp_normalize_path((string)$ref->getFileName()),$core))return 'R2';
            }catch(\Throwable $e){return 'R2';}
        }
    }
    return 'R1';
}
function v4_draft_matches($marker){
    return get_posts(['post_type'=>['post','page'],'post_status'=>array_keys(get_post_stati()),'posts_per_page'=>2,
        'meta_key'=>'_fxv_v4_marker','meta_value'=>$marker,'fields'=>'ids','cache_results'=>false,'suppress_filters'=>true]);
}
function v4_draft_plan($a,$correlation,$scope=null){
    v4_assert(is_string($correlation)&&$correlation!==''&&in_array($a['type'],['post','page'],true)
        &&!array_diff(array_keys($a),['type','title','content','excerpt'])&&(int)EMPTY_TRASH_DAYS>0);
    $type=$a['type'];
    $caps=get_post_type_object($type)->cap;
    v4_assert(current_user_can($caps->create_posts)&&current_user_can($caps->delete_posts));
    v4_assert(v4_plain($a['title'],960)&&trim($a['title'])!==''&&v4_plain($a['content']??'',128000,true)&&v4_plain($a['excerpt']??'',4000,true));
    $author=get_current_user_id();
    $marker=v4_obj_hash([get_current_blog_id(),$author,$scope,$correlation]);
    v4_assert(!v4_draft_matches($marker),'creation_already_observed');
    $expected=['post_type'=>$type,'post_status'=>'draft','post_author'=>(string)$author,
        'post_title'=>$a['title'],'post_content'=>$a['content']??'','post_excerpt'=>$a['excerpt']??''];
    return v4_new_plan('draft:'.$marker,['value'=>null],$expected,array_keys($a),v4_draft_risk($type),
        ['type'=>$type,'status'=>'draft','undo'=>'trash'])+['marker'=>$marker,'editor_bound'=>$scope!==null?v4_scope_marker($scope,$marker):null];
}
function v4_draft_state($marker){
    $ids=v4_draft_matches($marker);
    v4_assert(count($ids)===1,'draft_not_unique');
    $id=(int)$ids[0];
    clean_post_cache($id);
    $p=get_post($id);
    v4_assert($p&&$p->post_password===''&&(int)$p->post_author===get_current_user_id()&&current_user_can('delete_post',$id)
        &&in_array($p->post_status,['draft','trash'],true)&&(int)EMPTY_TRASH_DAYS>0);
    $value=array_intersect_key((array)$p,array_flip(['post_type','post_status','post_author','post_title','post_content','post_excerpt']));
    $terms=wp_get_object_terms($id,get_object_taxonomies($p->post_type),['fields'=>'tt_ids','orderby'=>'term_id']);
    v4_assert(!is_wp_error($terms));
    return ['id'=>$id,'value'=>$value,'version'=>v4_obj_hash([(array)$p,$terms,get_post_meta($id)])];
}

const V4_SETTINGS=['blogname','blogdescription','posts_per_page','start_of_week','timezone_string'];
function v4_settings_read(){
    v4_assert(current_user_can('manage_options'));
    $settings=[];
    foreach(V4_SETTINGS as $key){
        $value=get_option($key);
        v4_assert(is_scalar($value));
        $settings[$key]=(string)$value;
    }
    return $settings;
}
function v4_settings_plan($a){
    $input=$a['input'];
    v4_assert(is_array($input)&&$input&&!array_diff(array_keys($input),V4_SETTINGS));
    $current=v4_settings_read();
    $next=[];
    foreach($input as $key=>$v){
        if($key==='posts_per_page')v4_assert(is_int($v)&&$v>=1&&$v<=100);
        elseif($key==='start_of_week')v4_assert(is_int($v)&&$v>=0&&$v<=6);
        elseif($key==='timezone_string')v4_assert(is_string($v)&&in_array($v,timezone_identifiers_list(),true));
        else v4_assert(v4_plain($v,$key==='blogname'?480:1200)&&($key!=='blogname'||trim($v)!==''));
        $next[$key]=(string)$v;
        v4_assert((string)sanitize_option($key,$next[$key])===$next[$key]);
        v4_assert((string)sanitize_option($key,$current[$key])===$current[$key],'setting_not_reversible');
    }
    return v4_new_plan('settings:display',['value'=>array_intersect_key($current,$input)],$next,array_keys($input));
}
function v4_design_key(){
    return 'fxv_v4_design_'.hash('sha256',get_stylesheet());
}
function v4_design_rule($selector,$input){
    if(is_string($selector)&&str_contains($selector,':')){
        [$viewport,$plain]=explode(':',$selector,2);
        v4_assert(!str_contains($plain,':')&&in_array($viewport,['mobile','tablet'],true));
        $range=$viewport==='mobile'?'(max-width:767px)':'(min-width:768px) and (max-width:1024px)';
        return '@media '.$range.'{'.v4_design_rule($plain,$input).'}';
    }
    v4_assert(is_string($selector)&&preg_match('/^[.#][a-zA-Z][a-zA-Z0-9_-]{0,62}$/D',$selector)&&is_array($input)&&$input);
    $css=$selector.'{';
    foreach($input as $key=>$v){
        $sizes=['padding_px'=>[0,120],'margin_px'=>[0,120],'font_size_px'=>[10,96],'border_radius_px'=>[0,120],'gap_px'=>[0,120],'border_width_px'=>[0,12]];
        if(isset($sizes[$key])){
            v4_assert(is_int($v)&&$v>=$sizes[$key][0]&&$v<=$sizes[$key][1]);
            $key=substr($key,0,-3);
            $v.='px';
        }elseif($key==='line_height_pct'){
            v4_assert(is_int($v)&&$v>=100&&$v<=240);
            $key='line_height';$v.='%';
        }elseif($key==='font_weight')v4_assert(in_array($v,[300,400,500,600,700,800,900],true));
        elseif($key==='text_align')v4_assert(in_array($v,['right','left','center','justify','start','end'],true));
        else v4_assert(in_array($key,['color','background_color','border_color'],true)&&is_string($v)&&preg_match('/^#[a-fA-F0-9]{6}$/D',$v));
        $css.=str_replace('_','-',$key).':'.$v.';';
    }
    return $css.'}';
}
function v4_css_read(){
    v4_assert(current_user_can('edit_css')&&current_user_can('edit_theme_options'));
    $rules=get_option(v4_design_key(),[]);
    v4_assert(is_array($rules)&&count($rules)<=80);
    foreach($rules as $selector=>$input)v4_design_rule($selector,$input);
    return ['theme'=>get_stylesheet(),'rules'=>$rules];
}
function v4_css_state($a){
    $sheet=v4_css_read();
    $selector=v4_css_selector($a);
    $value=$sheet['rules'][$selector]??null;
    unset($sheet['rules'][$selector]);
    v4_assert(count($sheet['rules'])<80);
    return ['value'=>$value,'guard'=>v4_obj_hash([$sheet,wp_get_theme()->get('Version')])];
}
function v4_css_selector($a){
    $view=$a['viewport']??'all';
    v4_assert(in_array($view,['all','mobile','tablet'],true)&&!str_contains($a['selector'],':'));
    return ($view==='all'?'':$view.':').$a['selector'];
}
add_action('wp_head',function(){
    $rules=get_option(v4_design_key(),[]);
    if(!$rules||!is_array($rules)||count($rules)>80)return;
    $css=$mobile='';
    try{foreach($rules as $selector=>$input){
        if(str_contains($selector,':'))$mobile.=v4_design_rule($selector,$input);
        else $css.=v4_design_rule($selector,$input);
    }}
    catch(\Throwable $e){return;}
    // Only the typed selector, property and value grammar above reaches the page.
    echo '<style id="fixvibe-design-v4">'.$css.$mobile.'</style>';
},101);

function v4_action_plan($name,$args,$correlation=null,$scope=null){
    v4_assert(current_user_can('manage_options'));
    if(function_exists(__NAMESPACE__.'\v4_extra_handles')&&v4_extra_handles($name))return v4_extra_plan($name,$args,$correlation);
    if($name==='editorial_update')return v7_editorial_plan($args);
    if($name==='draft_create')return v4_draft_plan($args,$correlation,$scope);
    if(in_array($name,['draft_revise','draft_publish'],true))return v4_editor_plan($name,$args,$scope);
    if($name==='post_terms_patch')return v4_terms_plan($args);
    if($name==='theme_logo_set')return v4_logo_plan($args);
    if($name==='upload_media')return v4_upload_plan($args,$correlation);
    if(in_array($name,['member_role','role_create','role_patch','role_delete'],true))return v4_identity_plan($name,$args);
    if($name==='settings_patch')return v4_settings_plan($args);
    if(in_array($name,['custom_css_patch','custom_css_remove'],true)){
        $state=v4_css_state($args);
        $clear=$name==='custom_css_remove';
        $values=$clear?$state['value']:$args['input'];
        v4_design_rule($args['selector'],$values);
        $next=$clear?null:array_replace($state['value']??[],$values);
        return v4_new_plan('css:'.get_stylesheet().':'.v4_css_selector($args),$state,$next,array_keys($values));
    }
    return v4_content_plan($name,$args);
}
function v4_action_state($name,$a,$plan){
    v4_assert(current_user_can('manage_options'));
    switch($name){
        case 'editorial_update':return v7_editorial_state($a['id'],$a['input']['image_id']);
        case 'draft_create':return v4_draft_state($plan['marker']);
        case 'draft_revise':case 'draft_publish':return v4_editor_snapshot($a['id'],$plan['editor_scope'],$name==='draft_publish');
        case 'post_terms_patch':return v4_terms_snapshot($a['id']);
        case 'theme_logo_set':return v4_logo_snapshot();
        case 'upload_media':return v4_upload_state($plan);
        case 'member_role':return v4_member_state($a['id']);
        case 'role_create':case 'role_patch':case 'role_delete':return v4_role_state($a['slug']);
        case 'settings_patch':return ['value'=>array_intersect_key(v4_settings_read(),$a['input'])];
        case 'custom_css_patch':case 'custom_css_remove':return v4_css_state($a);
        default:return v4_content_state($name,$a,$plan);
    }
}
function v4_rollback_plan($name,$args,$plan,$result,$after){
    v4_assert(current_user_can('manage_options')&&!empty($plan['rollback'])&&$name!=='operation_rollback');
    if(function_exists(__NAMESPACE__.'\v4_extra_handles')&&v4_extra_handles($name))return v4_extra_rollback_plan($name,$args,$plan,$result,$after);
    $fresh=v4_action_state($name,$args,$plan);
    v4_assert(v4_obj_hash($fresh)===v4_obj_hash($after),'restore_conflict');
    if($name==='upload_media')v4_upload_orphan($fresh['id'],$plan);
    if($name==='theme_logo_set')v4_logo_validate_target($plan['before']['value'],$plan['before']['version']);
    if($name==='post_terms_patch')v4_check_term_signature($plan['before']['value'],$plan['before']['version']);
    $expected=$plan['before']['value'];
    if($name==='draft_create'){
        v4_assert($fresh['value']['post_status']==='draft');
        $expected=array_replace($fresh['value'],['post_status'=>'trash']);
    }
    $reverse=v4_new_plan($plan['target'],$fresh,$expected,$plan['preview']['changed_fields'],'R3',['restore'=>$name]);
    $reverse['rollback']=false;
    if(isset($plan['expected_version']))$reverse['expected_version']=$plan['before']['version'];
    if($name==='upload_media')$args=[];
    $reverse['restore']=['name'=>$name,'args'=>$args,'plan'=>array_intersect_key($plan,array_flip(['marker','keys','provider','media_dir','media_file','editor_scope','initial_dates']))];
    return $reverse;
}
function v4_action_apply($name,$args,$plan){
    v4_assert(current_user_can('manage_options'));
    if(function_exists(__NAMESPACE__.'\v4_extra_handles')&&v4_extra_handles($plan['extra_original']??$name))return v4_extra_apply($name,$args,$plan);
    $undo=$name==='operation_rollback';
    $source=$plan;
    if($undo){
        ['name'=>$name,'args'=>$args,'plan'=>$source]=$plan['restore'];
    }
    $next=$plan['expected'];
    if($name==='editorial_update')return v7_editorial_apply($args,$plan);
    if($name==='upload_media'&&!$undo)return v4_upload_insert($plan);
    if($name==='draft_create'&&!$undo){
        $caps=get_post_type_object($next['post_type'])->cap;
        v4_assert(current_user_can($caps->create_posts)&&current_user_can($caps->delete_posts)
            &&($plan['risk']!=='R1'||v4_draft_risk($next['post_type'])==='R1')&&!v4_draft_matches($plan['marker']));
        $meta=['_fxv_v4_marker'=>$plan['marker']];
        if(isset($plan['editor_bound']))$meta['_fxv_v4_editor']=$plan['editor_bound'];
        $id=checked(wp_insert_post(wp_slash($next+['meta_input'=>$meta]),true));
        v4_assert($id>0);
        return ['id'=>$id];
    }
    $fresh=v4_action_state($name,$args,$source);
    v4_assert(v4_obj_hash($fresh)===v4_obj_hash($plan['before']),'target_changed');
    switch($name){
        case 'draft_revise':case 'draft_publish':return v4_editor_apply($name,$args,$next,$source,$undo);
        case 'post_terms_patch':
            v4_check_term_signature($next,$plan['expected_version']);
            return v4_terms_apply($args,$next);
        case 'theme_logo_set':
            v4_logo_validate_target($next,$plan['expected_version']);
            return v4_logo_apply($next);
        case 'upload_media':
            v4_upload_orphan($fresh['id'],$source);
            v4_assert((bool)wp_delete_attachment($fresh['id'],true),'attachment_not_removed');
            return ['id'=>$fresh['id']];
        case 'draft_create':
            v4_assert((bool)wp_trash_post($fresh['id']));
            return ['id'=>$fresh['id']];
        case 'member_role':case 'role_create':case 'role_patch':case 'role_delete':
            return v4_identity_apply($name,$args,$next);
        case 'settings_patch':
            foreach($next as $key=>$value){
                v4_assert(in_array($key,V4_SETTINGS,true));
                if($fresh['value'][$key]!==$value)v4_assert(update_option($key,$value),'setting_not_saved');
            }
            return [];
        case 'custom_css_patch':case 'custom_css_remove':
            $rules=v4_css_read()['rules'];
            $selector=v4_css_selector($args);
            if($next===null)unset($rules[$selector]);
            else{
                v4_design_rule($args['selector'],$next);
                $rules[$selector]=$next;
            }
            if($rules)update_option(v4_design_key(),$rules,false);
            else delete_option(v4_design_key());
            return [];
        default:return v4_content_apply($name,$args,$next,$source,$undo);
    }
}
function v4_action_verify($name,$args,$plan,$result=[]){
    v4_assert(current_user_can('manage_options'));
    if(function_exists(__NAMESPACE__.'\v4_extra_handles')&&v4_extra_handles($plan['extra_original']??$name))return v4_extra_verify($name,$args,$plan,$result);
    $source=$plan;
    if($name==='operation_rollback')['name'=>$name,'args'=>$args,'plan'=>$source]=$plan['restore'];
    $after=v4_action_state($name,$args,$source);
    v4_assert(v4_obj_hash($after['value'])===v4_obj_hash($plan['expected']),'verification_failed');
    if(isset($plan['before']['guard']))v4_assert($plan['before']['guard']===$after['guard'],'dependency_changed');
    if(isset($plan['expected_version']))v4_assert($after['version']===$plan['expected_version'],'dependency_changed');
    $receipt=['sha256'=>v4_obj_hash($after),'changed_fields'=>$plan['preview']['changed_fields']];
    if(isset($args['id']))$receipt['id']=$args['id'];
    if($name==='draft_create'){
        v4_assert(!isset($result['id'])||$result['id']===$after['id']);
        if(isset($plan['editor_bound']))v4_assert(get_post_meta($after['id'],'_fxv_v4_editor',true)===$plan['editor_bound'],'draft_binding_lost');
        $receipt['id']=$after['id'];
        $receipt['status']=$after['value']['post_status'];
    }
    if($name==='member_role')$receipt['role']=$after['value'];
    if($name==='draft_publish'&&$after['value']['status']==='draft'){
        $draft=get_post($args['id']);
        foreach($source['initial_dates'] as $field=>$value)v4_assert($draft->$field===$value,'draft_date_or_slug_changed');
    }
    if(in_array($name,['draft_revise','draft_publish'],true))$receipt['status']=$after['value']['status'];
    if($name==='upload_media'&&$after['value']!==null){
        $receipt['id']=$after['id'];
        $receipt['sha256']=$after['value']['sha256'];
    }
    if($name==='comment_moderate')$receipt['status']=$after['value'];
    return compact('after','receipt');
}
