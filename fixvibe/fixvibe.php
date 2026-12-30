<?php
/**
 * Plugin Name: FIXVIBE
 * Description: اتصال مستقیم ابزارهای MCP به وردپرس، مدیریت دسترسی و بازبینی تغییرات
 * Version: 7.0.0-rc.1
 * Requires PHP: 8.0
 * Requires at least: 6.4
 * Author: FIXAM
 * Text Domain: fixvibe
 * Plugin URI: https://github.com/sabeti01/FIXVIBE
 * Update URI: https://fixvibe-connect.fixam01.chatgpt.site/updates/fixvibe
 * License: GPL-2.0-or-later
 */
namespace Fixvibe;
defined('ABSPATH') || exit;
require_once __DIR__.'/updates.php';
require_once __DIR__.'/tools.php';
require_once __DIR__.'/profiles.php';
require_once __DIR__.'/web.php';
require_once __DIR__.'/panel.php';require_once __DIR__.'/pair.php';
require_once __DIR__.'/v4-public.php';

function log_event($label,$event){
    $log=get_option('fxv_events',[]);
    array_unshift($log,[time(),$label,$event]);
    update_option('fxv_events',array_slice($log,0,100),false);
}
function owner($key){
    return $key && $key['until']>time() && user_can($key['user'],'manage_options');
}
function authenticate($request){
    if (!is_ssl() || $request->get_header('origin')) return false;
    $auth=$request->get_header('authorization')??'';
    if($auth==='' && $request->get_header('x-fixvibe-key'))$auth='Bearer '.$request->get_header('x-fixvibe-key');
    if (!preg_match('/^Bearer fxv_([a-f0-9]{16})_([a-f0-9]{64})$/i',$auth,$m)) return false;
    $key=get_option('fxv_keys',[])[$m[1]]??null;
    return owner($key) && hash_equals($key['hash'],hash('sha256',$m[2])) ? $m[1] : false;
}
add_action('rest_api_init',function(){
    register_rest_route('fixvibe/v1','/mcp',[
        'methods'=>'GET','permission_callback'=>'__return_true',
        'callback'=>fn()=>new \WP_REST_Response(null,405,['Allow'=>'POST'])
    ]);
    register_rest_route('fixvibe/v1','/verify',[
        'methods'=>'GET','permission_callback'=>fn($r)=>!!authenticate($r),
        'callback'=>fn()=>new \WP_REST_Response(['verified'=>true],200,['Cache-Control'=>'private, no-store'])
    ]);
    foreach(['/mcp','/intent'] as $path)register_rest_route('fixvibe/v1',$path,[
        'methods'=>'POST','permission_callback'=>fn($r)=>authenticate($r)?true:new \WP_Error('fxv_auth','HTTPS and a valid FIXVIBE bearer key required. Browser origins are disabled.',['status'=>401]),
        'callback'=>__NAMESPACE__.'\rpc'
    ]);
});
function management($key){
    return empty($key['central']) && !empty($key['product']) && !empty($key['management']) && $key['mode']==='review';
}
function content_only($key){
    return !empty($key['product']) && !management($key);
}
function managed_catalog(){
    return catalog('review')+precision_tools();
}
function operation_allowed($key,$name){
    return !isset($key['enabled'])||in_array($name,['connector_status','approval_status','check_approval_status','site_info'],true)||in_array($name,$key['enabled'],true);
}
// Public connections never proxy arbitrary REST calls or return full administrative responses.
function central_target($args){
    if(!preg_match('~^/wp/v2/(posts|pages)(?:/([1-9][0-9]{0,17}))?$~D',$args['route']??'',$m))throw new \Exception('Unsupported route');
    return [$m[1]==='posts'?'post':'page',isset($m[2])?(int)$m[2]:0];
}
function central_public($post,$type){
    return $post&&$post->post_type===$type&&$post->post_status==='publish'&&$post->post_password===''&&is_post_publicly_viewable($post);
}
function central_read($args){
    [$type,$id]=central_target($args);
    $params=$args['params']??[];
    $search=$params['search']??'';
    $page=$params['page']??1;
    $limit=$params['per_page']??10;
    if(($id&&$params)||array_diff_key($params,array_flip(['search','page','per_page']))||!is_string($search)||strlen($search)>512||
        !is_int($limit)||$limit<1||$limit>20||!is_int($page)||$page<1||$page>10000)throw new \Exception('Invalid public query');
    $query=['post_type'=>$type,'post_status'=>'publish','has_password'=>false,'posts_per_page'=>$limit,'paged'=>$page,
        'ignore_sticky_posts'=>true,'no_found_rows'=>true,'suppress_filters'=>false];
    if($id)$query['post__in']=[$id];
    if($search!=='')$query['s']=sanitize_text_field($search);
    $rows=[];
    foreach(get_posts($query) as $post){
        if(!central_public($post,$type)||($id&&$id!==$post->ID))continue;
        $text=static fn($s)=>wp_strip_all_tags(strip_shortcodes($s));
        $row=['id'=>$post->ID,'title'=>$text($post->post_title),'excerpt'=>$text($post->post_excerpt),'status'=>'publish','link'=>get_permalink($post)];
        if($id)$row['content']=$text($post->post_content);
        $rows[]=$row;
    }
    if($id&&!$rows)throw new \Exception('Public content unavailable');
    return ['status'=>200,'data'=>$id?$rows[0]:$rows];
}
function central_proposal($args){
    [$type,$id]=central_target($args);
    $p=$args['params']??[];
    if(($args['method']??'')!=='POST'||!is_array($p)||array_diff_key($p,array_flip(['title','content','excerpt','status']))||
        ($id&&array_key_exists('status',$p))||(!$id&&array_key_exists('status',$p)&&$p['status']!=='draft'))throw new \Exception('Unsupported proposal');
    if($id&&(!central_public(get_post($id),$type)||!current_user_can('edit_post',$id)))throw new \Exception('Public content unavailable');
    if(!$id&&!current_user_can(get_post_type_object($type)->cap->create_posts))throw new \Exception('Drafts unavailable');
    $allowed=array_fill_keys(['p','h2','h3','h4','br','strong','em','ul','ol','li','blockquote'],[]);
    $allowed['a']=['href'=>true,'title'=>true];
    $clean=[];
    foreach(['title','content','excerpt'] as $field){
        if(!array_key_exists($field,$p))continue;
        $v=$p[$field];
        if(!is_string($v)||strlen($v)>100000)throw new \Exception('Invalid proposal field');
        $v=str_replace('[','&#91;',preg_replace('/<!--.*?-->/s','',$v));
        $clean[$field]=$field==='title'?sanitize_text_field($v):wp_kses($v,$allowed,['https','http']);
    }
    if(!$clean||(!$id&&!trim(implode('',$clean))))throw new \Exception('Empty proposal');
    if(!$id)$clean['status']='draft';
    $args['params']=$clean;
    return $args;
}
function central_result($name,$data,$key){
    $profile=$key['profile']??'content';
    if($name==='site_info')return ['central'=>true,'profile'=>$profile]+array_intersect_key($data,array_flip(['url','title','fixvibe','mode','access']));
    if($name==='connector_status')return ['central'=>true,'profile'=>$profile,'allowed_tools'=>central_names($key)]+array_intersect_key($data,array_flip(['site','fixvibe','read','review','management','draft_direct','scope_epoch','expires']));
    if($name==='elementor_read')$data['elements']=central_elements($data['elements']);
    if($name==='check_approval_status'&&is_array($data)){
        $out=['status'=>$data['status']??'unknown'];
        if($out['status']==='applied')$out['data']=central_receipt($data['data']??[]);
        return $out;
    }
    return $data;
}
// A private client can request one fixed, read-only projection of an existing
// result. The ordinary catalog and execute() still gate both operations.
function private_observation($kid,$key,$tools,$name,$args,$out,$hint){
    if(!is_array($hint)||!is_array($out)||!empty($key['central'])||!management($key))return $out;
    $kind=$hint['kind']??'';
    if($kind==='first_slice'&&$name==='search_files'&&isset($out[0][0],$out[0][1],$tools['read_slice'])){
        [$path,$line]=$out[0];
        $slice=execute('read_slice',['path'=>$path,'input'=>['query'=>$args['query'],'start'=>$line,'limit'=>2]],$kid);
        $more=array_map(static fn($v)=>[$v[0],$v[1]],array_slice($out,1,4));
        return ['fxv_observation'=>$kind,'matches'=>count($out),'more'=>$more]+$slice;
    }
    if($kind!=='approved'||$name!=='check_approval_status'||($out['status']??'')!=='applied')return $out;
    if(count(array_intersect_key($hint,array_flip(['id','path','route'])))!==1)return $out;
    $q=$hint['query']??'';
    if(!is_string($q)||strlen($q)>1024)return $out;
    if(is_string($hint['path']??null)&&isset($tools['read_slice'])){
        $data=execute('read_slice',['path'=>$hint['path'],'input'=>['query'=>$q,'limit'=>3]],$kid);
    }elseif(is_int($hint['id']??null)&&$hint['id']>0&&isset($tools['document_slice'])){
        $data=execute('document_slice',['id'=>$hint['id'],'input'=>['kind'=>'elementor','query'=>$q,'limit'=>2]],$kid);
    }elseif(is_string($hint['route']??null)&&preg_match('~^/wp/v2/(posts|pages)/[1-9][0-9]*$~D',$hint['route'])&&isset($tools['rest_api'])){
        $data=execute('rest_api',['method'=>'GET','route'=>$hint['route'],'params'=>['_fields'=>'id,title,status']],$kid);
    }else return $out;
    return ['fxv_observation'=>$kind,'status'=>'applied','change_id'=>$out['data']['change_id']??null,'observed'=>$data];
}
function rpc($r){
    $kid=authenticate($r);
    if (!$kid) return new \WP_Error('fxv_auth','Invalid key',['status'=>401]);
    $key=get_option('fxv_keys')[$kid];
    if(isset($key['v4'])||($key['profile']??'')==='public_v4')return v4_rpc($r,$kid,$key);
    $central=!empty($key['central']);
    if($central&&(!content_only($key)||$key['mode']!=='review'||!isset(central_profiles()[$key['profile']??'content'])))return new \WP_Error('fxv_auth','Invalid central scope',['status'=>403]);
    $q=$r->get_json_params();
    $base=['jsonrpc'=>'2.0','id'=>$q['id']??null];
    $error=fn($n,$s)=>$base+['error'=>['code'=>$n,'message'=>$s]];
    if (($q['jsonrpc']??'')!=='2.0'||!is_string($q['method']??null)) return $error(-32600,'Invalid request');
    $method=$q['method'];
    if (str_starts_with($method,'notifications/')) return new \WP_REST_Response(null,202);
    if ($method==='initialize'){
        $v=$q['params']['protocolVersion']??'';
        log_event($key['name'],'اتصال MCP');
        return $base+['result'=>['protocolVersion'=>in_array($v,['2025-11-25','2025-06-18','2025-03-26'],true)?$v:'2025-06-18',
            'capabilities'=>['tools'=>(object)[]],'serverInfo'=>['name'=>'FIXVIBE','version'=>'7.0.0-rc.1']]];
    }
    if ($method==='ping') return $base+['result'=>(object)[]];
    $tools=catalog($key['mode']);
    if(!management($key)){
        unset($tools['activate_theme'],$tools['flush_cache']);
        foreach(extra_names() as $extra)unset($tools[$extra]);
    }
    if(management($key))$tools+=precision_tools();
    else $tools+=array_intersect_key(precision_tools(),array_flip(['connector_status','approval_status']));
    foreach(array_keys($tools) as $op)if(!operation_allowed($key,$op))unset($tools[$op]);
    if(content_only($key))$tools=array_intersect_key($tools,array_flip(['site_info','rest_api','audit_page','search_images','check_approval_status','connector_status','approval_status']));
    if($central){
        $tools=array_intersect_key(managed_catalog(),array_flip(central_names($key)));
        if(isset($tools['rest_api'])){
            $tools['rest_api']['description']='Read public posts or pages and propose reviewed title, content or excerpt changes. New content is draft only.';
            if(($key['profile']??'content')==='read'){
                $tools['rest_api']['annotations']['readOnlyHint']=true;
                $tools['rest_api']['description']='GET public posts or pages only.';
            }
        }
    }
    if ($method==='tools/list'){
        foreach($tools as $tname=>&$tool){
            if($tool['annotations']['readOnlyHint'])continue;
            $fields=$tool['inputSchema']['properties'];
            $fields->site_id=['type'=>'string','description'=>'Exact destination','enum'=>[site_identity()]];
            $fields->request_id=['type'=>'string','description'=>'A stable UUID for this change. Reuse it on retry.'];
            if($tname!=='rest_api')array_push($tool['inputSchema']['required'],'site_id','request_id');
            else $tool['description'].=' Writes require site_id and request_id.';
            $tool['annotations']['destructiveHint']=true;
        }
        unset($tool);
        return $base+['result'=>['tools'=>array_values($tools)]];
    }
    if ($method!=='tools/call') return $error(-32601,'Method not found');
    $name=$q['params']['name']??'';
    $args=$q['params']['arguments']??[];
    if (!is_string($name)||!isset($tools[$name])||!is_array($args)) return $error(-32602,'Unknown or disabled tool');
    if(content_only($key)){
        if(!$central&&!in_array($name,['site_info','rest_api','audit_page','search_images','check_approval_status','connector_status','approval_status'],true))return $error(-32602,'Disabled for product');
        if($name==='rest_api'){
            $route=$args['route']??'';$verb=$args['method']??'GET';
            if(!is_string($route)||!preg_match('~^/wp/v2/(posts|pages)(/[0-9]+)?$~D',$route)||!in_array($verb,['GET','POST'],true))return $error(-32602,'Content only');
        }
    }
    $prev=get_current_user_id();
    $failed=false;
    try{
        wp_set_current_user($key['user']);
        $spec=$tools[$name]['inputSchema'];
        $target=$q['params']['site_id']??null;
        $intent=$q['params']['request_id']??null;
        if(!$tools[$name]['annotations']['readOnlyHint']){
            if(isset($args['site_id'])&&$target!==null&&$target!==$args['site_id'])throw new \Exception('Conflicting site ID');
            if(isset($args['request_id'])&&$intent!==null&&$intent!==$args['request_id'])throw new \Exception('Conflicting request ID');
            $target??=$args['site_id']??null;
            $intent??=$args['request_id']??null;
            unset($args['site_id'],$args['request_id']);
        }
        foreach ($spec['required'] as $field) if (!isset($args[$field])) throw new \Exception("Missing $field");
        foreach ($args as $field=>$val){
            $type=((array)$spec['properties'])[$field]['type']??'';
            if (!match($type){'string'=>is_string($val),'integer'=>is_int($val),'object'=>is_array($val),default=>false}) throw new \Exception("Invalid $field");
        }
        $write=$name==="rest_api" ? strtoupper($args["method"]??"GET")!=="GET" : !$tools[$name]["annotations"]["readOnlyHint"];
        if ($write && $key['mode']==='read') throw new \Exception('Read-only key');
        if($central)$args=central_checked($name,$args,$kid,$key,$write);
        $quick=management($key)&&!empty($key['quick'])&&$name==='rest_api'&&($args['method']??'')==='POST'
            &&in_array($args['route'],['/wp/v2/posts','/wp/v2/pages'],true)&&($args['params']['status']??'')==='draft'
            &&!array_diff(array_keys($args['params']),['title','content','excerpt','status'])
            &&is_string($args['params']['title']??'')&&is_string($args['params']['content']??'')&&is_string($args['params']['excerpt']??'');
        if($quick)foreach(['title','content','excerpt'] as $field)if(isset($args['params'][$field]))$args['params'][$field]=wp_kses_post($args['params'][$field]);
        if(($write||$target!==null)&&$target!==site_identity())throw new \Exception('Missing or unexpected destination');
        if ($write){
            $review=!$quick&&($key['mode']==='review'||in_array($name,['run_ability','write_file','edit_file','delete_file','publish_draft_theme','save_skill'],true));
            $out=submit_write($name,$args,$kid,$key,$intent,$central||$review);
        }elseif($central&&$name==='rest_api'){
            wp_set_current_user(0);
            $out=central_read($args);
        }else{
            $out=execute($name,$args,$kid);
            if($central)$out=central_result($name,$out,$key);
            elseif(isset($q['params']['observe']))$out=private_observation($kid,$key,$tools,$name,$args,$out,$q['params']['observe']);
        }
    }catch(\Throwable $e){$failed=true;$out=['error'=>$central?'Public content unavailable or request denied.':$e->getMessage()];}
    finally{wp_set_current_user($prev);}
    log_event($key['name'],$name.($failed?' ×':(isset($out['pending_approval'])?' • در انتظار تأیید':' ✓')));
    return $base+['result'=>['isError'=>$failed,'content'=>[['type'=>'text','text'=>wp_json_encode($out,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES|JSON_INVALID_UTF8_SUBSTITUTE)]]]];
}
function jobs(){
    global $wpdb;
    return $wpdb->get_col($wpdb->prepare("SELECT option_name FROM $wpdb->options WHERE option_name LIKE %s",$wpdb->esc_like('fxv_job_').'%'));
}
add_action('fxv_expire',function($id){delete_option('fxv_job_'.$id);delete_option('fxv_lock_'.$id);});
function deactivate(){clear_pairs();delete_option('fxv_trusted_edit');
    delete_option(PHP_DRAFT_OPTION);
    foreach((array)get_option('fxv_keys',[]) as $entry)if(isset($entry['user']))v5_forget_rules($entry['user']);
    wp_unschedule_hook('fxv_v4_gc');
    delete_option('fxv_keys');
    foreach(jobs() as $option) delete_option($option);
    wp_unschedule_hook('fxv_expire');
    delete_option('fxv_design');
}
register_deactivation_hook(__FILE__,__NAMESPACE__.'\deactivate');
