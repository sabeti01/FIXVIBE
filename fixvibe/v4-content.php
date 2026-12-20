<?php
namespace Fixvibe;
defined('ABSPATH') || exit;

// Operations return a bounded preimage for the encrypted ledger. Nothing in
// this file is directly callable from REST, and no dynamic functions execute.
function v4_comment_snapshot($id){
    v4_assert(is_int($id)&&$id>0&&current_user_can('moderate_comments'));
    clean_comment_cache($id);
    $item=get_comment($id);
    v4_assert($item&&$item->comment_type==='comment'&&in_array($item->comment_approved,['0','1'],true)
        &&current_user_can('edit_comment',$id),'comment_unavailable');
    $post=(int)$item->comment_post_ID;
    central_post($post);
    // Exclude private notes and reviews, replies and threads with children.
    // Keep author data and unpublished text out of both the receipt and snapshot.
    v4_assert(!(int)$item->comment_parent&&!get_comments(['parent'=>$id,'number'=>1,'fields'=>'ids','status'=>'all']),'comment_thread');
    $bound=[$id,$post,$item->comment_date_gmt,$item->comment_content,$item->comment_author,$item->user_id];
    $guard=hash_hmac('sha256',wp_json_encode($bound,JSON_THROW_ON_ERROR),wp_salt('nonce'));
    return ['post_id'=>$post,'value'=>$item->comment_approved==='1'?'approved':'unapproved','guard'=>$guard];
}
function v4_comment_read($id){
    $state=v4_comment_snapshot($id);
    return ['id'=>$id,'post_id'=>$state['post_id'],'status'=>$state['value'],'sha256'=>v4_obj_hash($state)];
}
function v4_comment_apply($id,$next){
    v4_assert(in_array($next,['approved','unapproved'],true));
    $quiet=static fn($enabled,$target)=>(int)$target===$id?false:$enabled;
    add_filter('notify_post_author',$quiet,PHP_INT_MAX,2);
    try{
        v4_assert(checked(wp_set_comment_status($id,$next==='approved'?'approve':'hold',true))===true);
    }finally{
        remove_filter('notify_post_author',$quiet,PHP_INT_MAX);
    }
    return ['id'=>$id];
}
// The rollback depends on the translation group API from Polylang 3.9.
// Never merge, detach or replace an existing translation group.
function v4_polylang_ready(){
    return defined('POLYLANG_VERSION')&&preg_match('/^3\.9\.\d+$/D',POLYLANG_VERSION)&&!defined('ICL_SITEPRESS_VERSION')
        &&function_exists('pll_get_post_language')&&function_exists('pll_get_post_translations')
        &&function_exists('pll_save_post_translations')&&function_exists('PLL')&&taxonomy_exists('post_translations')
        &&is_callable([PLL()->model->post,'get_raw_translations'])&&is_callable([PLL()->model->post,'delete_translation'])
        &&empty(get_option('polylang',[])['sync']);
}
function v4_translation_snapshot($a){
    v4_assert(v4_polylang_ready()&&$a['id']!==$a['other_id'],'translation_unavailable');
    $ids=[$a['id'],$a['other_id']];
    sort($ids,SORT_NUMERIC);
    $languages=$terms=$raw=$checks=[];
    foreach($ids as $id){
        clean_post_cache($id);
        central_post($id);
        $post=get_post($id);
        $lang=pll_get_post_language($id);
        v4_assert($post->post_type==='post'&&is_string($lang)&&preg_match('/^[a-z][a-z0-9_-]{0,20}$/D',$lang)
            &&!isset($languages[$lang]),'distinct_languages_required');
        $languages[$lang]=$id;
        $terms[$id]=wp_get_object_terms($id,'post_translations',['fields'=>'ids']);
        v4_assert(!is_wp_error($terms[$id])&&count($terms[$id])<=1,'translation_conflict');
        $raw[$id]=PLL()->model->post->get_raw_translations($id);
        $checks[]=[$id,$lang,$post->post_modified_gmt,$post->post_title,$post->post_content,$post->post_excerpt,$post->post_name];
    }
    $linked=!empty($terms[$ids[0]]);
    $value=$linked?$languages:[];
    foreach($ids as $id){
        v4_assert($terms[$id]===$terms[$ids[0]]&&v4_obj_hash($raw[$id])===v4_obj_hash($value),'translation_conflict');
        $expected=$linked?$languages:[pll_get_post_language($id)=>$id];
        v4_assert(v4_obj_hash(pll_get_post_translations($id))===v4_obj_hash($expected),'translation_conflict');
    }
    $group=0;
    if($linked){
        $group=(int)$terms[$ids[0]][0];
        $members=get_objects_in_term($group,'post_translations');
        v4_assert(!is_wp_error($members)&&array_map('intval',$members)===$ids&&!get_term_meta($group),'translation_conflict');
    }
    return ['value'=>$value,'group'=>$group,'languages'=>$languages,'guard'=>v4_obj_hash([POLYLANG_VERSION,$checks])];
}
function v4_translation_plan($a){
    $state=v4_translation_snapshot($a);
    v4_assert(!$state['group'],'translation_conflict');
    foreach(['','other_'] as $prefix){
        $read=seo_op('seo_read',['id'=>$a[$prefix.'id']]);
        v4_assert(hash_equals($read['sha256'],$a[$prefix.'sha256']),'translation_changed');
    }
    return v4_new_plan('translation:'.implode(':',array_values($state['languages'])),$state,$state['languages'],['translations']);
}
function v4_translation_apply($a,$next,$undo){
    if($undo){
        // The freshly compared snapshot above proved that this private group
        // contains exactly these two posts and no other data.
        foreach([$a['id'],$a['other_id']] as $id)PLL()->model->post->delete_translation($id);
    }else{
        v4_assert(v4_obj_hash(pll_save_post_translations($next))===v4_obj_hash($next),'translation_not_saved');
    }
    return ['id'=>$a['id'],'other_id'=>$a['other_id']];
}
function v4_document_state($id){
    clean_post_cache($id);
    central_post($id);
    $p=get_post($id);
    v4_assert(wp_revisions_enabled($p)&&strlen($p->post_content)<=240000&&!get_post_meta($id,'_elementor_edit_mode',true));
    $guard=v4_obj_hash([$p->post_type,$p->post_author,$p->post_title,$p->post_excerpt,$p->post_parent,$p->post_name]);
    return ['value'=>$p->post_content,'guard'=>$guard,'version'=>$p->post_modified_gmt];
}
function v4_visible_span($source,$before,$after){
    $position=strpos($source,$before);
    v4_assert($position!==false&&strpos($source,$before,$position+1)===false,'non_unique_fragment');
    $prefix=substr($source,0,$position);
    v4_assert(strrpos(']'.$prefix,'[')<=strrpos(']'.$prefix,']'));
    v4_assert(method_exists('WP_HTML_Tag_Processor','next_token')&&!preg_match('~<(script|style|template|textarea|svg)\b~i',$source));
    $mark='fxv'.bin2hex(random_bytes(16));
    $scanner=new \WP_HTML_Tag_Processor(substr_replace($source,$mark,$position,strlen($before)));
    while($scanner->next_token()){
        if($scanner->get_token_type()==='#text'&&str_contains($scanner->get_modifiable_text(),$mark))
            return substr_replace($source,esc_html($after),$position,strlen($before));
    }
    throw new \RuntimeException('visible_text_required');
}
function v4_block_span($src,$a){
    v4_assert(preg_match('/^\d+(?:\.\d+){0,15}$/D',$a['path']));
    $blocks=parse_blocks($src);
    v4_assert(serialize_blocks($blocks)===$src,'non_roundtrippable_blocks');
    $list=&$blocks;
    foreach(explode('.',$a['path']) as $index){
        v4_assert(isset($list[(int)$index]));
        $block=&$list[(int)$index];
        $list=&$block['innerBlocks'];
    }
    v4_assert(in_array($block['blockName'],['core/paragraph','core/heading','core/list-item','core/quote','core/table','core/verse','core/button'],true));
    $hits=0;
    foreach($block['innerContent'] as &$text){
        if(!is_string($text)||!str_contains($text,$a['before']))continue;
        v4_assert(!str_contains($text,'['));
        $text=v4_visible_span($text,$a['before'],$a['after']);
        $hits++;
    }
    v4_assert($hits===1,'non_unique_block_text');
    return serialize_blocks($blocks);
}
function v4_redirect_state($a){
    $map=get_option('fxv_redirects',[]);
    $path=$a['path'];
    v4_assert(managed_redirect_path($path)&&is_array($map));
    $value=$map[$path]??null;
    unset($map[$path]);
    return ['value'=>$value,'guard'=>v4_obj_hash($map)];
}
function v4_redirect_plan($a){
    $state=v4_redirect_state($a);
    $map=get_option('fxv_redirects',[]);
    record_check($map,$a);
    $next=null;
    $path=$a['path'];
    unset($map[$path]);
    v4_assert(!array_diff(array_keys($a['input']??[]),['status']));
    if($a['target']!==''||isset($a['input']['status'])){
        $status=$a['input']['status']??302;
        $rule=redirect_rule(['status'=>$status,'target'=>$a['target']]);
        v4_assert($rule&&count($map)<300);
        $next=$status===302?$a['target']:$rule;
        $map[$path]=$next;
    }
    $sources=array_map('untrailingslashit',array_keys($map));
    v4_assert(count(array_unique($sources))===count($sources));
    foreach($map as $value){
        $dest=redirect_rule($value);
        v4_assert($dest&&!in_array(untrailingslashit($dest['target']),$sources,true),'redirect_chain');
    }
    return v4_new_plan('redirect:'.hash('sha256',$path),$state,$next,['target','status']);
}
function v4_seo_state($a,$plan){
    $id=$a['id'];
    clean_post_cache($id);
    central_post($id,true);
    $provider=$plan['provider'];
    $seo=seo_op('seo_read',['id'=>$id]);
    v4_assert($seo['provider']===$provider&&in_array($provider,['rank_math','yoast'],true),'provider_changed');
    $meta=seo_keys($provider);
    $values=[];
    foreach($plan['keys'] as $field){
        v4_assert(isset($meta[$field]));
        $key=$meta[$field];
        if($provider==='rank_math'&&is_callable(['RankMath\Rest\Rest_Helper','can_edit_meta_key']))
            v4_assert(\RankMath\Rest\Rest_Helper::can_edit_meta_key($key));
        $stored=get_post_meta($id,$key,false);
        v4_assert(count($stored)<=1,'duplicate_metadata');
        $values[$field]=$stored[0]??null;
        $value=$values[$field];
        v4_assert($value===null||is_string($value)||($field==='robots'&&is_array($value)&&!array_filter($value,fn($s)=>!is_string($s))));
    }
    $version=$provider==='yoast'?WPSEO_VERSION:RANK_MATH_VERSION;
    return ['value'=>$values,'version'=>$seo['sha256'],'guard'=>v4_obj_hash([$version,$seo['lang'],$seo['translations'],
        get_post_field('post_modified_gmt',$id,'raw'),get_post_field('post_content',$id,'raw')])];
}
function v4_seo_plan($a){
    $id=$a['id'];
    central_post($id,true);
    $seo=seo_op('seo_read',$a);
    $provider=$seo['provider'];
    $meta=seo_keys($provider);
    v4_assert($meta&&$a['input']&&!array_diff_key($a['input'],$seo['fields']));
    $raw=array_map(fn($key)=>get_post_meta($id,$key,true),$meta);
    $next=seo_prepare($provider,$raw,$a['input']);
    $scope=['keys'=>array_keys($next),'provider'=>$provider];
    $state=v4_seo_state($a,$scope);
    return v4_new_plan('seo:'.$id,$state,$next,array_keys($a['input']),'R2',['provider'=>$provider])+ $scope;
}
// A metadata digest cannot detect a file replaced in place. Bind plans to
// bounded local originals, and never turn an attachment URL into a fetch.
function v4_media_binary($id){
    v4_assert(central_image($id)&&current_user_can('edit_post',$id),'image_unavailable');
    $path=get_attached_file($id,true);
    $uploads=wp_upload_dir(null,false,true);
    v4_assert(is_string($path)&&$path!==''&&!wp_is_stream($path)&&!$uploads['error'],'local_image_required');
    $base=realpath($uploads['basedir']);
    $real=realpath($path);
    v4_assert($real&&$base&&!is_link($path)&&str_starts_with(wp_normalize_path($real),trailingslashit(wp_normalize_path($base))),'local_image_required');
    clearstatcache(true,$real);
    v4_assert(is_file($real)&&is_readable($real)&&filesize($real)>0&&filesize($real)<=12*1024*1024
        &&wp_get_image_mime($real)===get_post_mime_type($id),'bounded_raster_required');
    $hash=hash_file('sha256',$real);
    v4_assert(is_string($hash),'image_hash_unavailable');
    return $hash;
}
function v4_media_state($name,$a){
    $id=$a['id'];
    clean_post_cache($id);
    v4_assert(current_user_can('upload_files')&&current_user_can('edit_post',$id)&&central_image($id));
    $image=get_post($id);
    $guard=[$image->post_parent,get_post_meta($id,'_wp_attached_file',true),wp_get_attachment_metadata($id),v4_media_binary($id)];
    if(in_array($name,['media_attach','media_detach'],true)){
        $post=$a['input']['post_id'];
        clean_post_cache($post);
        central_post($post);
        v4_assert(post_type_supports(get_post_type($post),'thumbnail'));
        $current=get_post_thumbnail_id($post);
        $stored=get_post_meta($post,'_thumbnail_id',false);
        v4_assert(count($stored)<=1&&(int)($stored[0]??0)===$current,'thumbnail_conflict');
        if($current)v4_assert(central_image($current)&&current_user_can('edit_post',$current));
        $previous=$a['input']['previous_id']??0;
        if($previous)$guard[]=[v4_media_binary($previous),media_digest($previous)];
        $guard[]=media_digest($id);
        $guard[]=get_post_field('post_modified_gmt',$post,'raw');
        $value=$current;
    }else{
        $alt=get_post_meta($id,'_wp_attachment_image_alt',false);
        v4_assert(count($alt)<=1&&is_string($alt[0]??''));
        $value=['alt'=>$alt[0]??null,'caption'=>$image->post_excerpt,'title'=>$image->post_title];
    }
    return ['value'=>$value,'guard'=>v4_obj_hash($guard),'version'=>media_digest($id)];
}
function v4_media_plan($name,$a){
    $state=v4_media_state($name,$a);
    v4_assert($state['version']===$a['sha256'],'image_changed');
    $input=$a['input'];
    if($name==='media_detach'){
        v4_assert(array_keys($input)===['post_id']&&$state['value']===$a['id']&&wp_get_attachment_image($a['id'],'thumbnail'),'thumbnail_changed');
        return v4_new_plan('thumbnail:'.$input['post_id'],$state,0,['thumbnail']);
    }
    if($name==='media_attach'){
        v4_assert(!array_diff(array_keys($input),['post_id','previous_id'])&&$state['value']===$input['previous_id'],'thumbnail_changed');
        return v4_new_plan('thumbnail:'.$input['post_id'],$state,$a['id'],['thumbnail']);
    }
    v4_assert($input&&!array_diff_key($input,$state['value']));
    foreach($input as $key=>$v){
        v4_assert(v4_plain($v,2000)&&sanitize_text_field($v)===$v);
        if($key==='title')v4_assert(trim($v)!=='');
    }
    return v4_new_plan('media:'.$a['id'],$state,array_replace($state['value'],$input),array_keys($input));
}

