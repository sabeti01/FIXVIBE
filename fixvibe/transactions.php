<?php
namespace Fixvibe;
defined('ABSPATH')||exit;
function site_identity(){
    // REST may be served at the public root while site_url() includes /wp.
    $uri=wp_parse_url(rest_url('fixvibe/v1/mcp'));
    $path=$uri['path']??'';
    $base=isset($uri['query'])?preg_replace('~/index\.php$~','/',$path):preg_replace('~/wp-json/fixvibe/v1/mcp$~','/',$path);
    return strtolower($uri['host']).rtrim($base,'/');
}
function stable_args($value){
    if(is_array($value)){
        if($value!==[]&&array_keys($value)!==range(0,count($value)-1))ksort($value);
        foreach($value as $k=>$v)$value[$k]=stable_args($v);
    }
    return $value;
}
function request_token($kid,$id){
    if(!is_string($id)||!preg_match('/^[a-zA-Z0-9._:-]{8,128}$/D',$id))throw new \Exception('Invalid request ID');
    return hash('sha256',serialize([site_identity(),$kid,$id]));
}
function scope_digest($key){
    $scope=[site_identity(),$key['user'],$key['mode'],management($key),$key['epoch']??0];
    // Older unprofiled keys keep their existing content-only approval receipts.
    if(!empty($key['central'])&&isset($key['profile']))$scope[]=$key['profile'];
    return hash('sha256',serialize($scope));
}
function raw_option($option){
    global $wpdb;
    return maybe_unserialize($wpdb->get_var($wpdb->prepare("SELECT option_value FROM $wpdb->options WHERE option_name=%s",$option)));
}
// A plain unique insert cannot replace another request's reservation.
function claim_option($option,$value){
    global $wpdb;
    $prev=$wpdb->suppress_errors();
    try{
        $ok=$wpdb->insert($wpdb->options,['option_name'=>$option,'option_value'=>maybe_serialize($value),'autoload'=>'no']);
    }finally{$wpdb->suppress_errors($prev);}
    if($ok){wp_cache_delete('notoptions','options');wp_cache_delete($option,'options');}
    return (bool)$ok;
}
function lock_mutation(){
    return v4_lock();
}
function unlock_mutation($id){
    v4_unlock($id);
}
function request_lookup($kid,$key,$id){
    $rec=raw_option('fxv_req_'.request_token($kid,$id));
    if(!$rec||$rec['scope']!==scope_digest($key)||$rec['until']<=time())return ['state'=>'unknown'];
    return ['state'=>$rec['state'],'ticket'=>$rec['response']['pending_approval']??null];
}
function start_write($kid,$key,$id,$tool,$args){
    $token=request_token($kid,$id);
    $name='fxv_req_'.$token;
    $record=['scope'=>scope_digest($key),'digest'=>hash('sha256',serialize([$tool,stable_args($args)])),'state'=>'started','until'=>time()+7*DAY_IN_SECONDS];
    if(!claim_option($name,$record)){
        $stored=raw_option($name);
        if(!$stored||$stored['scope']!==$record['scope']||$stored['until']<=time()||$stored['digest']!==$record['digest'])throw new \Exception('Request ID conflict, expired receipt, or permission changed');
        if(!isset($stored['response']))throw new \Exception('Request already started. Inspect the result before retrying.');
        return [$name,$stored,true];
    }
    wp_schedule_single_event($record['until'],'fxv_gc',['req',$token]);
    return [$name,$record,false];
}
function finish_write($name,$record,$out){
    $record['state']=isset($out['pending_approval'])?'submitted':'completed';
    $record['response']=$out;
    if(!update_option($name,$record,false))throw new \Exception('Receipt unavailable. Inspect WordPress before retrying.');
}
add_action('fxv_gc',function($prefix,$id){
    if(!in_array($prefix,['change','req','php_once'],true)||!preg_match('/^[a-f0-9]{24,64}$/D',$id))return;
    delete_option("fxv_{$prefix}_{$id}");
},10,2);
function precondition($name,$a,$kid){
    if($name==='media_import')return staged_image($a,$kid)['sha256'];
    if($name==='rest_api'){
        $route=$a['route'];
        if(preg_match('~^/wp/v2/(posts|pages|media|blocks|navigation)/([0-9]+)$~D',$route,$m)){
            $post=get_post((int)$m[2],ARRAY_A);
            return hash('sha256',serialize($post));
        }
        if($route==='/wp/v2/settings'){
            $current=[];
            foreach(array_keys($a['params']??[]) as $field){
                $k=['title'=>'blogname','description'=>'blogdescription','email'=>'admin_email','url'=>'siteurl','timezone'=>'timezone_string','language'=>'WPLANG'][$field]??$field;
                $current[$field]=get_option($k);
            }
            return hash('sha256',serialize($current));
        }
    }
    if(in_array($name,['snippet_save','snippet_state'],true))return hash('sha256',serialize(get_option('fxv_snippets',[])));
    if(in_array($name,['extension_change'],true))return hash('sha256',get_option('fxv_namespaces',''));
    if($name==='save_skill')return hash('sha256',serialize(get_option('fxv_skills',[])[$a['name']]??null));
    return null;
}
function central_preview($name,$args){
    $id=$args['id']??0;
    $before=[];$after=$args['input']??[];
    if($name==='rest_api'){
        [, $id]=central_target($args);
        $after=$args['params'];
        if($id)foreach(['title'=>'post_title','content'=>'post_content','excerpt'=>'post_excerpt'] as $label=>$field){
            if(isset($after[$label]))$before[$label]=get_post_field($field,$id,'raw');
        }
    }elseif($name==='seo_edit'){
        $before=array_intersect_key(seo_op('seo_read',['id'=>$id])['fields'],$after);
    }elseif($name==='media_edit'){
        $before=array_intersect_key(['title'=>get_post_field('post_title',$id,'raw'),'caption'=>get_post_field('post_excerpt',$id,'raw'),'alt'=>get_post_meta($id,'_wp_attachment_image_alt',true)],$after);
    }elseif($name==='redirect_save'){
        $before=redirect_rule(get_option('fxv_redirects',[])[$args['path']]??null);
        $after=$args;
    }elseif($name==='upload_media'){
        return ['filename'=>$args['filename'],'alt'=>$args['alt']??'','encoded_bytes'=>strlen($args['base64'])];
    }else return $args;
    return ['id'=>$id,'before'=>$before,'after'=>$after];
}
function submit_write($name,$args,$kid,$key,$id,$review){
    v5_require_writes();
    [$option,$record,$replayed]=start_write($kid,$key,$id,$name,$args);
    if($replayed)return $record['response'];
    if(in_array($name,['draft_edit','draft_write','draft_delete','draft_batch'],true)&&str_starts_with($args['slug']??'','php-')){
        $out=php_draft_save($name,$args,$kid,$key);
        finish_write($option,$record,$out);
        return $out;
    }
    v4_require($name!=='draft_batch','php_draft_required');
    if($review&&$name==='edit_file'&&management($key)){
        $trusted=trust_apply($kid,$key,$args,$id);
        if($trusted!==null){finish_write($option,$record,$trusted);return $trusted;}
    }
    if($review){
        if(strlen(wp_json_encode($args))>2000000)throw new \Exception('Review payload too large');
        $jobid=bin2hex(random_bytes(12));
        $job=['key'=>$kid,'tool'=>$name,'args'=>$args,'expires'=>time()+DAY_IN_SECONDS,'scope'=>scope_digest($key),'site'=>site_identity(),'request'=>$id];
        $job['precondition']=precondition($name,$args,$kid);
        if(!empty($key['central']))$job['review']=central_preview($name,$args);
        if(management($key))$job['management']=true;
        if(in_array($name,['activate_theme','write_file','edit_file','delete_file','publish_draft_theme','create_draft_theme','clone_theme','create_classic_theme','restore_file','publish_theme','restore_theme','selective_patch','undo_patch'],true))$job['theme']=get_stylesheet();
        if($name==='selective_patch')$job['args']['_line']=patch_check($args,theme_files('read_file',$args));
        if($name==='undo_patch')$job['review']=reverse_args($args['change_id'],$kid);
        if(!add_option('fxv_job_'.$jobid,$job,'',false))throw new \Exception('Queue unavailable');
        wp_schedule_single_event($job['expires'],'fxv_expire',[$jobid]);
        $out=['pending_approval'=>$jobid,'message'=>'Review in WordPress > FIXVIBE. No changes applied yet.'];
    }else{
        $lock=lock_mutation();
        try{v5_require_writes();$out=execute($name,$args,$kid);}finally{unlock_mutation($lock);}
    }
    finish_write($option,$record,$out);
    return $out;
}
