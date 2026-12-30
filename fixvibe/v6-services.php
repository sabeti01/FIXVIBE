<?php
namespace Fixvibe;
defined('ABSPATH')||exit;

// Host and visual QA do not accept destinations, credentials or file paths
// in MCP. The owner provisions each service separately on that installation.
function v6_service($name){
    $site=site_identity();$type=$name==='visual_check'?'qa':'host';
    $all=apply_filters('fixvibe_public_services',[],$site,get_current_user_id());
    $row=$all[$type]??null;
    if(!is_array($row)||($row['site']??null)!==$site||($row['owner']??0)!==get_current_user_id()
        ||!is_array($row['tools']??null)||!in_array($name,$row['tools'],true)
        ||!is_string($row['token']??null)||!preg_match('/^[!-~]{32,256}$/D',$row['token'])
        ||!is_string($row['origin']??null)||!preg_match('~^https://[a-z0-9-]+(?:\.[a-z0-9-]+)+$~D',$row['origin']))return null;
    return $row;
}
function v6_service_projection($v,$level=0){
    v4_require($level<7,'provider_result_too_large');
    if(is_array($v)){
        $out=[];
        foreach(array_slice($v,0,64,true) as $k=>$x){
            if(!is_int($k)&&(!preg_match('/^[a-zA-Z0-9_-]{1,64}$/D',$k)
                ||preg_match('/password|bearer|token|key|secret|path|cookie|authorization|credential|headers|owner|email|address|url/i',$k)))continue;
            $out[$k]=v6_service_projection($x,$level+1);
        }
        return $out;
    }
    if(is_string($v))return preg_match('~^(?:[a-zA-Z0-9._:-]| ){1,160}$~D',$v)?$v:'[redacted]';
    return is_int($v)||is_float($v)||is_bool($v)?$v:null;
}
function v6_remote_service($name,$args,$request,$binding=null){
    $binding??=v6_service($name);$site=site_identity();$qa=$name==='visual_check';
    v4_require($binding&&v4_uuid_ok($request),'provider_required');
    $op=$qa?'check':substr($name,5);
    $data=$qa?(['site_id'=>$site,'request_id'=>$request]+$args)
        :['site'=>$site,'operation'=>$op,'request_id'=>$request,'params'=>(object)$args];
    $r=wp_safe_remote_post($binding['origin'].($qa?'/v1/check':'/v1/host'),[
        'timeout'=>15,'redirection'=>0,'sslverify'=>true,'limit_response_size'=>65536,
        'headers'=>['Authorization'=>'Bearer '.$binding['token'],'Content-Type'=>'application/json','Accept'=>'application/json','Cache-Control'=>'no-store'],
        'body'=>wp_json_encode($data)]);
    v4_require(!is_wp_error($r)&&wp_remote_retrieve_response_code($r)===200,'provider_unavailable');
    $body=wp_remote_retrieve_body($r);
    v4_require(!str_contains($body,$binding['token']),'invalid_provider_output');
    $value=json_decode($body,true,16,JSON_THROW_ON_ERROR);
    v4_require(($value[$qa?'site_id':'site']??null)===$site,'provider_site_mismatch');
    if($qa){
        v4_require(($value['phase']??null)===$args['phase']&&($value['page_id']??null)===$args['page_id']
            &&($value['run_id']??null)===hash('sha256',$request)
            &&in_array($value['state']??null,['passed','failed'],true),'invalid_visual_result');
        return v6_service_projection(array_intersect_key($value,array_flip(['run_id','phase','state','results'])));
    }
    $read=v4_registry()[$name]['min_risk']==='R0';
    v4_require(($value['operation']??null)===$op&&($value['ok']??null)===true
        &&($read||($value['request_id']??null)===$request)
        &&in_array($value['status']??null,$read?['completed']:['pending_approval','completed'],true),'invalid_provider_receipt');
    return ['provider_status'=>$value['status'],'request_id'=>$request,'operation'=>$op,
        'data'=>v6_service_projection($value['data']??[])];
}

// Bind named resources, not free-form routes. The same REST controller
// checks object access for both the read and the reviewed change.
function v6_bindings($ability=false){
    $site=site_identity();
    $map=apply_filters($ability?'fixvibe_public_abilities':'fixvibe_public_extensions',[],$site,get_current_user_id());
    $bindings=[];
    foreach(is_array($map)?$map:[] as $alias=>$b){
        if(!is_array($b)||($b['site']??null)!==$site||($b['owner']??0)!==get_current_user_id()
            ||!preg_match('/^[a-z0-9_-]{1,60}$/D',$alias)||!in_array($b['field']??'',['label','title','description','summary','count'],true))continue;
        if($ability){
            if(!function_exists('wp_get_abilities')||!is_string($b['name']??null)||!preg_match('~^[a-z0-9-]+/[a-z0-9-]+$~D',$b['name']))continue;
            $abilityObject=wp_get_abilities()[$b['name']]??null;
            if(!$abilityObject||!method_exists($abilityObject,'get_meta')
                ||($abilityObject->get_meta()['annotations']['readonly']??false)!==true)continue;
        }else{
            if(!is_string($b['route']??null)||!preg_match('~^/([a-z0-9_-]+/v[0-9]+)/[a-z0-9_-]+$~D',$b['route'],$m)
                ||in_array(explode('/',$m[1])[0],['wp','fixvibe','wpvibe'],true)
                ||!in_array($m[1],array_map('trim',explode(',',get_option('fxv_namespaces',''))),true))continue;
        }
        $bindings[$alias]=$b;
    }
    return $bindings;
}
function v6_resource($args,$write=false){
    $b=v6_bindings()[$args['resource']]??null;
    v4_require($b&&(!$write||($b['write']??false)===true&&$b['field']!=='count'),'resource_not_bound');
    $r=new \WP_REST_Request($write?'POST':'GET',$b['route'].'/'.$args['id']);
    if($write)$r->set_body_params([$b['field']=>$args['value']]);
    $reply=rest_do_request($r);
    v4_require(!$reply->is_error()&&$reply->get_status()>=200&&$reply->get_status()<300,'resource_unavailable');
    $row=$reply->get_data();$v=$row[$b['field']]??null;
    v4_require(($row['id']??null)===$args['id']&&(is_string($v)&&strlen($v)<=1500||is_int($v)),'resource_shape');
    return ['field'=>$b['field'],'value'=>$v,'sha256'=>v4_fingerprint([$args['resource'],$args['id'],$b['route'],$b['field'],$v])];
}
function v6_ability($args){
    $b=v6_bindings(true)[$args['resource']]??null;
    v4_require((bool)$b,'ability_not_bound');
    $ability=wp_get_abilities()[$b['name']];$input=['id'=>$args['id']];
    v4_require($ability->check_permissions($input)===true,'ability_denied');
    $out=$ability->execute($input);
    v4_require(is_array($out)&&isset($out[$b['field']])&&is_scalar($out[$b['field']]),'ability_unavailable');
    return ['field'=>$b['field'],'value'=>cut_text(wp_strip_all_tags((string)$out[$b['field']]),256)];
}
