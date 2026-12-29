<?php
namespace Fixvibe;
defined('ABSPATH')||exit;
require_once __DIR__.'/workspace.php';

function extra_catalog($add){
    $add('clone_theme','Copy active stylesheet directory and theme settings to an isolated installed theme. Single site only.','',true);
    $add('create_classic_theme','Create a minimal classic theme as an inactive draft.','title',true);
    $add('theme_status','Live and draft versions, rollback target and optional php_draft.slug for inert PHP editing. Publish PHP only in the WordPress FIXVIBE panel.');
    $add('draft_list','List text files for the exact draft slug.','slug ?query');
    $add('draft_read','Read an isolated draft file with hash.','slug path');
    $add('draft_write','Create (sha256 new) or fully replace draft text. PHP requires the private php_draft.slug and administrator consent.','slug path sha256 content',true);
    $add('draft_edit','Replace one exact match in draft text. For existing PHP use only php_draft.slug from theme_status. Never executes PHP.','slug path sha256 before after',true);
    $add('draft_batch','Save up to 32 private PHP changes atomically.','slug input',true);
    $add('draft_delete','Delete draft text by hash. PHP requires the private php_draft.slug and administrator consent.','slug path sha256',true);
    $add('publish_theme','Switch to the reviewed draft slug and version. Retains previous theme.','slug version',true);
    $add('restore_theme','Switch back to previous slug using current live version.','slug version',true);
    $add('discard_theme','Remove an unpublished FIXVIBE draft by slug and version.','slug version',true);
    $add('list_backups','List saved file versions for the active theme.');
    $add('restore_file','Restore a backed up non-PHP file. Supply backup digest and current hash or new.','path backup sha256',true);
    $add('package_update','Update an installed plugin or theme to the release offered by WordPress. Use kind plugin or theme and installed plugin filename or stylesheet slug.','kind slug',true);
    $add('install_theme','Install a theme from WordPress.org by slug without activating.','slug',true);
    $add('elementor_read','Read an Elementor document and its content hash.','id');
    $add('elementor_edit','Update settings of one Elementor element by element ID. Supply JSON object input.','id element sha256 input',true);
    $add('elementor_layout','Replace an existing Elementor layout using input.elements and a current document hash.','id sha256 input',true);
    $add('elementor_restore','Restore the last FIXVIBE Elementor layout backup, checking current document digest.','id sha256',true);
    $add('elementor_widgets','List available Elementor widget names.');
    $add('snippet_list','List managed CSS snippets and hashes.');
    $add('snippet_save','Store or update an inactive site CSS snippet. Use current hash or new.','slug css sha256',true);
    $add('snippet_state','Enable, disable or delete one CSS snippet.','slug action sha256',true);
    $add('search_online','Search Wikimedia Commons images and license metadata. Check rights before use.','query ?limit');
    $add('import_image','Import a Wikimedia Commons image by file title with source metadata.','title ?alt',true);
    $add('rest_routes','List core REST routes plus site administrator enabled plugin namespaces.');
    $add('extension_read','GET an administrator-enabled plugin REST resource.','route ?params');
    $add('extension_change','Propose a change on an administrator-enabled REST namespace.','route method ?params',true);
    $add('maintenance','Request one native operation: rewrite flush, transient clean, comment trash, comment approve, post trash, post restore, revision restore. Supply id for record operations.','command ?id',true);
}
function extra_names(){
    $names=[];
    extra_catalog(function($n)use(&$names){$names[]=$n;});
    return $names;
}
function operations($n,$a,$kid){
    if(in_array($n,['clone_theme','create_classic_theme','theme_status','publish_theme','restore_theme','discard_theme'],true)||str_starts_with($n,'draft_'))return workspace($n,$a,$kid);
    if(str_starts_with($n,'elementor_'))return elementor_operation($n,$a,!empty(get_option('fxv_keys',[])[$kid]['central']));
    if(str_starts_with($n,'snippet_'))return snippets($n,$a);
    if(in_array($n,['search_online','import_image'],true))return commons($n,$a);
    if(in_array($n,['package_update','install_theme'],true))return packages($n,$a);
    if($n==='maintenance')return maintenance($a);
    if($n==='list_backups'||$n==='restore_file'){
        $rows=[];
        foreach(get_option('fxv_backups',[]) as [$slug,$path,$time,$data]){
            if($slug!==get_stylesheet())continue;
            $bytes=base64_decode($data,true);
            $backup=hash('sha256',$bytes);
            $rows[]=compact('path','backup','time');
            if($n==='restore_file'&&$path===$a['path']&&$backup===$a['backup'])return theme_files('write_file',['path'=>$path,'sha256'=>$a['sha256'],'content'=>$bytes]);
        }
        if($n==='restore_file')throw new \Exception('Backup unavailable');
        return $rows;
    }
    $allowed=array_filter(array_map('trim',explode(',',get_option('fxv_namespaces',''))));
    if($n==='rest_routes')return ['core'=>array_values(array_filter(array_keys(rest_get_server()->get_routes()),fn($r)=>str_starts_with($r,'/wp/v2/'))),'extensions'=>array_values($allowed)];
    $method=$n==='extension_read'?'GET':$a['method'];
    $route=$a['route'];
    if(!preg_match('~^/([a-z0-9_-]+/v[0-9]+)(?:/[a-zA-Z0-9_-]+)+$~D',$route,$m)||!in_array($m[1],$allowed,true)||in_array(explode('/',$m[1])[0],['wp','fixvibe','wpvibe'],true)||($n!=='extension_read'&&!in_array($method,['POST','PUT','PATCH','DELETE'],true)))throw new \Exception('Namespace or method not enabled');
    $p=$a['params']??[];
    foreach($p as $k=>$v)if(str_starts_with($k,'_')||in_array($k,['rest_route','id'],true))throw new \Exception('Reserved parameter');
    $r=new \WP_REST_Request($method,$route);
    if($method==='GET')$r->set_query_params($p);else $r->set_body_params($p);
    $res=rest_do_request($r);
    if($res->is_error())checked($res->as_error());
    return ['status'=>$res->get_status(),'data'=>$res->get_data()];
}
function maintenance($a){
    $id=absint($a['id']??0);
    $cmd=$a['command'];
    if($cmd==='rewrite flush'){flush_rewrite_rules(false);return ['flushed'=>true];}
    if($cmd==='transient clean'&&!is_multisite()){delete_expired_transients();return ['expired_only'=>true];}
    if(!$id)throw new \Exception('Record ID required');
    if(in_array($cmd,['comment trash','comment approve'],true)&&current_user_can('edit_comment',$id)){
        $ok=$cmd==='comment trash'?wp_trash_comment($id):wp_set_comment_status($id,'approve');
    }elseif($cmd==='post trash'&&EMPTY_TRASH_DAYS&&current_user_can('delete_post',$id))$ok=wp_trash_post($id);
    elseif($cmd==='post restore'&&current_user_can('edit_post',$id))$ok=wp_untrash_post($id);
    elseif($cmd==='revision restore'&&($parent=wp_is_post_revision($id))&&current_user_can('edit_post',$parent))$ok=wp_restore_post_revision($id);
    if(empty($ok)||is_wp_error($ok))throw new \Exception('Operation unavailable');
    return compact('cmd','id');
}
function packages($n,$a){
    $slug=$a['slug'];
    $kind=$n==='install_theme'?'theme':$a['kind'];
    if(is_multisite()||!in_array($kind,['plugin','theme'],true)||!current_user_can(($n==='install_theme'?'install_':'update_').$kind.'s')||!wp_is_file_mod_allowed('fixvibe'))throw new \Exception('Package management unavailable');
    require_once ABSPATH.'wp-admin/includes/admin.php';
    require_once ABSPATH.'wp-admin/includes/class-wp-upgrader.php';
    if(get_filesystem_method()!=='direct')throw new \Exception('Configure managed filesystem in WordPress first');
    $skin=new \Automatic_Upgrader_Skin();
    if($kind==='plugin'){
        if(!isset(get_plugins()[$slug])||$slug==='fixvibe/fixvibe.php')throw new \Exception('Invalid plugin target');
        wp_update_plugins();
        $result=(new \Plugin_Upgrader($skin))->upgrade($slug);
    }else{
        if(!preg_match('/^[a-z0-9_-]+$/D',$slug))throw new \Exception('Invalid theme slug');
        $up=new \Theme_Upgrader($skin);
        if($n==='install_theme'){
            if(wp_get_theme($slug)->exists())throw new \Exception('Theme already installed');
            $api=checked(themes_api('theme_information',['slug'=>$slug]));
            if(($api->slug??'')!==$slug||!str_starts_with($api->download_link,'https://downloads.wordpress.org/theme/'))throw new \Exception('Invalid package');
            $result=$up->install($api->download_link);
        }else{
            if(!wp_get_theme($slug)->exists())throw new \Exception('Unknown theme');
            wp_update_themes();
            $result=$up->upgrade($slug);
        }
    }
    if(!checked($result))throw new \Exception('Update unavailable or failed');
    return compact('kind','slug');
}
