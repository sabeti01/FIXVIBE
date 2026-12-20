<?php
namespace Fixvibe;
defined('ABSPATH')||exit;
function media_digest($id){
    return hash('sha256',serialize([$id,get_post_field('post_modified_gmt',$id,'raw'),get_post_meta($id,'_wp_attached_file',true),wp_get_attachment_metadata($id),
        get_post_field('post_title',$id,'raw'),get_post_field('post_excerpt',$id,'raw'),get_post_meta($id,'_wp_attachment_image_alt',true)]));
}
function managed_redirect_path($path){
    return is_string($path)&&strlen($path)<=1000&&preg_match('~^/(?:[\p{L}\p{N}_-]+/)*[\p{L}\p{N}_-]+/?$~uD',$path)&&!preg_match('~^/(wp-|(?:api|feed|wc-api)(?:/|$))~i',$path);
}
function redirect_rule($value){
    // Legacy maps and new 302 entries use path strings, no in-place bulk migration.
    if(is_string($value))$value=['target'=>$value,'status'=>302];
    $target=$value['target']??null;$status=$value['status']??null;
    if($status===410?$target==='':in_array($status,[301,302,307,308],true)&&managed_redirect_path($target))return compact('target','status');
    return null;
}
function redirect_op($n,$a){
    if(!current_user_can('manage_options'))throw new \Exception('Administrator required');
    $map=get_option('fxv_redirects',[]);
    $sha256=record_check($map,$a);
    $input=$a['input']??[];
    if($n==='redirect_list'){
        $query=$a['query']??'';
        $offset=$input['offset']??0;$limit=$input['limit']??20;
        if(array_diff_key($input,['offset'=>true,'limit'=>true])||!is_int($offset)||$offset<0||!is_int($limit)||$limit<1||$limit>50)throw new \Exception('Invalid redirect page');
        $matching=array_filter($map,fn($to,$from)=>$query===''||str_contains($from,$query),ARRAY_FILTER_USE_BOTH);
        $rules=[];$statuses=[];
        foreach(array_slice($matching,$offset,$limit,true) as $from=>$stored){
            $rule=redirect_rule($stored);
            $rules[$from]=$rule['target']??null;
            $statuses[$from]=$rule['status']??null;
        }
        return ['sha256'=>$sha256,'count'=>count($map),'rules'=>$rules,'statuses'=>$statuses,'next'=>$offset+$limit<count($matching)?$offset+$limit:null];
    }
    $from=$a['path'];$to=$a['target'];
    if(array_diff_key($input,['status'=>true])||!managed_redirect_path($from))throw new \Exception('Only same-site public paths are supported');
    $delete=$to===''&&!array_key_exists('status',$input);
    $status=array_key_exists('status',$input)?$input['status']:302;
    $old=redirect_rule($map[$from]??null);
    unset($map[$from]);
    if(!$delete){
        if(!redirect_rule(['status'=>$status,'target'=>$to]))throw new \Exception('Use local targets for 301, 302, 307 and 308, or an empty target for 410');
        if(count($map)>=300)throw new \Exception('Redirect limit reached');
        $map[$from]=$status===302?$to:['target'=>$to,'status'=>$status];
        $sources=array_fill_keys(array_map('untrailingslashit',array_keys($map)),true);
        foreach($map as $value){
            $rule=redirect_rule($value);
            if(!$rule)throw new \Exception('Invalid stored redirect. Inspect the map before changing it.');
            if(isset($sources[untrailingslashit($rule['target'])]))throw new \Exception('Redirect chains and loops are not allowed');
        }
    }
    update_option('fxv_redirects',$map,false);
    if($map!==get_option('fxv_redirects',[]))throw new \Exception('Unable to persist redirect');
    return ['before'=>$old['target']??null,'before_status'=>$old['status']??null,'after'=>$to,'status'=>$delete?null:$status,'sha256'=>record_check($map,[])];
}
add_action('template_redirect',function(){
    if(is_admin()||is_preview()||is_customize_preview()||!empty($_SERVER['QUERY_STRING'])||!in_array($_SERVER['REQUEST_METHOD']??'',['GET','HEAD'],true))return;
    $from=rawurldecode(wp_parse_url($_SERVER['REQUEST_URI']??'',PHP_URL_PATH)??'');
    if(!managed_redirect_path($from))return;
    $rule=redirect_rule(get_option('fxv_redirects',[])[$from]??null);
    if(!$rule)return;
    if($rule['status']===410){
        status_header(410);
        nocache_headers();
        if($_SERVER['REQUEST_METHOD']==='HEAD')exit;
        wp_die(esc_html__('Gone'),'',['response'=>410]);
    }
    if(wp_safe_redirect($rule['target'],$rule['status'],'FIXVIBE'))exit;
},8);
function translation_op($a){
    if(!function_exists('pll_get_post_language')||!function_exists('pll_save_post_translations'))throw new \Exception('Polylang required');
    $current=seo_op('seo_read',$a);
    $links=$a['input'];
    if(count($links)<2||!in_array($a['id'],$links,true))throw new \Exception('Include source and destination language IDs');
    foreach($links as $lang=>$id){
        if(!is_int($id)||$id<1||!current_user_can('edit_post',$id)||pll_get_post_language($id)!==$lang||get_post_type($id)!==get_post_type($a['id']))throw new \Exception('Expected an editable post with matching locale and type');
        if(array_diff_assoc(pll_get_post_translations($id),$links))throw new \Exception('Do not replace an existing translation');
    }
    pll_save_post_translations($links);
    $next=pll_get_post_translations($a['id']);
    if(array_diff_assoc($links,$next))throw new \Exception('Translation verification failed');
    return ['previous'=>$current['translations'],'translations'=>$next];
}
function publishing($n,$a){
    if(str_starts_with($n,'redirect_'))return redirect_op($n,$a);
    if($n==='translation_link')return translation_op($a);
    $id=$a['id'];
    if(!current_user_can('upload_files')||!current_user_can('edit_post',$id)||!wp_attachment_is_image($id)||media_digest($id)!==$a['sha256'])throw new \Exception('Missing, stale or inaccessible image');
    if($n==='media_attach'){
        $post=$a['input']['post_id']??null;
        $previous=$a['input']['previous_id']??null;
        if(!is_int($post)||!current_user_can('edit_post',$post)||!post_type_supports(get_post_type($post),'thumbnail')||get_post_thumbnail_id($post)!==$previous)throw new \Exception('Post thumbnail unavailable or changed');
        if(!wp_get_attachment_image($id,'thumbnail')||!set_post_thumbnail($post,$id)||get_post_thumbnail_id($post)!==$id)throw new \Exception('Thumbnail not updated');
        return compact('post','id','previous');
    }
    require_once ABSPATH.'wp-admin/includes/admin.php';
    $src=realpath(get_attached_file($id,true)?:'');
    $uploads=realpath(wp_get_upload_dir()['basedir']);
    if(!$src||!$uploads||!str_starts_with($src,$uploads.DIRECTORY_SEPARATOR)||!is_file($src)||!wp_image_editor_supports(['mime_type'=>'image/webp']))throw new \Exception('Local source and WebP support required');
    if(!in_array(wp_get_image_mime($src),['image/jpeg','image/png'],true))throw new \Exception('JPEG or PNG input required');
    $editor=checked(wp_get_image_editor($src));
    $size=$editor->get_size();
    if(max($size)>2560)checked($editor->resize(2560,2560,false));
    checked($editor->set_quality(82));
    $dir=wp_upload_dir();
    if($dir['error'])throw new \Exception('Upload directory not writable');
    $dest=$dir['path'].'/'.wp_unique_filename($dir['path'],pathinfo($src,PATHINFO_FILENAME).'-optimized.webp');
    $result=checked($editor->save($dest,'image/webp'));
    if(!is_file($dest)||wp_get_image_mime($dest)!=='image/webp')throw new \Exception('WebP conversion failed');
    $new=wp_insert_attachment(['post_mime_type'=>'image/webp','post_title'=>get_the_title($id),'post_status'=>'inherit','post_excerpt'=>get_post_field('post_excerpt',$id,'raw')],$dest,0,true);
    if(is_wp_error($new)){wp_delete_file($dest);checked($new);}
    update_post_meta($new,'_fxv_original_id',$id);
    foreach(['_wp_attachment_image_alt','_fxv_source'] as $field)if(metadata_exists('post',$id,$field))update_post_meta($new,$field,get_post_meta($id,$field,true));
    wp_update_attachment_metadata($new,wp_generate_attachment_metadata($new,$dest));
    return ['id'=>$new,'original'=>$id,'bytes'=>filesize($dest),'original_bytes'=>filesize($src)];
}
