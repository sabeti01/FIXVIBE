<?php
namespace Fixvibe;
defined('ABSPATH')||exit;

// Profiles are immutable for a key. New grants require a new pairing in WordPress.
function central_profiles(){
    return [
        'content'=>'محتوا · خواندن عمومی و پیشنهاد ویرایش',
        'read'=>'فقط خواندن محتوای عمومی',
        'editor'=>'ویرایش متن، بلوک و رسانه',
        'seo'=>'سئو، پیوندهای تغییر مسیر و ترجمه',
        'design'=>'طراحی، المنتور، CSS و رسانه',
        'shop'=>'فروشگاه · محصول و خلاصهٔ سفارش',
        'operations'=>'عملیات · اطلاعات فنی، کش و بازیابی محتوا',
        'full'=>'همهٔ امکانات مجاز درگاه مرکزی',
    ];
}
function central_names($key){
    if(isset($key['v4'])){
        // Only the small public read projection can reuse execute(). No writes.
        return array_values(array_intersect(['audit_page','document_slice','elementor_read','seo_read','media_summary','redirect_list','elementor_widgets'],
            array_keys($key['v4']['tools'])));
    }
    $profile=$key['profile']??'content';
    if(empty($key['central'])||!owner($key)||!content_only($key)||$key['mode']!=='review'||!isset(central_profiles()[$profile]))return [];
    $names=['site_info','rest_api','check_approval_status','connector_status','approval_status'];
    $has=static fn($name)=>$profile==='full'||$profile===$name;
    $can=static fn($cap)=>user_can($key['user'],$cap);
    if($has('editor')||$has('seo')||$has('design')){
        array_push($names,'audit_page','get_page_html');
        if($can('edit_posts')||$can('edit_pages')){
            array_push($names,'document_slice','block_edit');
            if(method_exists('WP_HTML_Tag_Processor','next_token')&&method_exists('WP_HTML_Tag_Processor','get_modifiable_text'))array_push($names,'text_edit','link_edit');
        }
    }
    if($has('editor')||$has('operations'))$names[]='content_types';
    if($has('seo')){
        array_push($names,'redirect_list','redirect_save','seo_read');
        if(defined('WPSEO_VERSION')!==defined('RANK_MATH_VERSION'))$names[]='seo_edit';
        if(function_exists('pll_get_post_language')&&function_exists('pll_save_post_translations'))$names[]='translation_link';
    }
    if($has('editor')||$has('design')||$has('shop')){
        if($can('upload_files')){
            $names[]='media_summary';
            if($has('editor')||$has('design')){
                array_push($names,'media_attach','media_edit','upload_media');
                if(wp_image_editor_supports(['mime_type'=>'image/webp']))$names[]='media_webp';
            }
        }
    }
    if($has('design')){
        if(did_action('elementor/loaded')&&class_exists('\Elementor\Plugin'))array_push($names,'elementor_widgets','elementor_read','elementor_edit','elementor_restore');
        if($can('edit_css'))array_push($names,'snippet_list','snippet_save','snippet_state');
    }
    if($has('shop')&&$can('manage_woocommerce')&&function_exists('wc_get_product'))array_push($names,'shop_read','shop_edit');
    if($has('operations')){
        array_push($names,'run_wp_cli','rest_routes','maintenance');
        if(!is_multisite())$names[]='flush_cache';
    }
    return array_values(array_filter($names,static fn($n)=>operation_allowed($key,$n)));
}
function central_receipt($data){
    if(!is_array($data))return [];
    $small=array_intersect_key($data,array_flip(['id','status','sha256','post','revision','note_id','flushed','bytes','original','slug','cmd','expired_only']));
    return array_filter($small,'is_scalar');
}
function central_post($id,$product=false){
    $p=is_int($id)&&$id>0?get_post($id):null;
    if(!$p||!in_array($p->post_type,$product?['post','page','product']:['post','page'],true)||!central_public($p,$p->post_type)||!current_user_can('edit_post',$id))
        throw new \Exception('Editable public post or page required');
}
// Run both before creating a ticket and again under lock immediately before approval.
function central_checked($name,$a,$kid,$key,$write){
    if(!in_array($name,central_names($key),true)||($write&&($key['profile']??'content')==='read'))throw new \Exception('Outside the selected profile');
    if($name==='rest_api')return $write?central_proposal($a):$a;
    if($name==='link_edit'){central_post($a['id']);internal_link_source($a);}
    if($write&&managed_catalog()[$name]['annotations']['readOnlyHint'])throw new \Exception('Invalid review action');
    if(isset($a['id'])&&$a['id']<1)throw new \Exception('Positive ID required');
    if(in_array($name,['document_slice','block_edit','text_edit','elementor_read','elementor_edit','elementor_restore'],true))central_post($a['id']);
    if($name==='document_slice'){
        $kind=$a['input']['kind']??'text';
        if(!in_array($kind,['text','html','blocks','elementor'],true))throw new \Exception('Unsupported projection');
        if($kind==='elementor'&&!in_array('elementor_read',central_names($key),true))throw new \Exception('Design access required');
    }
    if(in_array($name,['seo_read','seo_edit','translation_link'],true))central_post($a['id'],true);
    if($name==='translation_link')foreach($a['input'] as $id)central_post($id,true);
    if($name==='media_attach')central_post($a['input']['post_id']??null);
    if(in_array($name,['media_attach','media_webp','media_edit'],true)&&!central_image($a['id']))throw new \Exception('Image unavailable');
    if($name==='elementor_edit')central_element_patch($a);
    if($name==='elementor_restore')central_check_backup($a,$kid);
    if($name==='block_edit'||$name==='text_edit')check_plain_edit($a);
    if($name==='block_edit'){
        if(!preg_match('/^\d+(?:\.\d+)*$/D',$a['path']))throw new \Exception('Unknown block');
        $blocks=parse_blocks(get_post($a['id'])->post_content);
        foreach(explode('.',$a['path']) as $path){
            $block=$blocks[(int)$path]??null;
            if(!$block)throw new \Exception('Unknown block');
            $blocks=$block['innerBlocks'];
        }
        if(!in_array($block['blockName'],['core/paragraph','core/heading','core/list-item','core/quote','core/table','core/verse','core/button'],true)||
           preg_match('~<(?:script|style|template|textarea|svg)\b~i',$block['innerHTML'])||str_contains($block['innerHTML'],'['))throw new \Exception('Choose a text block without scripts or shortcodes');
    }
    if($name==='run_wp_cli'&&!in_array(trim($a['command']),['core version','theme list','plugin list','user count','option get blogname'],true))throw new \Exception('Not a central diagnostics command');
    if(in_array($name,['shop_read','shop_edit'],true)&&$a['kind']==='product'){
        $product=get_post($a['id']);
        if(!$product||!in_array($product->post_type,['product','product_variation'],true)||$product->post_status!=='publish'||$product->post_password)throw new \Exception('Active product required');
        if($product->post_type==='product_variation')$product=get_post($product->post_parent);
        if(!$product||$product->post_type!=='product'||!central_public($product,'product'))throw new \Exception('Public product required');
    }
    if($name==='maintenance'){
        $cmd=$a['command'];$id=$a['id']??0;
        if(in_array($cmd,['post trash','post restore','revision restore'],true)){
            $post=get_post($cmd==='revision restore'?(wp_is_post_revision($id)?:-1):($id?:-1));
            if(!$id||!$post||!in_array($post->post_type,['post','page'],true)||$post->post_password||
               ($cmd==='post restore'?$post->post_status!=='trash':!central_public($post,$post->post_type)))throw new \Exception('Public content unavailable');
        }elseif(in_array($cmd,['comment trash','comment approve'],true)){
            $comment=$id?get_comment($id):null;
            if(!$comment||$comment->comment_type!=='comment'||!current_user_can('edit_comment',$id))throw new \Exception('Comment unavailable');
            central_post((int)$comment->comment_post_ID);
        }elseif(!in_array($cmd,['rewrite flush','transient clean'],true))throw new \Exception('Unsupported operation');
    }
    return $a;
}
function central_image($id){
    $image=get_post($id);
    if(!$image||$image->post_type!=='attachment'||$image->post_status!=='inherit'||$image->post_password||!wp_attachment_is_image($id))return false;
    if(!$image->post_parent)return true;
    $parent=get_post($image->post_parent);
    return $parent&&central_public($parent,$parent->post_type);
}

