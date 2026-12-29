<?php
namespace Fixvibe;
defined('ABSPATH') || exit;
require_once __DIR__.'/operations.php';
require_once __DIR__.'/integrations.php';
require_once __DIR__.'/precision.php';
function precision_tools(){
    return catalog('management');
}
function catalog($mode){
    $set=[];
    $add=function($name,$description,$fields='',$write=false)use(&$set,$mode){
        if ($write&&$mode==='read') return;
        $props=$required=[];
        foreach(array_filter(explode(' ',$fields)) as $field){
            $id=trim($field,'?');
            if ($field===$id) $required[]=$id;
            $props[$id]=['type'=>in_array($id,['params','input'])?'object':(in_array($id,['id','limit'])?'integer':'string')];
        }
        $set[$name]=compact('name','description')+['inputSchema'=>['type'=>'object','properties'=>(object)$props,'required'=>$required,'additionalProperties'=>false],'annotations'=>['readOnlyHint'=>!$write]];
    };
    if($mode==='management'){precision_catalog($add);return $set;}
    $add('site_info','Current site, active theme, versions and REST namespaces.');
    $add('rest_api','WordPress core content REST. Route like /wp/v2/posts or /wp/v2/pages/42. GET by default. Write keys support POST PUT PATCH DELETE. Use params for query/body.','route ?method ?params',$mode!=='read');
    $add('get_page_html','Rendered body of a published post or page.','id');
    $add('audit_page','Inspect the saved content for headings, word count, links and missing image alt text.','id');
    $add('search_images','Search this site media library for images.','query ?limit');
    $add('upload_media','Upload a base64 encoded JPEG, PNG, GIF or WebP to the media library.','filename base64 ?alt',true);
    $add('discover_abilities','List registered WordPress abilities.');
    $add('get_ability_info','Get input schema for a registered ability.','name');
    $add('run_ability','Request local approval for a WordPress ability with object input.','name ?input',true);
    $add('check_approval_status','Check a submitted change by request token.','ticket');
    $add('load_skill','Read a workflow guide. Names: content, design, media. Write keys can use list or a saved site guide name.','name');
    $add('save_skill','Save a plain text site workflow after approval. Name in lowercase ASCII, numbers, underscores or dashes.','name content',true);
    $add('content_types','Show core and custom post types with their REST collection routes.');
    $add('run_wp_cli','Native reads: core version, theme list, plugin list, post list, user count, option get blogname. Management adds theme status, plugin status, post-type list, taxonomy list, role list, cron event list, comment count, db size, option get permalink_structure, option get timezone_string.','command');
    if($mode!=='read'){
        $add('list_files','Active theme source paths. Optional substring filter.','?query');
        $add('read_file','Read a theme text file and its SHA256.','path');
        $add('search_files','Find literal text in active theme files.','query');
        $add('get_file_outline','Find declarations in a theme file.','path');
        $add('write_file','Propose CSS, JS, HTML, JSON or TXT. Use sha256 from read_file or new. Requires approval.','path sha256 content',true);
        $add('edit_file','Propose one unique exact theme text replacement. Existing PHP uses the WordPress editor. Requires approval unless an administrator has temporarily authorized this exact file and connection.','path sha256 before after',true);
        $add('delete_file','Propose removal of a non-PHP theme text file. Requires approval.','path sha256',true);
        $add('activate_theme','Request activation of an installed theme by stylesheet slug.','slug',true);
        $add('flush_cache','Request a WordPress object cache flush.','',true);
        $add('create_draft_theme','Stage replacement Additional CSS for active theme, not a full theme clone.','css',true);
        $add('get_preview_url','Administrator-only preview of staged CSS.');
        $add('publish_draft_theme','Submit staged Additional CSS for approval. Supply the entire staged css again.','css',true);
        $add('delete_draft_theme','Discard staged CSS.','',true);
    }
    if($mode==='review')extra_catalog($add);
    return $set;
}
function checked($result){
    if(is_wp_error($result)) throw new \Exception($result->get_error_message());
    return $result;
}
function execute($name,$a,$kid){
    $key=get_option('fxv_keys')[$kid]??null;
    if(!owner($key)||$key['user']!==get_current_user_id()) throw new \Exception('Access revoked');
    if(!operation_allowed($key,$name))throw new \Exception('Operation disabled for this key');
    $central=!empty($key['central']);
    if($central&&!in_array($name,central_names($key),true))throw new \Exception('Outside the selected profile');
    if(in_array($name,precision_names(),true)){
        if(!$central&&!in_array($name,['connector_status','approval_status'],true)&&!management($key))throw new \Exception('Enable site management first');
        return precision($name,$a,$kid,$key);
    }
    if(in_array($name,extra_names(),true)){
        if(!$central&&!management($key))throw new \Exception('Enable site management first');
        return operations($name,$a,$kid);
    }
    $limit=max(1,min(100,$a['limit']??20));
    switch ($name){
        case 'site_info':
            return ['url'=>home_url(),'title'=>get_bloginfo('name'),'wordpress'=>get_bloginfo('version'),'theme'=>get_stylesheet(),'mode'=>$key['mode'],'fixvibe'=>'5.0.0-beta.1','access'=>management($key)?'management':(content_only($key)?'content':'local'),'namespaces'=>rest_get_server()->get_namespaces(),'additional_css'=> $key['mode']==='read'?null:wp_get_custom_css()];
        case 'rest_api':
            $method=strtoupper($a['method']??'GET');
            if(!in_array($method,['GET','POST','PUT','PATCH','DELETE'],true)||($key['mode']==='read'&&$method!=='GET')) throw new \Exception('Method disabled');
            $custom=management($key)&&preg_match('~^/wp/v2/(?:settings|themes(?:/[a-zA-Z0-9_-]+)?|plugins(?:/[a-zA-Z0-9_-]+(?:/[a-zA-Z0-9_-]+)?)?|global-styles/[0-9]+|(?:widgets|sidebars|menu-locations|block-patterns/patterns)(?:/[a-zA-Z0-9_-]+)?|(?:templates|template-parts)/[a-zA-Z0-9_-]+//[a-zA-Z0-9_-]+)$~D',$a['route']);
            if($method!=='GET'&&$a['route']==='/wp/v2/plugins/fixvibe/fixvibe')throw new \Exception('Manage FIXVIBE in wp-admin');
            foreach(get_post_types(['show_in_rest'=>true,'_builtin'=>false],'objects') as $type){
                if(!$type->public||($type->rest_namespace?:'wp/v2')!=='wp/v2'||$type->rest_controller_class!=='WP_REST_Posts_Controller')continue;
                $base=$type->rest_base?:$type->name;
                if(preg_match('~^[a-zA-Z0-9_-]+$~D',$base)&&preg_match('~^/wp/v2/'.preg_quote($base,'~').'(/[0-9]+)?$~D',$a['route']))$custom=true;
            }
            if(!$custom&&!preg_match('~^/wp/v2/(posts|pages|categories|tags|comments|media|search|types|taxonomies|statuses|blocks|templates|template-parts|navigation|menu-items|menus)(/[0-9]+(/revisions(/[0-9]+)?)?)?$~D',$a['route'])) throw new \Exception('Unsupported core route');
            $p=$a['params']??[];
            foreach ($p as $k=>$v) if((str_starts_with($k,'_')&& !($method==='GET'&&$k==='_fields'))||in_array($k,['rest_route','id'])) throw new \Exception('Reserved parameter');
            $req=new \WP_REST_Request($method,$a['route']);
            if ($method==='GET') $req->set_query_params($p); else $req->set_body_params($p);
            $public=$key['mode']==='read';
            if($public) wp_set_current_user(0);
            try{$res=rest_do_request($req);}finally{if($public)wp_set_current_user($key['user']);}
            if($res->is_error()) checked($res->as_error());
            return ['status'=>$res->get_status(),'headers'=>$res->get_headers(),'data'=>$res->get_data()];
        case 'get_page_html':case 'audit_page':
            $p=get_post($a['id']);
            if(!$p||!is_post_publicly_viewable($p)||$p->post_password||!in_array($p->post_type,['post','page'])) throw new \Exception('Public post/page required');
            if ($name==='get_page_html') {
                wp_set_current_user(0);
                try{return ['url'=>get_permalink($p),'html'=>apply_filters('the_content',$p->post_content)];}finally{wp_set_current_user($key['user']);}
            }
            $tags=new \WP_HTML_Tag_Processor($p->post_content);
            $headings=[];$links=0;$missing=0;
            while($tags->next_tag()){
                $t=$tags->get_tag();
                if(preg_match('/^H[1-6]$/',$t)) $headings[]=$t;
                if($t==='IMG'&&$tags->get_attribute('alt')===null) $missing++;
                if($t==='A') $links++;
            }
            $words=count(preg_split('/\s+/u',wp_strip_all_tags(strip_shortcodes($p->post_content)),-1,PREG_SPLIT_NO_EMPTY));
            return compact('headings','links','missing','words');
        case 'search_images':
            return execute('rest_api',['route'=>'/wp/v2/media','params'=>['search'=>$a['query'],'media_type'=>'image','per_page'=>$limit]],$kid);
        case 'upload_media':
            if(!current_user_can('upload_files')) throw new \Exception('Cannot upload');
            require_once ABSPATH.'wp-admin/includes/admin.php';
            $bytes=base64_decode($a['base64'],true);
            $file=sanitize_file_name(wp_basename($a['filename']));
            if(!$bytes||strlen($bytes)>wp_max_upload_size()||!preg_match('/^[^.]+\.(jpe?g|png|gif|webp)$/iD',$file)) throw new \Exception('Invalid image or size');
            $tmp=wp_tempnam($file);
            try{
                if(!$tmp||file_put_contents($tmp,$bytes)!==strlen($bytes)||wp_get_image_mime($tmp)!==wp_check_filetype($file)['type']) throw new \Exception('Image mismatch');
                $id=checked(media_handle_sideload(['name'=>$file,'tmp_name'=>$tmp,'error'=>0,'size'=>strlen($bytes)],0));
                if(isset($a['alt'])) update_post_meta($id,'_wp_attachment_image_alt',sanitize_text_field($a['alt']));
                return ['id'=>$id,'url'=>wp_get_attachment_url($id)];
            }finally{if($tmp&&file_exists($tmp))wp_delete_file($tmp);}
        case 'discover_abilities':case 'get_ability_info':case 'run_ability':
            if(!function_exists('wp_get_abilities')) throw new \Exception('WordPress Abilities API unavailable');
            $all=wp_get_abilities();
            if($name==='discover_abilities') return array_values(array_map(fn($x)=>$x->get_name(),$all));
            $ability=$all[$a['name']]??null;
            if(!$ability) throw new \Exception('Unknown ability');
            if($name==='get_ability_info') return ['description'=>$ability->get_description(),'schema'=>$ability->get_input_schema()];
            return checked($ability->execute($a['input']??null));
        case 'check_approval_status':
            if(!preg_match('/^[a-f0-9]{24}$/D',$a['ticket']))throw new \Exception('Invalid ticket');
            $job=get_option('fxv_job_'.$a['ticket']);
            if(!$job||$job['key']!==$kid||$job['expires']<=time())return 'unknown or expired';
            if(isset($job['scope'])&&$job['scope']!==scope_digest($key))return ['status'=>'failed','error'=>'Permissions changed'];
            if(!empty($job['management'])&&!management($key))return ['status'=>'failed','error'=>'Access revoked'];
            return $job['result']??'pending';
        case 'content_types':
            $types=[];
            foreach(get_post_types(['show_in_rest'=>true],'objects') as $type){
                $types[$type->name]=['label'=>$type->label,'route'=>rest_get_route_for_post_type_items($type->name)];
            }
            return $types;
        case 'save_skill':
            if(!preg_match('/^[a-z0-9_-]{1,60}$/D',$a['name'])||in_array($a['name'],['list','content','design','media'],true))throw new \Exception('Invalid or reserved name');
            $skills=get_option('fxv_skills',[]);
            $skills[$a['name']]=sanitize_textarea_field($a['content']);
            update_option('fxv_skills',$skills,false);
            return ['saved'=>$a['name']];
        case 'load_skill':
            $skills=$key['mode']==='read'?[]:get_option('fxv_skills',[]);
            if($a['name']==='list')return array_merge(['content','design','media'],array_keys($skills));
            if(isset($skills[$a['name']]))return $skills[$a['name']];
            return ['content'=>'GET /wp/v2/types. POST /wp/v2/posts with title, content and status draft. Verify ID and preview before publishing.','design'=>'Read additional_css in site_info. Stage full CSS, review preview as administrator, then request publication with identical CSS.','media'=>'Use search_images first, upload original licensed image and set featured_media to returned ID.'][$a['name']]??'Choose content, design or media.';
        case 'run_wp_cli':
            require_once ABSPATH.'wp-admin/includes/plugin.php';
            if(management($key)){
                global $wpdb;
                $result=match(trim($a['command'])){
                    'theme status'=>['stylesheet'=>get_stylesheet(),'template'=>get_template()],
                    'plugin status'=>array_map(fn($slug)=>['file'=>$slug,'active'=>is_plugin_active($slug),'version'=>get_plugins()[$slug]['Version']],array_keys(get_plugins())),
                    'post-type list'=>array_values(get_post_types()),'taxonomy list'=>array_values(get_taxonomies()),
                    'role list'=>wp_roles()->get_names(),'comment count'=>wp_count_comments(),
                    'cron event list'=>array_map(fn($hooks)=>array_keys($hooks),_get_cron_array()),
                    'db size'=>$wpdb->get_var($wpdb->prepare('SELECT SUM(data_length+index_length) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name LIKE %s',$wpdb->esc_like($wpdb->prefix).'%')),
                    'option get permalink_structure'=>get_option('permalink_structure'),'option get timezone_string'=>get_option('timezone_string'),
                    default=>null
                };
                if($result!==null)return $result;
            }
            return match(trim($a['command'])){
                'core version'=>get_bloginfo('version'),'theme list'=>array_keys(wp_get_themes()),'plugin list'=>array_keys(get_plugins()),
                'post list'=>get_posts(['fields'=>'ids','numberposts'=>100,'post_status'=>'publish']),'user count'=>count_users()['total_users'],'option get blogname'=>get_bloginfo('name'),
                default=>throw new \Exception('Unsupported command')
            };
        case 'create_draft_theme':case 'publish_draft_theme':case 'get_preview_url':case 'delete_draft_theme':
            if(!current_user_can('edit_theme_options')) throw new \Exception('Theme access denied');
            $d=get_option('fxv_design');
            if($name==='create_draft_theme'){
                if(str_contains($a['css'],'<'))throw new \Exception('CSS only');
                $d=['key'=>$kid,'css'=>$a['css'],'theme'=>get_stylesheet(),'base'=>hash('sha256',wp_get_custom_css()),'token'=>bin2hex(random_bytes(16))];
                update_option('fxv_design',$d,false);
            }
            if(!$d||$d['theme']!==get_stylesheet()||$d['key']!==$kid)throw new \Exception('No matching CSS draft');
            if($name==='delete_draft_theme')return delete_option('fxv_design');
            if($name==='publish_draft_theme'){
                if($a['css']!==$d['css']||hash('sha256',wp_get_custom_css())!==$d['base'])throw new \Exception('CSS changed. Stage it again.');
                $id=checked(wp_update_custom_css_post($d['css']))->ID;
                delete_option('fxv_design');return $id;
            }
            return add_query_arg('fxv_preview',$d['token'],home_url('/'));
        case 'activate_theme':
            if(!management($key)||!current_user_can('switch_themes')||!preg_match('/^[a-zA-Z0-9_-]+$/D',$a['slug']))throw new \Exception('Theme switch denied');
            $theme=wp_get_theme($a['slug']);
            if(!$theme->exists()||$theme->errors()||!$theme->is_allowed()||is_wp_error(validate_theme_requirements($a['slug'])))throw new \Exception('Theme unavailable');
            $old=get_stylesheet();
            switch_theme($a['slug']);
            if(get_stylesheet()!==$a['slug'])throw new \Exception('Switch failed');
            return ['previous'=>$old,'active'=>get_stylesheet()];
        case 'flush_cache':
            if((!$central&&!management($key))||is_multisite()||!current_user_can('manage_options'))throw new \Exception('Cache flush denied');
            return ['flushed'=>wp_cache_flush()];
        default:
            if(!management($key)&&in_array($name,['edit_file','write_file','delete_file'],true)&&!preg_match('~(?:^|/)[\w-]+(?:\.min)?\.(js|css)$~D',$a['path']))throw new \Exception('Requires site management');
            return theme_files($name,$a);
    }
}
add_action('template_redirect',function(){
    if(!isset($_GET['fxv_preview'])||!current_user_can('manage_options'))return;
    $d=get_option('fxv_design');
    if(!$d||$d['theme']!==get_stylesheet()||$d['token']!==$_GET['fxv_preview']||!owner(get_option('fxv_keys',[])[$d['key']]??null))return;
    nocache_headers();
    add_filter('wp_get_custom_css',fn()=>$d['css'],999);
});
require_once __DIR__.'/files.php';
