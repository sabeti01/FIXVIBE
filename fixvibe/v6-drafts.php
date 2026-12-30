<?php
namespace Fixvibe;
defined('ABSPATH')||exit;

// The 5.x contract is a frozen subset. A previous grant cannot gain any new tool.
const V6_PREVIOUS='7ca86c3cc731c96efc4498f9413eab4f5bb75976d2ab566b9369df8031d466b7';
const V6_PHP_TOOLS=['php_draft_request','php_draft_slice','php_draft_patch'];
const V6_CLASSIC='08d1a17a19ddc94230ce373180f3e748455c0c5dce9944720dafcfdcfd07d6d7';
const V6_PROJECT_TOOLS=['php_project_request','php_project_batch'];
const V6_ALL_PHP=[...V6_PHP_TOOLS,...V6_PROJECT_TOOLS];
const V6_RC5='1928e37d38c15f390ce9b52aa30fc6a48b1c16dd2ca529755b23d1c0ea56e836';
require_once __DIR__.'/v6-project.php';
function v6_policy_compatible($p){
    $names=array_keys($p['tools']);
    if($p['revision']!==V4_REVISION&&array_filter($names,static fn($n)=>str_starts_with($n,'host_wp_')))return false;
    if(!in_array($p['revision'],[V4_REVISION,V8_PREVIOUS],true)&&array_intersect(['editorial_state','editorial_update'],$names))return false;
    if(!in_array($p['revision'],[V4_REVISION,V8_PREVIOUS,V7_PREVIOUS],true))foreach($names as $n)if((v4_registry()[$n]['owner_module']??'')==='v6-tools')return false;
    return !array_diff($names,array_keys(v4_registry()))&&($p['revision']===V4_REVISION
        ||$p['revision']===V8_PREVIOUS||$p['revision']===V7_PREVIOUS||$p['revision']===V6_RC5
        ||($p['revision']===V6_CLASSIC&&!array_intersect($names,V6_PROJECT_TOOLS))
        ||($p['revision']===V6_PREVIOUS&&!array_intersect($names,V6_ALL_PHP)));
}
function v6_php_key($kid,$key){
    if(!$key||empty($key['central'])||$key['user']!==get_current_user_id()||is_multisite()||v5_writes_paused())return false;
    try{
        $policy=v4_live_key($kid,$key);
        foreach(V6_PHP_TOOLS as $name){
            $mode=$name==='php_draft_slice'?'read':'review';
            if(($policy['tools'][$name]??null)!==$mode||!v4_available($name,$key['user']))return false;
        }
        // The contract and exact tool set have a single compatibility check.
        return v6_policy_compatible($policy);
    }catch(\Throwable $error){return false;}
}
function v6_php_scope($kid,$key,$ctx,$path,$slug=null){
    $d=php_draft_current($kid,$slug);
    v4_require($d&&isset($d['public'])&&$d['public']['scope']===v4_ledger_scope($kid,$key,$ctx)
        &&in_array($path,$d['public']['paths'],true),'draft_access_denied');
    if(isset($d['public']['project']))v6_project_path($d,$path);
    return $d;
}
// Return at most 4 KiB per page, never the source of a file outside the grant.
function v6_php_slice($a,$kid,$key,$ctx){
    $d=v6_php_scope($kid,$key,$ctx,$a['path']);
    $entry=$d['files'][$a['path']]??null;
    v4_require(empty($entry['deleted']),'file_deleted');
    $source=php_draft_source($a['path'],$entry);
    $text=$entry['text']??$source['content'];
    $sha256=hash('sha256',$text);
    $start=$a['offset']??0;
    v4_require($start<=strlen($text)&&(!$start||isset($a['sha256']))&&($a['sha256']??$sha256)===$sha256,'stale_draft_hash');
    $content=substr($text,$start,4096);
    for($i=0;$i<3&&!preg_match('//u',$content);$i++)$content=substr($content,0,-1);
    v4_require(preg_match('//u',$content)&&($content!==''||$start===strlen($text)),'invalid_offset');
    $next=$start+strlen($content);
    return ['path'=>$a['path'],'slug'=>$d['slug'],'revision'=>$d['revision'],'sha256'=>$sha256,'content'=>$content,
        'next_offset'=>$next<strlen($text)?$next:null,'draft_only'=>true,'review_url'=>admin_url('admin.php?page=fixvibe')];
}
function v6_php_plan($name,$a,$kid,$key,$ctx){
    v4_require(v6_php_key($kid,$key)&&!$ctx['direct'],'draft_access_denied');
    $scope=v4_ledger_scope($kid,$key,$ctx);
    $plan=['target'=>'php-draft/'.get_stylesheet(),'rollback'=>false,'risk'=>'R2','scope'=>$scope];
    if(in_array($name,V6_PROJECT_TOOLS,true))return v6_project_plan($name,$a,$kid,$key,$ctx,$plan);
    if($name==='php_draft_request'){
        v4_require(!raw_option(PHP_DRAFT_OPTION),'draft_already_open');
        $inventory=wp_get_theme()->get_files('php',-1);
        $hashes=[];
        foreach($a['paths'] as $path){
            v4_require(isset($inventory[$path]),'existing_php_required');
            $hashes[$path]=php_draft_source($path)['sha256'];
        }
        return $plan+['before'=>['value'=>null],'expected'=>['files'=>$hashes,'text_only'=>true],
            'preview'=>['changed_fields'=>$a['paths'],'approval'=>'read and revise these PHP sources until revoked; no execution']];
    }
    v4_require($name==='php_draft_patch','tool_denied');
    $d=v6_php_scope($kid,$key,$ctx,$a['path'],$a['slug']);
    v4_require(!isset($d['public']['project']),'project_revision_required');
    [$source,$next]=php_draft_replace($d,$a,'draft_edit');
    return $plan+['before'=>['value'=>$a['sha256'],'revision'=>$d['revision'],'base'=>$source['sha256']],
        'expected'=>hash('sha256',$next),'preview'=>['changed_fields'=>[$a['path']],'draft_only'=>true]];
}
function v6_php_apply($r,$lock){
    $kid=$r['kid'];$a=$r['args'];$ctx=$r['ctx'];
    $key=raw_option('fxv_keys')[$kid]??null;
    v4_require(v6_php_key($kid,$key)&&v4_ledger_scope($kid,$key,$ctx)===$r['scope'],'scope_changed');
    if(in_array($r['name'],V6_PROJECT_TOOLS,true))return v6_project_apply($r,$key,$lock);
    if($r['name']==='php_draft_request'){
        v4_require(is_admin()&&wp_validate_auth_cookie('','logged_in')===$r['owner_id']&&isset($r['decision']),'admin_required');
        $d=php_draft_new($kid,$key);
        $d['public']=['scope'=>$r['scope'],'paths'=>$a['paths'],'authorization'=>$r['operation_id']];
        v4_fence($lock);
        v4_require(claim_option(PHP_DRAFT_OPTION,$d),'draft_create_failed');
        return ['draft_only'=>true];
    }
    $d=v6_php_scope($kid,$key,$ctx,$a['path'],$a['slug']);
    v4_require($d['revision']===$r['plan']['before']['revision'],'stale_draft_hash');
    [$source,$next]=php_draft_replace($d,$a,'draft_edit');
    v4_require(hash('sha256',$next)===$r['plan']['expected'],'plan_changed');
    return php_draft_store($d,$a['path'],$source,$next,$lock,['ctx'=>$ctx,'request'=>$r['request_id']]);
}
function v6_php_verify($r){
    $d=php_draft_current($r['kid']);
    v4_require($d&&($d['public']['scope']??null)===$r['scope'],'draft_access_denied');
    $receipt=['draft_only'=>true,'slug'=>$d['slug'],'revision'=>$d['revision']];
    if($r['name']==='php_project_batch'){
        v4_require($d['slug']===$r['args']['slug']&&($d['proof']['request']??null)===$r['request_id']
            &&v6_project_digest($d)===$r['plan']['expected'],'verification_failed');
        $receipt['files']=v6_project_hashes($d);
    }elseif(in_array($r['name'],['php_draft_request','php_project_request'],true)){
        v4_require($d['public']['authorization']===$r['operation_id'],'verification_failed');
    }else{
        $path=$r['args']['path'];
        $entry=$d['files'][$path]??null;
        $src=php_draft_source($path,$entry);
        $receipt['sha256']=hash('sha256',$entry['text']??$src['content']);
        v4_require($receipt['sha256']===$r['plan']['expected']&&$d['slug']===$r['args']['slug']
            &&($d['proof']['request']??null)===$r['request_id'],'verification_failed');
    }
    return ['after'=>$d['revision'],'receipt'=>$receipt];
}

