<?php
namespace Fixvibe;
defined('ABSPATH')||exit;

function inventory_directory($dir){
    if(!current_user_can('edit_themes')||!wp_is_file_mod_allowed('fixvibe'))throw new \Exception('Theme directory access denied');
    if(!is_string($dir)||strlen($dir)>400||($dir!==''&&!preg_match('~^[A-Za-z0-9_-]+(?:/[A-Za-z0-9_-]+)*$~D',$dir)))throw new \Exception('Expected a relative theme directory');
    $root=realpath(get_stylesheet_directory());
    if(!$root)throw new \Exception('Missing theme directory');
    $folder=$dir===''?$root:$root.DIRECTORY_SEPARATOR.str_replace('/',DIRECTORY_SEPARATOR,$dir);
    if(realpath($folder)!==$folder||!is_dir($folder)||is_link($folder))throw new \Exception('Invalid theme directory');
    $items=[];
    foreach(new \DirectoryIterator($folder) as $entry){
        if($entry->isDot()||$entry->isLink())continue;
        $name=$entry->getFilename();
        if(strlen($name)>190||!preg_match('/^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*$/D',$name))continue;
        if($entry->isDir()){
            if(!str_contains($name,'.'))$items[$name]=['name'=>$name,'kind'=>'directory'];
        }elseif($entry->isFile()&&$entry->getSize()<=2097152&&in_array($entry->getExtension(),['css','js','json','html','txt','php'],true)){
            $items[$name]=['name'=>$name,'bytes'=>$entry->getSize()];
        }
        if(count($items)>10000)throw new \Exception('Directory too large');
    }
    ksort($items,SORT_STRING);
    return [$folder,array_values($items)];
}
function inventory($a,$kid,$key){
    $in=$a['input']??[];
    $fields=$in['fields']??['language','theme','builders','dependencies'];
    if(is_string($fields))$fields=array_map('trim',explode(',',$fields));
    if(!is_array($fields)||!$fields||count($fields)>7||array_diff($fields,['language','theme','builders','dependencies','types','routes','files']))throw new \Exception('Unknown inventory fields');
    $limit=max(1,min(10,(int)($in['limit']??5)));
    $cursor=max(0,(int)($in['cursor']??0));
    $page=[];
    foreach(array_unique($fields) as $field){
        switch($field){
            case 'language':
                $page[$field]=['locale'=>get_locale(),'rtl'=>is_rtl(),'polylang'=>function_exists('pll_languages_list')?array_slice(pll_languages_list(),0,20):[]];
                break;
            case 'theme':
                $theme=wp_get_theme();
                $page[$field]=['stylesheet'=>$theme->get_stylesheet(),'template'=>$theme->get_template(),'version'=>$theme->get('Version'),'block'=>wp_is_block_theme()];
                break;
            case 'builders':
                $page[$field]=['elementor'=>defined('ELEMENTOR_VERSION')?ELEMENTOR_VERSION:null,'blocks'=>function_exists('parse_blocks'),'woocommerce'=>defined('WC_VERSION')?WC_VERSION:null,'polylang'=>defined('POLYLANG_VERSION')?POLYLANG_VERSION:null,'yoast'=>defined('WPSEO_VERSION')?WPSEO_VERSION:null,'rank_math'=>defined('RANK_MATH_VERSION')?RANK_MATH_VERSION:null];
                break;
            case 'dependencies':
                $page[$field]=['wp'=>get_bloginfo('version'),'php'=>PHP_MAJOR_VERSION.'.'.PHP_MINOR_VERSION,'parent'=>is_child_theme()?get_template():null,'theme_editor'=>current_user_can('edit_themes')&&wp_is_file_mod_allowed('fixvibe'),'tokenizer'=>function_exists('token_get_all'),'webp'=>wp_image_editor_supports(['mime_type'=>'image/webp'])];
                break;
            case 'routes':case 'types':case 'files':
                if($field==='files'){
                    [$folder,$rows]=inventory_directory($in['directory']??'');
                }elseif($field==='routes'){
                    $rows=rest_get_server()->get_namespaces();
                    sort($rows,SORT_STRING);
                }else{
                    $rows=[];
                    foreach(get_post_types(['show_in_rest'=>true],'objects') as $type){
                        if(!current_user_can($type->cap->edit_posts))continue;
                        $rows[]=['type'=>$type->name,'base'=>($type->rest_namespace?:'wp/v2').'/'.($type->rest_base?:$type->name)];
                    }
                }
                $count=count($rows);
                $items=array_slice($rows,$cursor,$limit);
                if($field==='files')foreach($items as $i=>$row){
                    if(!isset($row['bytes']))continue;
                    $src=$folder.DIRECTORY_SEPARATOR.$row['name'];
                    if(is_link($src)||realpath($src)!==$src||!($digest=hash_file('sha256',$src)))throw new \Exception('File changed during scan');
                    $items[$i]['sha256']=$digest;
                }
                $page[$field]=['total'=>$count,'next'=>$cursor+$limit<$count?$cursor+$limit:null,'items'=>$items];
                break;
        }
    }
    $version=hash('sha256',serialize([$kid,scope_digest($key),get_stylesheet(),$cursor,$in['directory']??'',stable_args($page)]));
    if(($in['version']??'')===$version)return ['version'=>$version,'unchanged'=>true];
    return ['version'=>$version,'unchanged'=>false]+$page;
}