// Keep form configuration, dynamic values, API keys and arbitrary HTML widgets out of the public connector.
function central_widget($node){
    return in_array($node['widgetType']??'',['heading','text-editor','button','image','icon','icon-box','image-box'],true);
}
function central_elements($nodes){
    $out=[];
    foreach($nodes as $node){
        $item=array_intersect_key($node,array_flip(['id','elType','widgetType']));
        if(central_widget($node)){
            $settings=$node['settings']??[];
            foreach(['title','text','editor','title_color','text_color','align','align_mobile','align_tablet'] as $field){
                if(is_string($settings[$field]??null))$item['settings'][$field]=wp_strip_all_tags(strip_shortcodes($settings[$field]));
            }
            $url=$settings['link']['url']??null;
            if(is_string($url))$item['settings']['link']=['url'=>esc_url_raw($url,['https','http'])];
        }
        if(!empty($node['elements']))$item['elements']=central_elements($node['elements']);
        $out[]=$item;
    }
    return $out;
}
function central_element_patch($a){
    $doc=elementor_operation('elementor_read',['id'=>$a['id']]);
    $node=null;
    $walk=function($nodes)use(&$walk,&$node,$a){
        foreach($nodes as $row){
            if(($row['id']??null)===$a['element'])$node=$row;
            if(!empty($row['elements']))$walk($row['elements']);
        }
    };
    $walk($doc['elements']);
    if(!$node||!central_widget($node)||!$a['input']||$doc['sha256']!==$a['sha256'])throw new \Exception('Widget unavailable or changed');
    foreach($a['input'] as $field=>$value){
        if(in_array($field,['title','text'],true)&&is_string($value)&&strlen($value)<=2000&&strpbrk($value,'<>[]')===false)continue;
        if(in_array($field,['align','align_tablet','align_mobile'],true)&&in_array($value,['left','center','right','justify','start','end'],true))continue;
        if(in_array($field,['title_color','text_color'],true)&&is_string($value)&&preg_match('/^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/iD',$value))continue;
        if($field==='link'&&is_array($value)&&array_keys($value)===['url']&&is_string($value['url'])){
            $url=$value['url'];
            if($url===''||(strlen($url)<=2048&&preg_match('~^(https?://|/(?!/)|#)~i',$url)&&esc_url_raw($url,['http','https'])===$url&&strpbrk($url,'<>[]\\')===false))continue;
        }
        throw new \Exception('Unsupported setting');
    }
}
function central_mark_backup($id,$kid,$data){
    $point=['key'=>$kid,'current'=>$data['sha256'],'backup'=>hash('sha256',get_post_meta($id,'_fxv_elementor_backup',true))];
    update_post_meta($id,'_fxv_central_restore',$point);
    if(get_post_meta($id,'_fxv_central_restore',true)!==$point)throw new \Exception('Widget saved, restore marker unavailable. Check the document.');
}
function central_check_backup($a,$kid){
    $point=get_post_meta($a['id'],'_fxv_central_restore',true);
    if(!$point||$point['key']!==$kid||$point['current']!==$a['sha256']||$point['backup']!==hash('sha256',get_post_meta($a['id'],'_fxv_elementor_backup',true)))
        throw new \Exception('No matching backup for this key');
}
function check_plain_edit($a){
    if(trim($a['before'])===''||$a['before']===$a['after']||strlen($a['before'])>8000||strlen($a['after'])>8000||
       strpbrk($a['before'].$a['after'],'<>[]')!==false)throw new \Exception('Expected two different plain-text fragments');
}
function edit_text_fragment($a){
    $id=$a['id'];
    $post=$id>0?get_post($id):null;
    if(!$post||!in_array($post->post_type,['post','page'],true)||!current_user_can('edit_post',$id)||!wp_revisions_enabled($post))throw new \Exception('An editable post with revisions is required');
    check_plain_edit($a);
    $source=$post->post_content;
    $pos=strpos($source,$a['before']);
    if(hash('sha256',$source)!==$a['sha256']||$pos===false||strpos($source,$a['before'],$pos+1)!==false)throw new \Exception('Source changed or match not unique');
    // Validate the exact byte span without serializing blocks, attributes, shortcodes or entities.
    $prefix=substr($source,0,$pos);
    if(strrpos(']'.$prefix,'[')>strrpos(']'.$prefix,']'))throw new \Exception('Inside shortcode attributes');
    $marker='fixvibe'.bin2hex(random_bytes(16));
    $probe=substr_replace($source,$marker,$pos,strlen($a['before']));
    $tags=new \WP_HTML_Tag_Processor($probe);
    if(!method_exists($tags,'next_token'))throw new \Exception('This editor requires the WordPress HTML token API');
    $text=false;
    while($tags->next_token()){
        if($tags->get_token_type()==='#text'&&str_contains($tags->get_modifiable_text(),$marker)){
            $text=true;
            break;
        }
    }
    if(!$text)throw new \Exception('Select text outside markup, scripts and comments');
    $next=substr_replace($source,esc_html($a['after']),$pos,strlen($a['before']));
    $revision=checked(_wp_put_post_revision($post));
    if(!$revision)throw new \Exception('Revision unavailable');
    checked(wp_update_post(wp_slash(['ID'=>$id,'post_content'=>$next]),true));
    if(get_post_field('post_content',$id,'raw')!==$next)throw new \Exception('Readback mismatch. Inspect revision '.$revision);
    return ['id'=>$id,'revision'=>$revision,'sha256'=>hash('sha256',$next)];
}
function edit_image_text($a){
    $id=$a['id'];$edits=$a['input'];
    if($id<1||!current_user_can('upload_files')||!current_user_can('edit_post',$id)||!wp_attachment_is_image($id)||$a['sha256']!==media_digest($id))throw new \Exception('Image unavailable or changed');
    $fields=['caption'=>'post_excerpt','title'=>'post_title','alt'=>'_wp_attachment_image_alt'];
    if(!$edits||array_diff_key($edits,$fields))throw new \Exception('Expected image title, caption or alt');
    $post=['ID'=>$id];
    foreach($edits as $name=>$value){
        if(!is_string($value)||strlen($value)>2000||strpbrk($value,'<>[]')!==false)throw new \Exception('Expected short plain text');
        $edits[$name]=sanitize_text_field($value);
        if($name!=='alt')$post[$fields[$name]]=$edits[$name];
    }
    if(count($post)>1)checked(wp_update_post(wp_slash($post),true));
    if(isset($edits['alt']))update_post_meta($id,$fields['alt'],wp_slash($edits['alt']));
    foreach($edits as $name=>$value){
        $saved=$name==='alt'?get_post_meta($id,$fields[$name],true):get_post_field($fields[$name],$id,'raw');
        if($saved!==$value)throw new \Exception('Image metadata readback failed. Check saved fields.');
    }
    return ['id'=>$id,'sha256'=>media_digest($id)];
}
