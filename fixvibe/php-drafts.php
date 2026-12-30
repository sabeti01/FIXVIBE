<?php
namespace Fixvibe;
defined('ABSPATH')||exit;

// One private draft per installation. This option is never autoloaded, included,
// served as a file, or sent to the Customizer. A grant is not a credential.
const PHP_DRAFT_OPTION='fxv_php_draft';
function php_draft_binding($kid,$key){
    return hash('sha256',serialize([$kid,$key['hash'],scope_digest($key),get_stylesheet(),get_current_blog_id()]));
}
function php_draft_eligible($key){
    if(!$key||!trust_key($key)||isset($key['v4'])||!current_user_can('install_themes')||
        !current_user_can('switch_themes')||!current_user_can('delete_themes'))return false;
    foreach(['theme_status','draft_list','draft_read','read_file','clone_theme','publish_theme','restore_theme'] as $name)
        if(!operation_allowed($key,$name))return false;
    return operation_allowed($key,'draft_edit')||operation_allowed($key,'draft_write');
}
function php_draft_forget($kid=null,$uid=null){
    $d=raw_option(PHP_DRAFT_OPTION);
    if($d&&($kid===null||$kid===$d['kid'])&&($uid===null||$uid===$d['owner'])){
        delete_option(PHP_DRAFT_OPTION);
        v4_require(!raw_option(PHP_DRAFT_OPTION),'draft_revoke_failed');
    }
}
function php_draft_new($kid,$key){
    return ['kid'=>$kid,'owner'=>$key['user'],'binding'=>php_draft_binding($kid,$key),'created'=>time(),'site'=>site_identity(),
        'slug'=>'php-'.bin2hex(random_bytes(12)),'files'=>[],'revision'=>bin2hex(random_bytes(16))];
}
function php_draft_current($kid,$slug=null){
    $d=raw_option(PHP_DRAFT_OPTION);
    if(!$d||$d['kid']!==$kid||($slug!==null&&$slug!==$d['slug']))return null;
    $key=raw_option('fxv_keys')[$kid]??null;
    $valid=isset($d['public'])?v6_php_key($kid,$key):php_draft_eligible($key);
    return $valid&&($d['site']??site_identity())===site_identity()&&$d['binding']===php_draft_binding($kid,$key)?$d:null;
}
function php_draft_info($kid){
    $d=php_draft_current($kid);
    if(!$d)return null;
    return ['slug'=>$d['slug'],'changes'=>array_keys($d['files']),'revision'=>$d['revision'],
        'storage'=>'text_only','publish'=>'Review and publish the exact revision in WordPress > FIXVIBE.'];
}
function php_draft_source($path,$entry=null,$theme=null){
    v4_require(str_ends_with($path,'.php')&&strlen($path)<=512,'existing_php_required');
    if(($entry['base']??null)==='new'){
        v4_require(preg_match('~^(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*\.php$~D',$path),'invalid_path');
        $root=realpath($theme?get_theme_root($theme).'/'.$theme:get_stylesheet_directory());
        $file=$root.DIRECTORY_SEPARATOR.str_replace('/',DIRECTORY_SEPARATOR,$path);
        v4_require($root&&realpath(dirname($file))===dirname($file)&&!is_link($file)&&!file_exists($file),'target_unavailable');
        return ['path'=>$path,'sha256'=>'new','content'=>''];
    }
    $row=theme_files('read_file',['path'=>$path],$theme);
    v4_require(preg_match('//u',$row['content'])&&!str_contains($row['content'],"\0"),'invalid_source');
    if($entry)v4_require($entry['base']===$row['sha256'],'source_changed');
    return $row;
}
function php_draft_read($name,$a,$kid){
    $d=php_draft_current($kid,$a['slug']);
    v4_require($d&&!isset($d['public'])&&operation_allowed(raw_option('fxv_keys')[$kid],$name),'draft_access_denied');
    if($name==='draft_list'){
        $files=wp_get_theme()->get_files('php',-1);
        foreach($d['files'] as $path=>$entry){
            if(!empty($entry['deleted']))unset($files[$path]);
            else $files[$path]=true;
        }
        return array_values(array_filter(array_keys($files),static fn($p)=>
            preg_match('~^(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*\.php$~D',$p)&&
            stripos($p,$a['query']??'')!==false));
    }
    v4_require($name==='draft_read','unsupported_php_draft_operation');
    $entry=$d['files'][$a['path']]??null;
    v4_require(empty($entry['deleted']),'file_deleted');
    $row=php_draft_source($a['path'],$entry);
    if($entry){
        $row['content']=$entry['text'];
        $row['sha256']=hash('sha256',$entry['text']);
    }
    return $row+['revision'=>$d['revision'],'draft_only'=>true];
}
// Only submit_write can enter this branch. No queue item can turn an old
// approval for an installed draft into a grant to edit this overlay.
function php_draft_save($name,$a,$kid,$key){
    $lock=lock_mutation();
    try{
        $d=php_draft_current($kid,$a['slug']);
        v4_require($d&&!isset($d['public'])&&raw_option('fxv_keys')[$kid]===$key&&operation_allowed($key,$name),'draft_access_denied');
        $original=$d;
        $changes=$name==='draft_batch'?($a['input']['changes']??null):[['op'=>substr($name,6)]+$a];
        v4_require(is_array($changes)&&array_values($changes)===$changes&&count($changes)>0&&count($changes)<=32,'invalid_changes');
        $results=[];
        foreach($changes as $change){
            v4_require(is_array($change)&&is_string($change['op']??null),'invalid_change');
            $op=$change['op'];
            $fields=match($op){'write'=>['content'],'edit'=>['before','after'],'delete'=>[],'rename'=>['to'],default=>throw new \RuntimeException('invalid_operation')};
            foreach(array_merge(['path','sha256'],$fields) as $field)v4_require(is_string($change[$field]??null),'invalid_field');
            $path=$change['path'];
            $remove=in_array($op,['delete','rename'],true);
            v4_require(operation_allowed($key,$remove?'draft_delete':'draft_'.$op),'draft_access_denied');
            $entry=$d['files'][$path]??null;
            $create=$op==='write'&&$change['sha256']==='new';
            if($create||$remove)v4_require(!empty($d['lifecycle'])&&operation_allowed($key,'draft_write'),'renew_draft_consent');
            if($create){
                v4_require(!$entry||!empty($entry['deleted']),'file_exists');
                $source=php_draft_source($path,$entry??['base'=>'new']);
                $next=$change['content'];
                v4_require(str_contains($next,'<?'),'php_tag_required');
            }else{
                v4_require(empty($entry['deleted']),'file_deleted');
                if($remove){
                    $source=php_draft_source($path,$entry);
                    $old=$entry['text']??$source['content'];
                    v4_require(hash('sha256',$old)===$change['sha256'],'stale_draft_hash');
                    $next=null;
                    if($op==='rename'){
                        $to=$change['to'];
                        v4_require(!isset($d['files'][$to]),'file_exists');
                        php_draft_stage($d,$to,php_draft_source($to,['base'=>'new']),$old);
                    }
                }else [$source,$next]=php_draft_replace($d,$change,'draft_'.$op);
            }
            php_draft_stage($d,$path,$source,$next);
            $results[]=['path'=>$path,'sha256'=>$next===null?null:hash('sha256',$next)];
        }
        php_draft_commit($original,$d,$lock);
        return ['draft_only'=>true,'revision'=>$d['revision'],'changed_files'=>count($d['files'])]+($name==='draft_batch'?['results'=>$results]:$results[0]);
    }finally{unlock_mutation($lock);}
}
function php_draft_replace($d,$a,$name){
        $path=$a['path'];
        $entry=$d['files'][$path]??null;
        $source=php_draft_source($path,$entry);
        $old=$entry['text']??$source['content'];
        v4_require(hash('sha256',$old)===$a['sha256'],'stale_draft_hash');
        if($name==='draft_edit'){
            v4_require($a['before']!==''&&substr_count($old,$a['before'])===1,'expected_unique_match');
            $next=str_replace($a['before'],$a['after'],$old);
        }else{
            v4_require($name==='draft_write','unsupported_php_draft_operation');
            $next=$a['content'];
        }
        v4_require(strlen($next)<=2097152&&preg_match('//u',$next)&&!str_contains($next,"\0"),'invalid_draft_text');
        return [$source,$next];
}
function php_draft_stage(&$d,$path,$source,$next){
    if($next!==null)v4_require(strlen($next)<=2097152&&preg_match('//u',$next)&&!str_contains($next,"\0"),'invalid_draft_text');
    $new=$source['sha256']==='new';
    if($new?$next===null:$next===$source['content'])unset($d['files'][$path]);
    else $d['files'][$path]=['base'=>$source['sha256'],'source_bytes'=>strlen($source['content']),'text'=>$next??'']+($next===null?['deleted'=>true]:[]);
}
function php_draft_store($d,$path,$source,$next,$lock,$proof=null){
        $original=$d;
        if($proof)$d['proof']=$proof;
        php_draft_stage($d,$path,$source,$next);
        php_draft_commit($original,$d,$lock);
        return ['draft_only'=>true,'path'=>$path,'sha256'=>hash('sha256',$next),
            'revision'=>$d['revision'],'changed_files'=>count($d['files'])];
}
function php_draft_commit($original,&$d,$lock){
        $kid=$d['kid'];
        if($d!==$original){
            // Bound the full review, including large files replaced by short text.
            v4_require(array_sum(array_map(static fn($v)=>max($v['source_bytes'],strlen($v['text'])),$d['files']))<=8388608,'draft_storage_full');
            v4_require(count($d['files'])<=32,'draft_file_limit');
            $d['revision']=bin2hex(random_bytes(16));
            $d['updated']=time();
            v4_fence($lock);
            v4_require(php_draft_current($kid)===$original,'draft_changed');
            v4_require(update_option(PHP_DRAFT_OPTION,$d,false)&&raw_option(PHP_DRAFT_OPTION)===$d,'draft_save_failed');
        }
}
function php_draft_check($d){
    v4_require($d['files']&&function_exists('token_get_all'),'nothing_to_publish_or_parser_unavailable');
    $allowed=wp_get_theme()->get_files('php',-1);
    $before=[];
    foreach($d['files'] as $path=>$entry){
        if(isset($d['public']['project'])){
            $p=$d['public']['project'];
            v6_project_path($d,$path);
            v4_require($entry['base']===$p['base'][$path]&&(empty($entry['deleted'])||in_array($path,$p['remove'],true)),'draft_access_denied');
        }elseif($entry['base']==='new'||!empty($entry['deleted'])){
            $key=raw_option('fxv_keys')[$d['kid']]??null;
            v4_require(!isset($d['public'])&&!empty($d['lifecycle'])&&$key&&operation_allowed($key,'draft_write')&&
                (empty($entry['deleted'])||operation_allowed($key,'draft_delete')),'draft_access_denied');
        }
        v4_require($entry['base']==='new'||isset($allowed[$path]),'existing_php_required');
        $before[$path]=php_draft_source($path,$entry)['content'];
        if(!empty($entry['deleted']))continue;
        try{token_get_all($entry['text'],TOKEN_PARSE);}
        catch(\ParseError $e){throw new \RuntimeException($path.' · PHP syntax · '.$e->getLine());}
    }
    return $before;
}
function php_draft_digest($d){
    return hash('sha256',serialize([$d,theme_state(get_stylesheet())]));
}