function v4_element_state($id){
    clean_post_cache($id);
    central_post($id);
    $doc=elementor_operation('elementor_read',['id'=>$id]);
    $page=\Elementor\Plugin::$instance->documents->get($id);
    v4_assert($page&&$page->is_editable_by_current_user()&&strlen(get_post_meta($id,'_elementor_data',true))<=360000);
    // Preserve enough depth for the enclosing encrypted receipt and restore plan.
    json_encode($doc['elements'],JSON_THROW_ON_ERROR,48);
    $guard=[ELEMENTOR_VERSION,get_post_meta($id,'_elementor_version',true),get_post_meta($id,'_elementor_page_settings',true)];
    return ['value'=>$doc['elements'],'version'=>$doc['sha256'],'guard'=>v4_obj_hash($guard),
        'content'=>v4_obj_hash(get_post_field('post_content',$id,'raw'))];
}
function v4_element_plan($a){
    $id=$a['id'];
    $state=v4_element_state($id);
    central_element_patch($a);
    $next=$state['value'];
    $hits=0;
    $walk=function(&$nodes,$depth)use(&$walk,&$hits,$a){
        v4_assert(is_array($nodes)&&$depth<48);
        foreach($nodes as &$node){
            v4_assert(is_array($node)&&is_string($node['id']??null)&&is_array($node['settings']??[]));
            if($node['id']===$a['element']){
                $hits++;
                v4_assert(central_widget($node)&&empty($node['settings']['__dynamic__'])&&empty($node['settings']['__globals__']));
                $patch=$a['input'];
                if(isset($patch['link'])){
                    $url=$patch['link']['url'];
                    v4_assert($url===''||managed_redirect_path($url)||preg_match('/^#[a-zA-Z0-9_-]+$/D',$url));
                    $patch['link']=array_replace($node['settings']['link']??[],$patch['link']);
                }
                $node['settings']=array_replace($node['settings']??[],$patch);
            }
            if(!empty($node['elements']))$walk($node['elements'],$depth+1);
        }
    };
    $walk($next,0);
    v4_assert($hits===1,'non_unique_widget');
    return v4_new_plan('elementor:'.$id.':'.$a['element'],$state,$next,array_keys($a['input']));
}
function v4_content_plan($name,$a){
    switch($name){
        case 'translation_link':return v4_translation_plan($a);
        case 'comment_moderate':
            $state=v4_comment_snapshot($a['id']);
            v4_assert(v4_obj_hash($state)===$a['sha256']&&in_array($a['status'],['approved','unapproved'],true),'comment_changed');
            return v4_new_plan('comment:'.$a['id'],$state,$a['status'],['status'],'R2',['post_id'=>$state['post_id']]);
        case 'text_edit':case 'block_edit':case 'link_edit':
            $state=v4_document_state($a['id']);
            $src=$state['value'];
            v4_assert(hash('sha256',$src)===$a['sha256'],'document_changed');
            if($name==='link_edit')$next=internal_link_source($a);
            else{
                check_plain_edit($a);
                $next=$name==='text_edit'?v4_visible_span($src,$a['before'],$a['after']):v4_block_span($src,$a);
            }
            v4_assert(strlen($next)<=240000);
            return v4_new_plan('post:'.$a['id'],$state,$next,['post_content']);
        case 'media_attach':case 'media_detach':case 'media_edit':return v4_media_plan($name,$a);
        case 'redirect_save':return v4_redirect_plan($a);
        case 'seo_edit':return v4_seo_plan($a);
        case 'elementor_edit':return v4_element_plan($a);
        default:throw new \RuntimeException('unsupported_action');
    }
}
function v4_content_state($name,$a,$plan){
    return match($name){
        'translation_link'=>v4_translation_snapshot($a),
        'comment_moderate'=>v4_comment_snapshot($a['id']),
        'text_edit','block_edit','link_edit'=>v4_document_state($a['id']),
        'media_attach','media_detach','media_edit'=>v4_media_state($name,$a),
        'redirect_save'=>v4_redirect_state($a),
        'seo_edit'=>v4_seo_state($a,$plan),
        'elementor_edit'=>v4_element_state($a['id']),
        default=>throw new \RuntimeException('unsupported_action')
    };
}
function v4_content_apply($name,$a,$next,$plan,$undo){
    $id=$a['id']??0;
    switch($name){
        case 'translation_link':return v4_translation_apply($a,$next,$undo);
        case 'comment_moderate':return v4_comment_apply($id,$next);
        case 'text_edit':case 'block_edit':case 'link_edit':
            $revision=checked(_wp_put_post_revision(get_post($id)));
            v4_assert($revision,'revision_unavailable');
            checked(wp_update_post(wp_slash(['ID'=>$id,'post_content'=>$next]),true));
            return compact('id','revision');
        case 'elementor_edit':
            $plugin=\Elementor\Plugin::$instance;
            $page=$plugin->documents->get($id);
            v4_assert($page&&$page->is_editable_by_current_user()&&checked($page->save(['elements'=>$next])));
            $plugin->files_manager->clear_cache();
            return compact('id');
        case 'media_edit':
            $fields=['ID'=>$id];
            if(array_key_exists('title',$a['input']))$fields['post_title']=$next['title'];
            if(array_key_exists('caption',$a['input']))$fields['post_excerpt']=$next['caption'];
            if(count($fields)>1)checked(wp_update_post(wp_slash($fields),true));
            if(array_key_exists('alt',$a['input']))seo_store_value($id,'_wp_attachment_image_alt',$next['alt']);
            return compact('id');
        case 'media_attach':case 'media_detach':
            $post=$a['input']['post_id'];
            if($next){
                v4_assert(central_image($next)&&current_user_can('edit_post',$next)&&wp_get_attachment_image($next,'thumbnail'));
                v4_assert((bool)set_post_thumbnail($post,$next));
            }else v4_assert(delete_post_thumbnail($post));
            return ['id'=>$id,'post'=>$post];
        case 'seo_edit':
            if(!$undo)seo_op('seo_edit',$a);
            else{
                $meta=seo_keys($plan['provider']);
                foreach($next as $field=>$value)seo_store_value($id,$meta[$field],$value);
                clean_post_cache($id);
                if($plan['provider']==='rank_math')do_action('rank_math/sitemap/invalidate_object_type','post',$id);
            }
            return compact('id');
        case 'redirect_save':
            $rule=redirect_rule($next);
            v4_assert($next===null||$rule);
            $payload=['target'=>$rule['target']??'','path'=>$a['path'],'input'=>$rule?['status'=>$rule['status']]:[],
                'sha256'=>record_check(get_option('fxv_redirects',[]),[])];
            redirect_op('redirect_save',$payload);
            return [];
        default:throw new \RuntimeException('unsupported_action');
    }
}

