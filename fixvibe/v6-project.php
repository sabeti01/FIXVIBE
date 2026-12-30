<?php
namespace Fixvibe;
defined('ABSPATH')||exit;

// No executable files are created here. A project is an owner-approved list
// of exact names. Disk writes belong to the separate local review handler.
function v6_project_key($kid,$key){
    $policy=v4_live_key($kid,$key);
    v4_require(in_array($policy['revision'],[V4_REVISION,V7_PREVIOUS,V6_RC5],true)&&v6_php_key($kid,$key),'project_access_denied');
    foreach(V6_PROJECT_TOOLS as $name)
        v4_require(($policy['tools'][$name]??null)==='review'&&v4_available($name,$key['user']),'project_access_denied');
}
function v6_project_file($path,$new){
    v4_require(is_string($path)&&strlen($path)<=512&&preg_match('~^(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*\.php$~D',$path)
        &&!preg_match('~(?:^|[/._-])(?:wp-config|config|credentials?|secrets?|passwords?|tokens?|private|keys?|vendor|fixvibe|auth|login)(?:[/._-]|$)~i',$path),'invalid_project_file');
    $dir=get_stylesheet_directory();
    v4_require(!is_link($dir)&&is_dir($dir),'invalid_theme');
    $parts=explode('/',$path);
    $name=array_pop($parts);
    foreach($parts as $part){
        $dir.='/'.$part;
        v4_require(is_dir($dir)&&!is_link($dir),'invalid_directory');
    }
    $file=$dir.'/'.$name;
    v4_require(!is_link($file),'invalid_project_file');
    if($new){
        v4_require(preg_match('/^fxv-[a-z0-9_-]+\.php$/D',$name),'use_fxv_filename');
        $listing=scandir($dir);
        v4_require(is_array($listing)&&!in_array(strtolower($name),array_map('strtolower',$listing),true),'file_exists');
        return php_draft_source($path,['base'=>'new']);
    }
    v4_require(is_file($file)&&filesize($file)<=2097152,'invalid_source');
    $source=php_draft_source($path);
    v4_require(!preg_match('~(?:DB_PASSWORD|AUTH_KEY|SECURE_AUTH_SALT|BEGIN [A-Z ]*PRIVATE KEY|(?:api[_-]?key|access[_-]?token|password)\s*[\x22\x27]?\s*(?:=>|=)\s*[\x22\x27])~i',$source['content']),'review_sensitive_source_locally');
    return $source;
}
function v6_project_path($d,$path){
    $p=$d['public']['project'];
    v4_require(isset($p['base'][$path]),'project_access_denied');
    $src=v6_project_file($path,$p['base'][$path]==='new');
    v4_require(hash_equals($p['base'][$path],$src['sha256']),'source_changed');
    return $src;
}
function v6_project_request($a){
    $paths=array_merge($a['existing'],$a['create']);
    v4_require(count($paths)<=32&&count(array_unique(array_map('strtolower',$paths)))===count($paths)
        &&!array_diff($a['remove'],$a['existing']),'invalid_project_scope');
    $inventory=wp_get_theme()->get_files('php',-1);
    $base=[];$total=0;
    foreach($a['existing'] as $path){
        v4_require(isset($inventory[$path]),'existing_php_required');
        $src=v6_project_file($path,false);
        $total+=strlen($src['content']);
        $base[$path]=$src['sha256'];
    }
    v4_require($total<=8388608,'draft_storage_full');
    foreach($a['create'] as $path)$base[$path]=v6_project_file($path,true)['sha256'];
    foreach($a['remove'] as $path)v4_require(!in_array(strtolower(basename($path)),['functions.php','index.php'],true),'required_theme_file');
    return ['base'=>$base,'remove'=>$a['remove'],'create'=>$a['create']];
}
function v6_project_hashes($d){
    $out=[];
    foreach($d['public']['project']['base'] as $path=>$original){
        $entry=$d['files'][$path]??null;
        $out[$path]=!empty($entry['deleted'])?null:($entry?hash('sha256',$entry['text']):$original);
    }
    return $out;
}
function v6_project_digest($d){
    return hash('sha256',serialize([v6_project_hashes($d),$d['renames']??[]]));
}
function v6_project_stage($original,$a){
    $d=$original;
    $p=$d['public']['project']??null;
    v4_require($p&&$d['revision']===$a['revision']&&$d['slug']===$a['slug'],'stale_project');
    foreach($a['changes'] as $change){
        $path=$change['path'];$op=$change['op'];
        $fields=match($op){'edit'=>['before','after'],'write'=>['content'],'rename'=>['to'],'delete'=>[],default=>throw new \RuntimeException('invalid_operation')};
        $exact=array_merge(['op','path','sha256'],$fields);
        v4_require(!array_diff(array_keys($change),$exact)&&!array_diff($exact,array_keys($change)),'invalid_fields');
        $src=v6_project_path($d,$path);
        $entry=$d['files'][$path]??null;
        $old=$entry['text']??$src['content'];
        $new=$src['sha256']==='new'&&!$entry;
        v4_require(empty($entry['deleted'])&&($new?'new':hash('sha256',$old))===$change['sha256'],'stale_draft_hash');
        if($op==='write'){
            $next=$change['content'];
            v4_require(str_contains($next,'<?'),'php_tag_required');
        }else{
            v4_require(!$new,'file_missing');
            if($op==='edit'){
                [, $next]=php_draft_replace($d,$change,'draft_edit');
            }else{
                v4_require(in_array($path,$p['remove'],true)||in_array($path,$p['create'],true),'removal_not_granted');
                $next=null;
                foreach($d['renames']??[] as $from=>$to)if($to===$path)unset($d['renames'][$from]);
                if($op==='rename'){
                    $to=$change['to'];
                    v4_require(in_array($to,$p['create'],true)&&!isset($d['files'][$to])&&$path!==$to,'rename_denied');
                    php_draft_stage($d,$to,v6_project_path($d,$to),$old);
                    $d['renames'][$path]=$to;
                }
            }
        }
        php_draft_stage($d,$path,$src,$next);
    }
    return $d;
}
function v6_project_plan($name,$a,$kid,$key,$ctx,$plan){
    v6_project_key($kid,$key);
    if($name==='php_project_request'){
        v4_require(!raw_option(PHP_DRAFT_OPTION),'draft_already_open');
        $spec=v6_project_request($a);
        return $plan+['before'=>['value'=>null],'expected'=>$spec,'preview'=>['changed_fields'=>array_keys($spec['base']),
            'read_and_rewrite'=>$a['existing'],'create'=>$a['create'],'allow_delete_or_rename'=>$a['remove'],'text_only'=>true]];
    }
    $d=v6_php_scope($kid,$key,$ctx,$a['changes'][0]['path'],$a['slug']);
    $next=v6_project_stage($d,$a);
    return $plan+['before'=>['value'=>$d['revision']],'expected'=>v6_project_digest($next),
        'preview'=>['changed_fields'=>array_values(array_unique(array_merge(array_column($a['changes'],'path'),array_column($a['changes'],'to')))),'draft_only'=>true]];
}
function v6_project_apply($r,$key,$lock){
    $kid=$r['kid'];$ctx=$r['ctx'];$a=$r['args'];
    v6_project_key($kid,$key);
    if($r['name']==='php_project_request'){
        v4_require(is_admin()&&wp_validate_auth_cookie('','logged_in')===$r['owner_id']&&isset($r['decision']),'admin_required');
        $p=v6_project_request($a);
        v4_require($p===$r['plan']['expected'],'plan_changed');
        $d=php_draft_new($kid,$key);
        $d['public']=['scope'=>$r['scope'],'paths'=>array_keys($p['base']),'authorization'=>$r['operation_id'],'project'=>$p];
        v4_fence($lock);
        v4_require(claim_option(PHP_DRAFT_OPTION,$d),'draft_create_failed');
    }else{
        $original=v6_php_scope($kid,$key,$ctx,$a['changes'][0]['path'],$a['slug']);
        $d=v6_project_stage($original,$a);
        v4_require(v6_project_digest($d)===$r['plan']['expected'],'plan_changed');
        $d['proof']=['ctx'=>$ctx,'request'=>$r['request_id'],'name'=>'php_project_batch'];
        php_draft_commit($original,$d,$lock);
    }
    return ['draft_only'=>true,'revision'=>$d['revision']];
}
