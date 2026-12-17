<?php
/**
 * Plugin Name: FIXVIBE
 * Description: اتصال مستقیم ابزارهای MCP به وردپرس، مدیریت دسترسی و بازبینی تغییرات
 * Version: 2.1.0-beta.1
 * Requires PHP: 8.0
 * Requires at least: 6.4
 * Author: FIXAM
 * License: GPL-2.0-or-later
 */
namespace Fixvibe;
defined('ABSPATH') || exit;
require_once __DIR__.'/tools.php';
require_once __DIR__.'/web.php';
require_once __DIR__.'/panel.php';require_once __DIR__.'/pair.php';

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
    register_rest_route('fixvibe/v1','/mcp',[
        'methods'=>'POST','permission_callback'=>fn($r)=>authenticate($r)?true:new \WP_Error('fxv_auth','HTTPS and a valid FIXVIBE bearer key required. Browser origins are disabled.',['status'=>401]),
        'callback'=>__NAMESPACE__.'\rpc'
    ]);
});
function rpc($r){
    $kid=authenticate($r);
    if (!$kid) return new \WP_Error('fxv_auth','Invalid key',['status'=>401]);
    $key=get_option('fxv_keys')[$kid];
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
            'capabilities'=>['tools'=>(object)[]],'serverInfo'=>['name'=>'FIXVIBE','version'=>'2.1.0-beta.1']]];
    }
    if ($method==='ping') return $base+['result'=>(object)[]];
    $tools=catalog($key['mode']);
    if ($method==='tools/list') return $base+['result'=>['tools'=>array_values($tools)]];
    if ($method!=='tools/call') return $error(-32601,'Method not found');
    $name=$q['params']['name']??'';
    $args=$q['params']['arguments']??[];
    if (!is_string($name)||!isset($tools[$name])||!is_array($args)) return $error(-32602,'Unknown or disabled tool');
    if(!empty($key['product'])){
        if(!in_array($name,['site_info','rest_api','audit_page','search_images','check_approval_status'],true))return $error(-32602,'Disabled for product');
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
        foreach ($spec['required'] as $field) if (!isset($args[$field])) throw new \Exception("Missing $field");
        foreach ($args as $field=>$val){
            $type=((array)$spec['properties'])[$field]['type']??'';
            if (!match($type){'string'=>is_string($val),'integer'=>is_int($val),'object'=>is_array($val),default=>false}) throw new \Exception("Invalid $field");
        }
        $write=$name==="rest_api" ? strtoupper($args["method"]??"GET")!=="GET" : !$tools[$name]["annotations"]["readOnlyHint"];
        if ($write && $key['mode']==='read') throw new \Exception('Read-only key');
        if ($write && ($key['mode']==='review'||in_array($name,['run_ability','write_file','edit_file','delete_file','publish_draft_theme','save_skill'],true))){
            if (strlen(wp_json_encode($args))>2000000) throw new \Exception('Review payload too large');
            $id=bin2hex(random_bytes(12));
            $job=['key'=>$kid,'tool'=>$name,'args'=>$args,'expires'=>time()+DAY_IN_SECONDS];
            if(in_array($name,['write_file','edit_file','delete_file','publish_draft_theme'],true))$job['theme']=get_stylesheet();
            if (!add_option('fxv_job_'.$id,$job,'',false)) throw new \Exception('Queue unavailable');
            wp_schedule_single_event($job['expires'],'fxv_expire',[$id]);
            $out=['pending_approval'=>$id,'message'=>'Review in WordPress > FIXVIBE. No changes applied yet.'];
        }else $out=execute($name,$args,$kid);
    }catch(\Throwable $e){$failed=true;$out=['error'=>$e->getMessage()];}
    finally{wp_set_current_user($prev);}
    log_event($key['name'],$name.($failed?' ×':(isset($out['pending_approval'])?' • در انتظار تأیید':' ✓')));
    return $base+['result'=>['isError'=>$failed,'content'=>[['type'=>'text','text'=>wp_json_encode($out,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES|JSON_INVALID_UTF8_SUBSTITUTE)]]]];
}
function jobs(){
    global $wpdb;
    return $wpdb->get_col($wpdb->prepare("SELECT option_name FROM $wpdb->options WHERE option_name LIKE %s",$wpdb->esc_like('fxv_job_').'%'));
}
add_action('fxv_expire',function($id){delete_option('fxv_job_'.$id);});
function deactivate(){clear_pairs();
    delete_option('fxv_keys');
    foreach(jobs() as $option) delete_option($option);
    wp_unschedule_hook('fxv_expire');
    delete_option('fxv_design');
}
register_deactivation_hook(__FILE__,__NAMESPACE__.'\deactivate');