// A new image gets a generated path and is published only on local approval.
// Keep the original and the private preview inside the encrypted operation.
function v4_upload_ready(){
    if(is_multisite()||!in_array('image/png',get_allowed_mime_types(),true))return false;
    foreach(['imagecreatefromstring','imagepng','getimagesizefromstring','imagecreatetruecolor','imagealphablending',
        'imagesavealpha','imagecopy','imagesx','imagesy','getimagesize'] as $required)if(!function_exists($required))return false;
    return true;
}
function v4_upload_preview($p){
    $encoded=$p['png']??'';
    if(!$encoded||strlen($encoded)>218456||hash('sha256',(string)base64_decode($encoded,true))!==($p['expected']['sha256']??null))return '';
    return '<img alt="پیش‌نمایش تصویر پیش از بارگذاری" style="max-width:100%;max-height:260px" src="data:image/png;base64,'.esc_attr($encoded).'">';
}
function v4_upload_plan($a,$correlation){
    v4_assert(v4_upload_ready()&&current_user_can('upload_files')&&current_user_can('delete_posts')&&v4_uuid_ok($correlation));
    $max=min(163840,wp_max_upload_size());
    $alt=$a['alt']??'';
    v4_assert(!array_diff(array_keys($a),['sha256','base64','alt'])&&v4_plain($alt,960)&&sanitize_text_field($alt)===$alt&&strlen($a['base64'])<=218456);
    $raw=base64_decode($a['base64'],true);
    v4_assert($raw&&strlen($raw)<=$max&&base64_encode($raw)===$a['base64']&&hash_equals(hash('sha256',$raw),$a['sha256']),'image_digest');
    $info=@getimagesizefromstring($raw);
    v4_assert($info&&in_array($info[2],[IMAGETYPE_PNG,IMAGETYPE_JPEG,IMAGETYPE_WEBP],true)
        &&$info[0]>0&&$info[1]>0&&$info[0]<=2048&&$info[1]<=2048&&$info[0]*$info[1]<=2000000,'image_format');
    $image=@imagecreatefromstring($raw);
    v4_assert($image&&imagesx($image)===$info[0]&&imagesy($image)===$info[1],'image_decode');
    // Copy only decoded pixels to a fresh canvas, discarding metadata and trailers.
    $canvas=imagecreatetruecolor($info[0],$info[1]);
    v4_assert($canvas&&imagealphablending($canvas,false)&&imagesavealpha($canvas,true)
        &&imagecopy($canvas,$image,0,0,0,0,$info[0],$info[1]));
    ob_start();
    try{$ok=imagepng($canvas,null,6);$bytes=ob_get_contents();}finally{ob_end_clean();}
    v4_assert($ok&&$bytes&&strlen($bytes)<=$max&&@getimagesizefromstring($bytes)[2]===IMAGETYPE_PNG,'encoded_image_size');
    $expected=['sha256'=>hash('sha256',$bytes),'width'=>$info[0],'height'=>$info[1],'bytes'=>strlen($bytes),'mime'=>'image/png','alt'=>$alt];
    $marker=v4_obj_hash(['png',get_current_blog_id(),get_current_user_id(),$correlation]);
    $dir=wp_upload_dir(null,false,true);
    $media=['marker'=>$marker,'media_file'=>'fixvibe-'.$marker.'.png','media_dir'=>$dir['subdir']];
    v4_assert(v4_upload_state($media)['value']===null,'image_exists');
    return v4_new_plan('image:'.$marker,['value'=>null],$expected,['image','alt'],'R2',['public_on_approval'=>true,'restore'=>'delete_unused_attachment'])+
        $media+['png'=>base64_encode($bytes)];
}
function v4_upload_path($plan){
    $base=wp_upload_dir(null,false,true);
    $sub=$plan['media_dir'];
    v4_assert(!$base['error']&&preg_match('~^(?:/[0-9]{4}/[0-9]{2})?$~D',$sub)
        &&preg_match('/^fixvibe-[a-f0-9]{64}\.png$/D',$plan['media_file']));
    $path=untrailingslashit($base['basedir']).$sub.'/'.$plan['media_file'];
    v4_assert(!is_link($path)&&!is_link(dirname($path)));
    if(is_dir(dirname($path)))v4_assert(wp_normalize_path(realpath(dirname($path)))===wp_normalize_path(realpath($base['basedir']).$sub));
    return $path;
}
function v4_upload_state($plan){
    v4_assert(v4_upload_ready()&&current_user_can('upload_files'));
    $path=v4_upload_path($plan);
    clearstatcache(true,$path);
    $items=get_posts(['post_type'=>'attachment','post_status'=>array_keys(get_post_stati()),'posts_per_page'=>2,
        'meta_key'=>'_fxv_v4_marker','meta_value'=>$plan['marker'],'fields'=>'ids','cache_results'=>false,'suppress_filters'=>true]);
    if(!$items&&!file_exists($path))return ['value'=>null];
    v4_assert(count($items)===1&&is_file($path)&&filesize($path)<=163840,'attachment_unverified');
    $id=(int)$items[0];
    clean_post_cache($id);
    $post=get_post($id);
    $meta=wp_get_attachment_metadata($id,true);
    v4_assert(current_user_can('delete_post',$id)&&$post->post_status==='inherit'&&(int)$post->post_author===get_current_user_id()
        &&$post->post_mime_type==='image/png'&&get_attached_file($id,true)===$path&&get_attached_file($id)===$path
        &&is_array($meta)&&wp_get_attachment_metadata($id)===$meta
        &&empty($meta['sizes'])&&empty($meta['original_image'])&&empty($meta['thumb'])&&!get_post_meta($id,'_wp_attachment_backup_sizes',true));
    $info=getimagesize($path);
    v4_assert($info&&$meta['width']===$info[0]&&$meta['height']===$info[1]);
    $value=['sha256'=>hash_file('sha256',$path),'width'=>$info[0],'height'=>$info[1],'bytes'=>filesize($path),'mime'=>$info['mime'],
        'alt'=>get_post_meta($id,'_wp_attachment_image_alt',true)];
    return ['id'=>$id,'value'=>$value,'version'=>v4_obj_hash([(array)$post,get_post_meta($id)])];
}
function v4_upload_insert($plan){
    v4_assert(v4_upload_state($plan)['value']===null&&wp_upload_dir()['subdir']===$plan['media_dir']);
    $path=v4_upload_path($plan);
    $png=base64_decode($plan['png'],true);
    $e=$plan['expected'];
    v4_assert($png&&hash_equals($e['sha256'],hash('sha256',$png))&&strlen($png)<=163840);
    $handle=@fopen($path,'xb');
    v4_assert($handle,'cannot_create_image');
    try{v4_assert(fwrite($handle,$png)===strlen($png),'image_write');}
    finally{fclose($handle);}
    v4_assert(hash_file('sha256',$path)===$e['sha256']);
    $id=checked(wp_insert_attachment(['post_title'=>'FIXVIBE '.substr($e['sha256'],0,12),'post_status'=>'inherit','post_mime_type'=>'image/png',
        'meta_input'=>['_fxv_v4_marker'=>$plan['marker'],'_wp_attachment_image_alt'=>wp_slash($e['alt'])]],$path,0,true));
    v4_assert($id>0);
    wp_update_attachment_metadata($id,['width'=>$e['width'],'height'=>$e['height'],'sizes'=>[],'file'=>_wp_relative_upload_path($path),'filesize'=>$e['bytes']]);
    return ['id'=>$id];
}
function v4_upload_orphan($id,$plan){
    global $wpdb;
    v4_assert(!$wpdb->last_error&&current_user_can('delete_post',$id)&&!(int)get_post_field('post_parent',$id,'raw')
        &&!(int)get_post_field('comment_count',$id,'raw')&&!apply_filters('fixvibe_v4_media_in_use',false,$id),'image_in_use');
    $needle='%'.$wpdb->esc_like($plan['media_file']).'%';
    $used=$wpdb->get_var($wpdb->prepare("SELECT ID FROM $wpdb->posts WHERE ID<>%d AND (post_parent=%d OR post_content LIKE %s OR post_excerpt LIKE %s OR post_content LIKE %s OR post_content LIKE %s OR post_content LIKE %s OR post_content LIKE %s OR post_content LIKE %s) LIMIT 1",
        $id,$id,$needle,$needle,'%wp-image-'.$id.'%','%"id"%:'.$id.'%','%ids="%'.$id.'%','%attachment_id='.$id.'%','%"mediaId":'.$id.'%'));
    v4_assert(!$wpdb->last_error&&!$used,'image_in_use');
    $used=$wpdb->get_var($wpdb->prepare("SELECT comment_ID FROM $wpdb->comments WHERE comment_post_ID=%d OR comment_content LIKE %s LIMIT 1",$id,$needle));
    v4_assert(!$wpdb->last_error&&!$used,'image_in_use');
    foreach([[$wpdb->postmeta,'meta_value'],[$wpdb->options,'option_value'],[$wpdb->termmeta,'meta_value'],[$wpdb->usermeta,'meta_value'],[$wpdb->commentmeta,'meta_value']] as [$table,$column]){
        $exclude=$table===$wpdb->postmeta?$wpdb->prepare('post_id<>%d AND ',$id):'';
        $used=$wpdb->get_var($wpdb->prepare("SELECT 1 FROM $table WHERE $exclude ($column LIKE %s OR $column=%s OR $column LIKE %s OR $column LIKE %s OR $column LIKE %s OR $column LIKE %s) LIMIT 1",
            $needle,(string)$id,'%i:'.$id.';%','%"'.$id.'"%','%"id":'.$id.'%','%,'.$id.',%'));
        v4_assert(!$wpdb->last_error&&!$used,'image_in_use');
    }
}
