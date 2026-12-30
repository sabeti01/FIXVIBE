<?php
namespace Fixvibe;
defined('ABSPATH')||exit;
function snippets($name,$a){
    if(!current_user_can('edit_css'))throw new \Exception('CSS permission required');
    $items=get_option('fxv_snippets',[]);
    $digest=fn($item)=>hash('sha256',serialize($item));
    if($name==='snippet_list'){
        foreach($items as $slug=>$item)$items[$slug]['sha256']=$digest($item);
        return $items;
    }
    $slug=$a['slug'];
    if(!preg_match('/^[a-z][a-z0-9_-]{0,59}$/D',$slug))throw new \Exception('Invalid snippet slug');
    $hash=isset($items[$slug])?$digest($items[$slug]):'new';
    if($hash!==$a['sha256'])throw new \Exception('Snippet changed');
    if($name==='snippet_save'){
        if(str_contains($a['css'],'<')||strlen($a['css'])>150000)throw new \Exception('CSS text only');
        $items[$slug]=['css'=>$a['css'],'enabled'=>false];
    }else{
        if(!isset($items[$slug])||!in_array($a['action'],['enable','disable','delete'],true))throw new \Exception('Invalid action');
        if($a['action']==='delete')unset($items[$slug]);else $items[$slug]['enabled']=$a['action']==='enable';
    }
    update_option('fxv_snippets',$items,false);
    if(get_option('fxv_snippets')!==$items)throw new \Exception('CSS save failed');
    return ['slug'=>$slug,'sha256'=>isset($items[$slug])?$digest($items[$slug]):null];
}
add_action('wp_head',function(){
    foreach(get_option('fxv_snippets',[]) as $slug=>$s)if($s['enabled']&&!str_contains($s['css'],'<'))echo '<style id="fxv-'.esc_attr($slug).'">'.$s['css'].'</style>';
},100);
function elementor_operation($n,$a,$central=false){
    if(!did_action('elementor/loaded')||!class_exists('\Elementor\Plugin'))throw new \Exception('Elementor is not active');
    $plugin=\Elementor\Plugin::$instance;
    if($n==='elementor_widgets')return array_keys($plugin->widgets_manager->get_widget_types());
    $id=$a['id'];
    if(!current_user_can('edit_post',$id)||!$plugin->db->is_built_with_elementor($id))throw new \Exception('Editable Elementor document required');
    $raw=get_post_meta($id,'_elementor_data',true);
    $elements=json_decode($raw,true,512,JSON_THROW_ON_ERROR);
    $sha256=hash('sha256',$raw);
    if($n==='elementor_read')return compact('id','sha256','elements');
    if($sha256!==$a['sha256'])throw new \Exception('Stale document');
    if($n==='elementor_restore'){
        $elements=json_decode(get_post_meta($id,'_fxv_elementor_backup',true),true,512,JSON_THROW_ON_ERROR);
    }elseif($n==='elementor_layout'){
        $elements=$a['input']['elements']??null;
    }else{
    if(empty($a['input']))throw new \Exception('Empty patch');
    $count=0;
    $patch=function(&$nodes)use(&$patch,&$count,$a,$central){
        foreach($nodes as &$node){
            if(($node['id']??'')===$a['element']){
                $input=$a['input'];
                if($central&&isset($input['link']['url'])&&is_array($node['settings']['link']??null)){
                    $input['link']=array_replace($node['settings']['link'],$input['link']);
                }
                $node['settings']=array_replace($node['settings']??[],$input);
                $count++;
            }
            if(!empty($node['elements']))$patch($node['elements']);
        }
    };
    $patch($elements);
    if($count!==1)throw new \Exception('Expected one element');
    }
    if(!is_array($elements)||!$elements||array_keys($elements)!==range(0,count($elements)-1))throw new \Exception('Expected a nonempty layout');
    $seen=[];
    $validate=function($nodes,$depth)use(&$validate,&$seen){
        if(!is_array($nodes)||$depth>50)throw new \Exception('Invalid structure');
        foreach($nodes as $node){
            $uid=$node['id']??null;
            if(!is_string($uid)||!preg_match('/^[a-zA-Z0-9_-]+$/D',$uid)||isset($seen[$uid])||!is_string($node['elType']??null)||!is_array($node['settings']??[]))throw new \Exception('Invalid or duplicate element');
            $seen[$uid]=true;
            $validate($node['elements']??[],$depth+1);
        }
    };
    $validate($elements,0);
    $doc=$plugin->documents->get($id);
    if(!$doc||!$doc->is_editable_by_current_user())throw new \Exception('Elementor denied edit');
    update_post_meta($id,'_fxv_elementor_backup',wp_slash($raw));
    if(get_post_meta($id,'_fxv_elementor_backup',true)!==$raw)throw new \Exception('Backup failed');
    if(!checked($doc->save(['elements'=>$elements])))throw new \Exception('Elementor save failed');
    $plugin->files_manager->clear_cache();
    return ['id'=>$id,'sha256'=>hash('sha256',get_post_meta($id,'_elementor_data',true))];
}
function commons($n,$a,$preview=false,$approved=null){
    $params=['action'=>'query','format'=>'json','formatversion'=>2,'prop'=>'imageinfo','iiprop'=>'url|extmetadata|mime|size','iiurlwidth'=>480];
    if($n==='search_online')$params+=['generator'=>'search','gsrnamespace'=>6,'gsrsearch'=>sanitize_text_field($a['query']),'gsrlimit'=>max(1,min(15,$a['limit']??6))];
    else{
        if(!current_user_can('upload_files')||!preg_match('/^File:[^|\r\n]+$/D',$a['title']))throw new \Exception('One Commons file required');
        $params['titles']=$a['title'];
    }
    $r=checked(wp_safe_remote_get('https://commons.wikimedia.org/w/api.php?'.http_build_query($params),['timeout'=>12,'limit_response_size'=>2097152,'user-agent'=>'FIXVIBE/3.0 ('.home_url().')']));
    if(wp_remote_retrieve_response_code($r)!==200)throw new \Exception('Commons unavailable');
    $data=json_decode(wp_remote_retrieve_body($r),true,512,JSON_THROW_ON_ERROR);
    if(isset($data['error']))throw new \Exception('Commons query failed');
    $out=[];
    foreach($data['query']['pages']??[] as $p){
        $m=$p['imageinfo'][0]??null;
        if(!$m||!in_array($m['mime'],['image/jpeg','image/webp','image/png','image/gif'],true)||!str_starts_with($m['url'],'https://upload.wikimedia.org/'))continue;
        $meta=$m['extmetadata']??[];
        $out[]=['title'=>$p['title'],'source'=>$m['descriptionurl'],'url'=>$m['url'],'preview'=>$m['thumburl']??null,'artist'=>wp_strip_all_tags($meta['Artist']['value']??''),'license'=>wp_strip_all_tags($meta['LicenseShortName']['value']??''),'license_url'=>$meta['LicenseUrl']['value']??'','bytes'=>$m['size']];
    }
    if($n==='search_online')return $out;
    $v=$out[0]??null;
    if(!$v||!$v['license']||$v['bytes']>min(10485760,wp_max_upload_size()))throw new \Exception('Unsupported image size or missing license');
    if($preview)return $v;
    if($approved!==null&&$approved!==$v)throw new \Exception('Reviewed source changed');
    $r=checked(wp_safe_remote_get($v['url'],['timeout'=>15,'redirection'=>0,'limit_response_size'=>$v['bytes']+1]));
    $bytes=wp_remote_retrieve_body($r);
    if(wp_remote_retrieve_response_code($r)!==200||strlen($bytes)!==$v['bytes'])throw new \Exception('Download failed');
    require_once ABSPATH.'wp-admin/includes/admin.php';
    $file=sanitize_file_name(substr($v['title'],5));
    $tmp=wp_tempnam($file);
    try{
        if(!$tmp||file_put_contents($tmp,$bytes)!==strlen($bytes)||!wp_get_image_mime($tmp)||wp_get_image_mime($tmp)!==wp_check_filetype($file)['type'])throw new \Exception('Image mismatch');
        $size=wp_getimagesize($tmp);
        if(!$size||$size[0]*$size[1]>36000000)throw new \Exception('Image dimensions rejected');
        $id=checked(media_handle_sideload(['name'=>$file,'tmp_name'=>$tmp,'error'=>0,'size'=>strlen($bytes)],0,null,['post_excerpt'=>sanitize_text_field(implode(' · ',[$v['artist'],$v['license'],$v['source'],$v['license_url']]))]));
        update_post_meta($id,'_fxv_source',$v);
        update_post_meta($id,'_wp_attachment_image_alt',sanitize_text_field($a['alt']??''));
        return ['id'=>$id,'url'=>wp_get_attachment_url($id),'credit'=>$v];
    }finally{if($tmp&&file_exists($tmp))wp_delete_file($tmp);}
}
