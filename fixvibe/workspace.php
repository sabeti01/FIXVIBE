<?php
namespace Fixvibe;
defined('ABSPATH')||exit;

require_once __DIR__.'/php-drafts.php';
require_once __DIR__.'/php-review.php';

function tree_version($root,$target=null,&$manifest=null){
    if(is_link($root)||!is_dir($root))throw new \Exception('Invalid theme root');
    $items=[];$size=0;
    $tree=new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($root,\FilesystemIterator::SKIP_DOTS),\RecursiveIteratorIterator::SELF_FIRST);
    foreach($tree as $entry){
        if($entry->isLink())throw new \Exception('Theme links are unsupported');
        $path=$entry->getPathname();
        $rel=substr($path,strlen($root)+1);
        if($entry->isDir()){
            if($target&&!mkdir($target.'/'.$rel,0755))throw new \Exception('Could not create theme directory');
            continue;
        }
        if(!$entry->isFile()||count($items)>=20000||($size+=$entry->getSize())>536870912)throw new \Exception('Theme exceeds the copy limit');
        $items[$rel]=hash_file('sha256',$path);
        if(!$items[$rel]||($target&&!copy($path,$target.'/'.$rel)))throw new \Exception('Incomplete theme copy');
    }
    ksort($items);
    $manifest=$items;
    return hash('sha256',serialize($items));
}
function theme_state($slug){
    $css=wp_get_custom_css($slug);
    $mods=(array)get_option('theme_mods_'.$slug,[]);
    unset($mods['custom_css_post_id']);
    return hash('sha256',serialize([tree_version(get_theme_root($slug).'/'.$slug),$mods,$css]));
}
function draft_info($d){
    return ['slug'=>$d['slug'],'source'=>$d['source'],'version'=>theme_state($d['slug']),'preview'=>add_query_arg('theme',$d['slug'],admin_url('customize.php'))];
}
function workspace($name,$a,$kid){
    if(is_multisite()||!current_user_can('edit_themes')||!wp_is_file_mod_allowed('fixvibe'))throw new \Exception('Single-site theme editor required');
    $live=get_stylesheet();
    $d=get_option('fxv_workspace');
    $previous=get_option('fxv_previous');
    if($name==='theme_status')return ['live'=>$live,'draft'=>$d&&$d['key']===$kid?draft_info($d):null,'php_draft'=>php_draft_info($kid),'previous'=>$previous['source']??null,'version'=>theme_state($live)];
    if(str_starts_with($a['slug']??'','php-')&&str_starts_with($name,'draft_'))return php_draft_read($name,$a,$kid);
    if($name==='restore_theme'){
        if(!$previous||$previous['key']!==$kid||$previous['published']!==$live||$previous['source']!==$a['slug']||!current_user_can('switch_themes'))throw new \Exception('Restore point unavailable');
        if($a['version']!==theme_state($live))throw new \Exception('Live theme changed since review');
        if($previous['base']!==theme_state($a['slug']))throw new \Exception('Previous theme changed after switch');
        switch_theme($a['slug']);
        if(get_stylesheet()!==$a['slug'])throw new \Exception('Restore failed');
        delete_option('fxv_previous');
        return ['restored'=>get_stylesheet()];
    }
    if(in_array($name,['clone_theme','create_classic_theme'],true)){
        if($d||!current_user_can('install_themes'))throw new \Exception('Draft exists or theme installation denied');
        $slug='fxv-'.bin2hex(random_bytes(8));
        $root=get_theme_root($live);
        $target=$root.'/'.$slug;
        $base=theme_state($live);
        if(!mkdir($target,0755))throw new \Exception('Theme folder unavailable');
        try{
            if($name==='clone_theme'){
                $digest=tree_version($root.'/'.$live,$target);
                if(tree_version($target)!==$digest||theme_state($live)!==$base)throw new \Exception('Source changed during copy');
                $mods=get_option('theme_mods_'.$live,[]);
                if(is_array($mods)){
                    unset($mods['custom_css_post_id']);
                    update_option('theme_mods_'.$slug,$mods,false);
                }
                $css=wp_get_custom_css($live);
                if($css!=='')checked(wp_update_custom_css_post($css,['stylesheet'=>$slug]));
            }else{
                $title=sanitize_text_field($a['title']);
                if(!$title||strpbrk($title,"<>*/")!==false)throw new \Exception('Invalid title');
                $files=['style.css'=>"/*\nTheme Name: $title\nVersion: 1.0\n*/\nbody{margin:auto;max-width:76rem;padding:2rem;font-family:system-ui;line-height:1.75}",
                'index.php'=>'<!doctype html><html <?php language_attributes(); ?>><head><meta charset="<?php bloginfo("charset"); ?>"><meta name="viewport" content="width=device-width,initial-scale=1"><?php wp_head(); ?></head><body <?php body_class(); ?>><?php wp_body_open(); ?><main><?php while(have_posts()): the_post(); ?><article><?php the_title("<h1>","</h1>");the_content(); ?></article><?php endwhile; ?></main><?php wp_footer(); ?></body></html>',
                'functions.php'=>'<?php defined("ABSPATH")||exit; add_action("after_setup_theme",function(){add_theme_support("title-tag");});add_action("wp_enqueue_scripts",function(){wp_enqueue_style("fxv-theme",get_stylesheet_uri(),[],filemtime(get_stylesheet_directory()."/style.css"));});'];
                foreach($files as $file=>$body)if(file_put_contents($target.'/'.$file,$body)!==strlen($body))throw new \Exception('Template write failed');
            }
            wp_clean_themes_cache();
            if(wp_get_theme($slug)->errors())throw new \Exception('Theme validation failed');
            $d=['source'=>$live,'slug'=>$slug,'base'=>$base,'key'=>$kid];
            $info=draft_info($d);
            if(!add_option('fxv_workspace',$d,'',false))throw new \Exception('Another draft exists');
            return $info;
        }catch(\Throwable $error){
            require_once ABSPATH.'wp-admin/includes/class-wp-filesystem-base.php';
            require_once ABSPATH.'wp-admin/includes/class-wp-filesystem-direct.php';
            (new \WP_Filesystem_Direct(null))->delete($target,true);
            delete_option('theme_mods_'.$slug);
            throw $error;
        }
    }
    if(!$d||$d['key']!==$kid||$live===$d['slug']||!preg_match('/^fxv-[a-f0-9]{16}$/D',$d['slug'])||$d['slug']!==$a['slug'])throw new \Exception('No matching isolated draft');
    $slug=$d['slug'];
    $root=get_theme_root($slug).'/'.$slug;
    if(is_link($root)||!is_dir($root))throw new \Exception('Invalid draft');
    if($name==='discard_theme'){
        if(!current_user_can('delete_themes')||$a['version']!==theme_state($slug)||$slug===get_template())throw new \Exception('Cannot delete this draft');
        require_once ABSPATH.'wp-admin/includes/theme.php';
        require_once ABSPATH.'wp-admin/includes/file.php';
        checked(delete_theme($slug));
        if(is_dir($root))throw new \Exception('Draft deletion failed');
        delete_option('fxv_workspace');
        return ['discarded'=>$slug];
    }
    if($name==='publish_theme'){
        if(!current_user_can('switch_themes')||$d['source']!==$live||theme_state($live)!==$d['base']||theme_state($slug)!==$a['version'])throw new \Exception('Live theme or preview changed');
        $theme=wp_get_theme($slug);
        if($theme->errors()||!$theme->is_allowed()||is_wp_error(validate_theme_requirements($slug)))throw new \Exception('Invalid theme');
        $backup=['key'=>$kid,'source'=>$live,'published'=>$slug,'base'=>$d['base']];
        if(!update_option('fxv_previous',$backup,false))throw new \Exception('Cannot create restore point');
        switch_theme($slug);
        if(get_stylesheet()!==$slug)throw new \Exception('Activation failed');
        // Core records sidebar assignments on the outgoing theme during switch_theme.
        $backup['base']=theme_state($live);
        update_option('fxv_previous',$backup,false);
        delete_option('fxv_workspace');
        return ['published'=>$slug,'previous'=>$live];
    }
    $tool=['draft_read'=>'read_file','draft_list'=>'list_files','draft_edit'=>'edit_file','draft_write'=>'write_file','draft_delete'=>'delete_file'][$name]??null;
    if(!$tool||($tool==='edit_file'&&str_ends_with($a['path'],'.php')))throw new \Exception('Unsupported draft operation');
    return theme_files($tool,$a,$slug);
}
