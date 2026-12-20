<?php
namespace Fixvibe;
defined('ABSPATH')||exit;
function record_check($record,$a){
    $digest=hash('sha256',serialize($record));
    if(isset($a['sha256'])&&$digest!==$a['sha256'])throw new \Exception('Record changed. Read again before submitting.');
    return $digest;
}
function member_op($n,$a){
    $id=$a['id'];
    $user=get_user_by('id',$id);
    if(!$user||!current_user_can('list_users')||!is_user_member_of_blog($id))throw new \Exception('User unavailable');
    $name=$user->display_name;$roles=$user->roles;
    $sha256=record_check([$name,$roles],$a);
    if($n==='member_read')return compact('id','name','roles','sha256');
    require_once ABSPATH.'wp-admin/includes/user.php';
    if($id===get_current_user_id()||!current_user_can('promote_user',$id)||user_can($id,'manage_options')||!isset(get_editable_roles()[$a['role']])||!in_array($a['role'],['subscriber','contributor','author','editor'],true))throw new \Exception('Unsupported role change');
    $user->set_role($a['role']);
    return member_op('member_read',['id'=>$id]);
}
function shop_op($name,$a){
    $kind=$a['kind'];$id=$a['id'];
    if(!function_exists('wc_get_product')||!in_array($kind,['order','product'],true)||!current_user_can('manage_woocommerce'))throw new \Exception('WooCommerce unavailable');
    $product=$kind==='product';
    if(!current_user_can($product?'edit_product':'edit_shop_order',$id))throw new \Exception('Permission denied');
    $o=$product?wc_get_product($id):wc_get_order($id);
    if(!$o)throw new \Exception('Record unavailable');
    $info=$product?['name'=>$o->get_name(),'regular_price'=>$o->get_regular_price(),'stock_quantity'=>$o->get_stock_quantity()]:['currency'=>$o->get_currency(),'total'=>$o->get_total(),'status'=>$o->get_status()];
    $sha256=record_check([$id,$info,$o->get_date_modified()?->getTimestamp()],$a);
    if($name==='shop_read')return compact('id','info','sha256');
    $p=$a['input'];
    if(!$p||array_diff(array_keys($p),$product?['name','regular_price','stock_quantity']:['note']))throw new \Exception('Unsupported shop field');
    if($product){
        if(isset($p['name']))$o->set_name(sanitize_text_field($p['name']));
        if(isset($p['regular_price'])){
            if(!is_numeric($p['regular_price'])||$p['regular_price']<0)throw new \Exception('Invalid price');
            $o->set_regular_price(wc_format_decimal($p['regular_price']));
        }
        if(isset($p['stock_quantity'])){
            if(!$o->managing_stock()||!is_int($p['stock_quantity'])||$p['stock_quantity']<0)throw new \Exception('Invalid inventory change');
            $o->set_stock_quantity($p['stock_quantity']);
        }
        if(!$o->save())throw new \Exception('Product not saved');
        return ['id'=>$id,'previous'=>$info,'new'=>shop_op('shop_read',compact('id','kind'))];
    }
    $note=sanitize_textarea_field($p['note']??'');
    if(!$note||!($note_id=$o->add_order_note($note,false,true)))throw new \Exception('Note not saved');
    return compact('note_id');
}
function seo_keys($provider){
    if($provider==='yoast')return [
        'title'=>'_yoast_wpseo_title','description'=>'_yoast_wpseo_metadesc',
        'focus_keyword'=>'_yoast_wpseo_focuskw','canonical'=>'_yoast_wpseo_canonical',
        'og_title'=>'_yoast_wpseo_opengraph-title','og_description'=>'_yoast_wpseo_opengraph-description',
        'twitter_title'=>'_yoast_wpseo_twitter-title','twitter_description'=>'_yoast_wpseo_twitter-description',
        'index'=>'_yoast_wpseo_meta-robots-noindex','follow'=>'_yoast_wpseo_meta-robots-nofollow'
    ];
    if($provider==='rank_math')return [
        'title'=>'rank_math_title','description'=>'rank_math_description',
        'focus_keyword'=>'rank_math_focus_keyword','canonical'=>'rank_math_canonical_url',
        'og_title'=>'rank_math_facebook_title','og_description'=>'rank_math_facebook_description',
        'twitter_title'=>'rank_math_twitter_title','twitter_description'=>'rank_math_twitter_description',
        'twitter_use_facebook'=>'rank_math_twitter_use_facebook','robots'=>'rank_math_robots'
    ];
    return [];
}
function seo_robots_update($provider,$raw,$value){
    $tokens=$value===''?[]:array_map('trim',explode(',',strtolower($value)));
    $index=array_intersect($tokens,['index','noindex']);
    $follow=array_intersect($tokens,['follow','nofollow']);
    if(count($index)>1||count($follow)>1||count($tokens)!==count($index)+count($follow))throw new \Exception('Invalid or conflicting robots directives');
    // Omitted groups stay unchanged. An empty string clears only the two supported overrides.
    if($provider==='yoast'){
        $changes=[];
        if(!$tokens||$index)$changes['index']=$index?(reset($index)==='index'?'2':'1'):null;
        if(!$tokens||$follow)$changes['follow']=$follow&&reset($follow)==='nofollow'?'1':null;
        return $changes;
    }
    $existing=$raw['robots']===''?[]:$raw['robots'];
    if(!is_array($existing)||array_filter($existing,fn($v)=>!is_string($v)))throw new \Exception('Unsupported Rank Math robots format');
    if(!$tokens||$index)$existing=array_diff($existing,['index','noindex']);
    if(!$tokens||$follow)$existing=array_diff($existing,['follow','nofollow']);
    $robots=array_values(array_merge($existing,$index,array_intersect($follow,['nofollow'])));
    return ['robots'=>$robots?:null];
}
function seo_prepare($provider,$raw,$input){
    $changes=[];
    foreach($input as $k=>$v){
        if(!is_string($v)||strlen($v)>($k==='canonical'?2048:900))throw new \Exception('Invalid SEO metadata');
        if($k==='robots'){
            $changes+=seo_robots_update($provider,$raw,$v);
            continue;
        }
        if($v===''){$changes[$k]=null;continue;}
        if($k==='canonical'){
            $url=wp_parse_url($v);$site=wp_parse_url(home_url('/'));
            if(!$url||!isset($url['host'],$url['scheme'])||!in_array($url['scheme'],['http','https'],true)
                ||array_intersect_key($url,array_flip(['user','pass','fragment']))||$url['scheme']!==$site['scheme']
                ||strtolower($url['host'])!==strtolower($site['host'])||($url['port']??null)!==($site['port']??null)
                ||preg_match('/[\x00-\x20\x7f\\\\]|%(?![0-9a-f]{2})/i',$v)||esc_url_raw($v,['https','http'])!==$v)
                throw new \Exception('Use an absolute canonical URL on this site without credentials or fragment');
        }elseif($k==='twitter_use_facebook'){
            if(!in_array($v,['on','off'],true))throw new \Exception('Expected on or off');
        }elseif(trim($v)===''||wp_strip_all_tags($v)!==$v||preg_match('/[\x00-\x1f\x7f<>]/',$v)){
            throw new \Exception('Use plain text or provider placeholders');
        }
        $changes[$k]=$v;
    }
    return $changes;
}
function seo_store_value($id,$key,$value){
    if($value===null)delete_post_meta($id,$key);
    else update_post_meta($id,$key,wp_slash($value));
    if($value===null?metadata_exists('post',$id,$key):get_post_meta($id,$key,true)!==$value)throw new \Exception('SEO metadata readback failed');
}
function seo_op($name,$a){
    $id=$a['id'];
    if($id<1||!current_user_can('edit_post',$id)||!get_post($id)||wp_is_post_revision($id))throw new \Exception('Post unavailable');
    $provider=defined('WPSEO_VERSION')?(defined('RANK_MATH_VERSION')?'conflict':'yoast'):(defined('RANK_MATH_VERSION')?'rank_math':null);
    $meta=seo_keys($provider);
    $raw=array_map(fn($k)=>get_post_meta($id,$k,true),$meta);
    $fields=$raw;
    if($provider==='yoast'){
        $index=['1'=>'noindex','2'=>'index'][$raw['index']]??'';
        $fields['robots']=implode(',',array_filter([$index,$raw['follow']==='1'?'nofollow':'']));
        unset($fields['index'],$fields['follow']);
    }elseif($provider==='rank_math'){
        $fields['robots']=implode(',',array_intersect((array)$raw['robots'],['index','noindex','follow','nofollow']));
    }
    $lang=function_exists('pll_get_post_language')?pll_get_post_language($id):null;
    $translations=function_exists('pll_get_post_translations')?array_filter(pll_get_post_translations($id),fn($v)=>current_user_can('read_post',$v)):[];
    $sha256=record_check([$id,$provider,$raw,$lang,$translations],$a);
    if($name==='seo_read')return compact('id','provider','fields','sha256','lang','translations');
    $input=$a['input'];
    if(!$meta||!$input||array_diff_key($input,$fields))throw new \Exception('Use supported fields with exactly one active SEO provider');
    $changes=seo_prepare($provider,$raw,$input);
    $previous=[];
    foreach($changes as $k=>$value){
        $key=$meta[$k];
        if($provider==='rank_math'&&is_callable(['RankMath\Rest\Rest_Helper','can_edit_meta_key'])&&!\RankMath\Rest\Rest_Helper::can_edit_meta_key($key))throw new \Exception('Rank Math permission denied');
        $values=get_post_meta($id,$key,false);
        if(count($values)>1)throw new \Exception('Duplicate SEO metadata. Resolve it before editing.');
        $previous[$k]=$values[0]??null;
    }
    $touched=[];
    try{
        foreach($changes as $k=>$value){
            if($previous[$k]===$value)continue;
            $touched[]=$k;
            seo_store_value($id,$meta[$k],$value);
        }
    }catch(\Throwable $error){
        $restored=true;
        foreach(array_reverse($touched) as $k){
            try{seo_store_value($id,$meta[$k],$previous[$k]);}catch(\Throwable $failure){$restored=false;}
        }
        if(!$restored)throw new \Exception('SEO update failed. Inspect the affected metadata before retrying.');
        throw $error;
    }
    if($touched){
        clean_post_cache($id);
        if($provider==='rank_math'&&(isset($input['robots'])||isset($input['canonical'])))do_action('rank_math/sitemap/invalidate_object_type','post',$id);
    }
    return ['before'=>$fields,'after'=>seo_op('seo_read',['id'=>$id])];
}
function block_rows($blocks,$prefix=''){
    $rows=[];
    foreach($blocks as $i=>$b){
        $path=$prefix.$i;
        $rows[]=['path'=>$path,'type'=>$b['blockName'],'text'=>cut_text(trim(wp_strip_all_tags($b['innerHTML'])),150)];
        if($b['innerBlocks'])$rows=array_merge($rows,block_rows($b['innerBlocks'],$path.'.'));
    }
    return $rows;
}
function document_op($n,$a,$central=false){
    $id=$a['id'];$post=get_post($id);
    if(!$post||!current_user_can('edit_post',$id))throw new \Exception('Document unavailable');
    $p=$a['input']??[];$source=$post->post_content;
    if($n==='document_slice'){
        $kind=$p['kind']??'text';
        if($kind==='elementor'){
            $doc=elementor_operation('elementor_read',['id'=>$id]);
            if($central)$doc['elements']=central_elements($doc['elements']);
            $query=(string)($p['query']??'');
            $start=max(0,(int)($p['start']??1)-1);
            $limit=max(1,min(10,(int)($p['limit']??5)));
            $fields=array_intersect(['title','text','editor','_title','title_color','align','align_mobile','align_tablet'],(array)($p['fields']??['title','text','editor','_title']));
            $matches=0;$list=[];
            $visit=function($nodes)use(&$visit,&$matches,&$list,$query,$fields,$start,$limit){
                foreach($nodes as $node){
                    $meta=array_intersect_key($node,array_flip(['id','elType','widgetType']));
                    $meta['settings']=[];
                    foreach($fields as $field){
                        $value=$node['settings'][$field]??null;
                        if(is_string($value))$meta['settings'][$field]=cut_text(wp_strip_all_tags($value),160);
                    }
                    if($query===''||stripos(implode(' ',array_merge([$node['id']??'',$node['widgetType']??''],$meta['settings'])),$query)!==false){
                        if($matches++>=$start&&count($list)<$limit)$list[]=$meta;
                    }
                    if(!empty($node['elements']))$visit($node['elements']);
                }
            };
            $visit($doc['elements']);
            return ['id'=>$id,'sha256'=>$doc['sha256'],'elements'=>$list,'count'=>$matches,'next'=>$matches>$start+$limit?$start+$limit+1:null];
        }
        if($kind==='html'){
            if(!is_post_publicly_viewable($post)||$post->post_password)throw new \Exception('Only public HTML is available');
            $uid=get_current_user_id();
            wp_set_current_user(0);
            try{$source=apply_filters('the_content',$source);}finally{wp_set_current_user($uid);}
        }
        if($kind==='blocks'){
            $rows=block_rows(parse_blocks($source));
            return ['id'=>$id,'sha256'=>hash('sha256',$source),'count'=>count($rows),'blocks'=>array_slice($rows,max(0,(int)($p['start']??1)-1),max(1,min(20,(int)($p['limit']??10))))];
        }
        return text_slice($source,$p,(string)$id);
    }
    if(hash('sha256',$source)!==$a['sha256']||!preg_match('/^\d+(?:\.\d+)*$/D',$a['path'])||trim($a['before'])===''||strpbrk($a['after'],'<>')!==false||strpbrk($a['before'],'<>')!==false)throw new \Exception('Document changed or invalid text replacement');
    $blocks=parse_blocks($source);
    $refs=&$blocks;
    foreach(explode('.',$a['path']) as $segment){
        if(!isset($refs[(int)$segment]))throw new \Exception('Unknown block');
        $b=&$refs[(int)$segment];
        $refs=&$b['innerBlocks'];
    }
    $hits=0;
    foreach($b['innerContent'] as &$frag){
        if(!is_string($frag))continue;
        $parts=wp_html_split($frag);
        foreach($parts as $i=>$part)if($i%2===0){
            $parts[$i]=str_replace($a['before'],esc_html($a['after']),$part,$num);
            $hits+=$num;
        }
        $frag=implode('',$parts);
    }
    if($hits!==1)throw new \Exception('Select one exact text fragment in this block');
    $next=serialize_blocks($blocks);
    if(!wp_revisions_enabled($post))throw new \Exception('Enable revisions before editing a block');
    $revision=checked(_wp_put_post_revision($post));
    if(!$revision)throw new \Exception('Revision unavailable');
    checked(wp_update_post(wp_slash(['ID'=>$id,'post_content'=>$next]),true));
    if(get_post_field('post_content',$id,'raw')!==$next)throw new \Exception('Readback mismatch. Inspect revision '.$revision);
    return ['id'=>$id,'revision'=>$revision,'sha256'=>hash('sha256',$next)];
}
function record_op($n,$a,$kid){
    $central=!empty(get_option('fxv_keys',[])[$kid]['central']);
    if(in_array($n,['redirect_list','redirect_save','translation_link','media_webp','media_attach'],true))return publishing($n,$a);
    if(str_starts_with($n,'seo_'))return seo_op($n,$a);
    if(str_starts_with($n,'member_'))return member_op($n,$a);
    if(str_starts_with($n,'shop_'))return shop_op($n,$a);
    if($n==='media_summary'){
        $items=get_posts(['post_type'=>'attachment','post_mime_type'=>'image','post_status'=>'inherit','s'=>sanitize_text_field($a['query']),'numberposts'=>min(20,max(1,$a['limit']??8))]);
        $rows=[];
        foreach($items as $item)if(current_user_can('read_post',$item->ID)){
            if($central&&!central_image($item->ID))continue;
            $m=wp_get_attachment_metadata($item->ID);
            $rows[]=['id'=>$item->ID,'title'=>cut_text($item->post_title,100),'width'=>$m['width']??null,'height'=>$m['height']??null,'sha256'=>media_digest($item->ID),
                'caption'=>cut_text(wp_strip_all_tags($item->post_excerpt),240),'alt'=>cut_text((string)get_post_meta($item->ID,'_wp_attachment_image_alt',true),240)];
        }
        return $rows;
    }
    if(str_starts_with($n,'plugin_')){
        $slug=$a['slug'];
        $allowed=defined('FIXVIBE_PLUGIN_ALLOWLIST')?array_filter(array_map('trim',explode(',',FIXVIBE_PLUGIN_ALLOWLIST))):[];
        if(!preg_match('/^[a-zA-Z0-9_-]+$/D',$slug)||$slug==='fixvibe'||!in_array($slug,$allowed,true)||!current_user_can('edit_plugins')||is_link(WP_PLUGIN_DIR.'/'.$slug))throw new \Exception('Allow this plugin slug in FIXVIBE_PLUGIN_ALLOWLIST first');
        $root=WP_PLUGIN_DIR.'/'.$slug;
        $base=theme_files('read_file',$a,null,$root);
        if($n==='plugin_slice')return text_slice($base['content'],$a['input']??[],$a['path']);
        patch_check($a,$base);
        return theme_files('edit_file',$a,null,$root);
    }
    return document_op($n,$a,$central);
}