function staged_image($a,$kid){
    if(!current_user_can('upload_files')||!defined('FIXVIBE_MEDIA_ROOT')||!preg_match('/^[a-zA-Z0-9_-]{16,96}$/D',$a['handle']))throw new \Exception('Unknown image handle');
    $root=realpath(FIXVIBE_MEDIA_ROOT);
    if(!$root||!is_dir($root)||is_link(FIXVIBE_MEDIA_ROOT))throw new \Exception('Private staging unavailable');
    foreach([ABSPATH,WP_CONTENT_DIR,$_SERVER['DOCUMENT_ROOT']??''] as $path){
        $web=$path!==''?realpath($path):false;
        if($web&&str_starts_with($root.DIRECTORY_SEPARATOR,$web.DIRECTORY_SEPARATOR))throw new \Exception('Staging must be outside the web root');
    }
    $registry=apply_filters('fixvibe_media_registry',[],site_identity(),$kid);
    $item=$registry[$a['handle']]??null;
    if(!$item||($item['site']??null)!==site_identity()||($item['key']??null)!==$kid||($item['publish']??false)!==true||($item['expires']??0)<=time()||!preg_match('/^[a-zA-Z0-9_-]+\.(png|jpe?g|webp|gif)$/D',$item['file']??'')||!preg_match('/^[a-f0-9]{64}$/D',$item['sha256']??''))throw new \Exception('Image approval missing or expired');
    $src=$root.DIRECTORY_SEPARATOR.$item['file'];
    if(is_link($src)||realpath($src)!==$src||!is_file($src)||filesize($src)>min(10485760,wp_max_upload_size())||!hash_equals($item['sha256'],hash_file('sha256',$src)))throw new \Exception('Staged image unavailable or changed');
    $item['staged_path']=$src;
    return $item;
}
function import_staged($a,$kid){
    require_once ABSPATH.'wp-admin/includes/admin.php';
    $item=staged_image($a,$kid);
    $temp=wp_tempnam($item['file']);
    try{
        if(!$temp||!copy($item['staged_path'],$temp)||hash_file('sha256',$temp)!==$item['sha256'])throw new \Exception('Staged image changed before copy');
        $mime=wp_get_image_mime($temp);
        $size=wp_getimagesize($temp);
        if(!$mime||$mime!==wp_check_filetype($item['file'])['type']||!$size||$size[0]*$size[1]>36000000)throw new \Exception('Image MIME or dimensions rejected');
        $name='asset-'.substr($item['sha256'],0,16).'.'.pathinfo($item['file'],PATHINFO_EXTENSION);
        $id=checked(media_handle_sideload(['name'=>$name,'tmp_name'=>$temp,'error'=>0,'size'=>filesize($temp)],0));
        update_post_meta($id,'_wp_attachment_image_alt',sanitize_text_field($a['alt']??''));
        update_post_meta($id,'_fxv_import_digest',$item['sha256']);
        return ['id'=>$id,'mime'=>$mime,'source_sha256'=>$item['sha256']];
    }finally{if($temp&&file_exists($temp))wp_delete_file($temp);}
}
