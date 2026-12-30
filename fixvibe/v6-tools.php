<?php
namespace Fixvibe;
defined('ABSPATH')||exit;
require_once __DIR__.'/v6-assets.php';
require_once __DIR__.'/v6-services.php';

const V6_THEME_WRITES=['clone_theme','create_classic_theme','discard_theme','publish_theme','restore_theme'];
const V6_CSS_WRITES=['create_draft_theme','delete_draft_theme','publish_draft_theme'];
const V6_MEDIA_WRITES=['media_webp','media_import','import_image'];
function v6_extra($name){
    return in_array(v4_registry()[$name]['owner_module']??'',['v6-tools','v8-host'],true);
}
function v6_dependency($dep,$name){
    $files=!is_multisite()&&wp_is_file_mod_allowed('fixvibe')&&!(defined('DISALLOW_FILE_EDIT')&&DISALLOW_FILE_EDIT);
    return match($dep){
        'single_site'=>!is_multisite(),
        'theme_assets','theme_workspace'=>$files,
        'approved_plugin_assets'=>$files&&defined('FIXVIBE_PLUGIN_ALLOWLIST')&&is_string(FIXVIBE_PLUGIN_ALLOWLIST)
            &&(bool)array_filter(array_map('trim',explode(',',FIXVIBE_PLUGIN_ALLOWLIST)),__NAMESPACE__.'\v6_plugin_allowed'),
        'bound_qa','bound_host'=>!is_multisite()&&v6_service($name)!==null,
        'bound_extension'=>(bool)array_filter(v6_bindings(),fn($b)=>$name==='extension_read'||(($b['write']??false)===true&&$b['field']!=='count')),
        'bound_ability'=>(bool)v6_bindings(true),
        'staged_image'=>defined('FIXVIBE_MEDIA_ROOT')&&has_filter('fixvibe_media_registry')!==false,
        'webp'=>function_exists('wp_image_editor_supports')&&wp_image_editor_supports(['mime_type'=>'image/webp']),
        default=>false
    };
}
function v6_style_check($text){
    v4_require(is_string($text)&&!str_contains($text,"\0")&&!preg_match('~<|@import|expression\s*\(|javascript\s*:|behavior\s*:|-moz-binding~i',$text),'invalid_style');
}
function v6_css_draft($scope){
    $draft=get_option('fxv_design',null);
    if(!$draft)return null;
    v4_require(($draft['public_scope']??null)===$scope&&$draft['theme']===get_stylesheet(),'another_draft_active');
    return $draft;
}
function v6_tool_read($name,$a,$kid,$key,$ctx){
    $scope=v4_ledger_scope($kid,$key,$ctx);
    switch($name){
        case 'memory_read':return memory_op($name,$a);
        case 'load_skill':
            $guides=['content'=>'Review changes in WordPress before publishing.',
                'design'=>'Use a CSS draft and check the admin preview first.',
                'media'=>'Use licensed sources and verify the imported media.']+get_option('fxv_skills',[]);
            if($a['name']==='list')return ['names'=>array_keys($guides),'untrusted_text'=>true];
            $v=$guides[$a['name']]??null;
            v4_require(is_string($v)&&strlen($v)<=16000,'guide_not_available');
            return ['name'=>$a['name'],'text'=>$v,'sha256'=>is_string($v)?hash('sha256',$v):null,'untrusted_text'=>true];
        case 'get_preview_url':
            $d=v6_css_draft($scope);
            v4_require((bool)$d,'no_draft');
            return ['url'=>add_query_arg('fxv_preview',$d['token'],home_url('/')),'sha256'=>hash('sha256',$d['css']),'admin_only'=>true];
        case 'search_images':return record_op('media_summary',$a,$kid);
        case 'search_online':return commons('search_online',$a);
        case 'list_files':case 'search_files':case 'locate_source':return v6_asset_find($name,$a);
        case 'draft_list':
            $d=get_option('fxv_workspace');
            v4_require($d&&$d['key']===$scope&&$d['slug']===$a['slug']&&$d['slug']!==get_stylesheet(),'no_draft');
            return ['slug'=>$a['slug'],'version'=>theme_state($a['slug'])]+v6_asset_find($name,$a,$a['slug']);
        case 'read_slice':case 'get_file_outline':case 'plugin_slice':return v6_asset_read($name,$a);
        case 'read_file':case 'result_page':
            if($name==='result_page'){
                v4_require(v4_guard($kid,$key,'read_file',$ctx,null)==='read','read_file_required');
                $a['sha256']=v6_asset($a['path'])['sha256'];
            }
            $out=v6_asset_read('read_file',$a);
            $handle=v4_fingerprint([$scope,$a['path'],$out['sha256'],$a['offset']??0]);
            if($name==='result_page')v4_require(hash_equals($handle,$a['handle']),'stale_result');
            if($out['next_offset']!==null)$out['handle']=v4_fingerprint([$scope,$a['path'],$out['sha256'],$out['next_offset']]);
            return $out;
        case 'extension_read':return v6_resource($a);
        case 'host_wp_core':case 'host_wp_plugins':case 'host_wp_themes':case 'host_wp_counts':
        case 'host_inventory':case 'host_status':case 'host_history':case 'host_health':
            return v6_remote_service($name,[],wp_generate_uuid4());
    }
    throw new \RuntimeException('tool_denied');
}
function v6_layout($a){
    central_post($a['id']);
    $current=elementor_operation('elementor_read',['id'=>$a['id']],true);
    v4_require($current['sha256']===$a['sha256']&&count($a['order'])===count($current['elements']),'target_changed');
    $map=array_column($current['elements'],null,'id');
    v4_require(count($map)===count($a['order'])&&count(array_unique($a['order']))===count($map)
        &&!array_diff($a['order'],array_keys($map)),'invalid_permutation');
    return ['before'=>array_column($current['elements'],'id'),'elements'=>array_map(fn($id)=>$map[$id],$a['order'])];
}
function v6_theme_plan($name,$a,$scope){
    $live=get_stylesheet();$draft=get_option('fxv_workspace');$previous=get_option('fxv_previous');
    $state=['live'=>$live,'version'=>theme_state($live)];
    if(in_array($name,['clone_theme','create_classic_theme'],true)){
        v4_require(!$draft,'draft_exists');
        if($name==='create_classic_theme')v4_require(trim($a['title'])!==''&&sanitize_text_field($a['title'])===$a['title']&&strpbrk($a['title'],'<>*/')===false,'invalid_title');
    }elseif($name==='restore_theme'){
        v4_require($previous&&$previous['key']===$scope&&$previous['published']===$live&&$previous['source']===$a['slug']
            &&$state['version']===$a['version']&&$previous['base']===theme_state($previous['source']),'restore_conflict');
        $state['base']=$previous['base'];
    }else{
        v4_require($draft&&$draft['key']===$scope&&$draft['slug']===$a['slug']&&$draft['slug']!==$live
            &&$a['version']===theme_state($draft['slug']),'draft_changed');
        $state['draft']=$draft['slug'];
        if($name==='publish_theme')v4_require($draft['source']===$live&&$draft['base']===$state['version'],'target_changed');
    }
    return $state;
}
function v6_tool_plan($name,$a,$kid,$key,$ctx,$correlation){
    $scope=v4_ledger_scope($kid,$key,$ctx);
    $common=['risk'=>v4_registry()[$name]['min_risk'],'rollback'=>false,'public_scope'=>$scope];
    if(in_array($name,V6_ASSET_WRITES,true))return $common+v6_asset_plan($name,$a,$kid,$key,$ctx);
    $target=$name;$expected=$a;$before=null;
    if(in_array($name,V6_THEME_WRITES,true)){
        $target='theme-workspace';$before=v6_theme_plan($name,$a,$scope);
    }elseif(in_array($name,V6_CSS_WRITES,true)){
        $target='stylesheet:'.get_stylesheet();
        $draft=v6_css_draft($scope);
        $before=['base'=>hash('sha256',wp_get_custom_css()),'value'=>$draft['css']??null];
        if($name==='create_draft_theme'){
            v4_require(!$draft&&strlen($a['css'])<=24000,'draft_exists');
            v6_style_check($a['css']);
        }else{
            v4_require($draft&&hash('sha256',$draft['css'])===$a['sha256'],'draft_changed');
            if($name==='publish_draft_theme'){
                v4_require($draft['base']===$before['base'],'target_changed');
                v6_style_check($draft['css']);$expected=['css'=>$draft['css']];
            }
        }
    }elseif(str_starts_with($name,'host_')||$name==='visual_check'){
        if($name==='visual_check')v4_require(($a['phase']==='before')===!isset($a['baseline_id']),'baseline_mismatch');
        $binding=v6_service($name);
        v4_require((bool)$binding,'provider_required');
        $target=$binding['origin'].'/'.$name;
        $before=['binding'=>v4_fingerprint([$binding['origin'],$binding['owner'],$binding['site'],$binding['tools'],$binding['token']])];
    }else switch($name){
        case 'memory_write':
            $before=memory_op('memory_read',['query'=>implode(',',array_keys($a['input']))]);
            v4_require($before['sha256']===$a['sha256'],'target_changed');
            foreach($a['input'] as $value)v4_require(strlen($value)<=1024&&sanitize_textarea_field($value)===$value,'invalid_text');
            $before['value']=$before['data'];break;
        case 'save_skill':
            v4_require(!in_array($a['name'],['list','content','design','media'],true)&&trim($a['content'])!==''&&sanitize_textarea_field($a['content'])===$a['content'],'invalid_skill');
            $target='guide:'.$a['name'];$text=get_option('fxv_skills',[])[$a['name']]??null;
            v4_require(($text===null?'new':hash('sha256',$text))===$a['sha256'],'target_changed');
            $before=['value'=>$text];break;
        case 'snippet_state':
            $target='snippet:'.$a['slug'];$item=get_option('fxv_snippets',[])[$a['slug']]??null;
            v4_require($item&&hash('sha256',serialize($item))===$a['sha256']&&current_user_can('edit_css'),'target_changed');
            if($a['action']==='enable')v6_style_check($item['css']);
            $before=['value'=>$item];break;
        case 'maintenance':case 'flush_cache':
            v4_require(!is_multisite(),'single_site_required');break;
        case 'elementor_layout':
            $target='post:'.$a['id'];$before=['value'=>v6_layout($a)['before'],'sha256'=>$a['sha256']];break;
        case 'media_webp':
            $target='media:'.$a['id'];
            v4_require(central_image($a['id'])&&current_user_can('edit_post',$a['id'])&&media_digest($a['id'])===$a['sha256'],'target_changed');
            $before=['sha256'=>$a['sha256']];break;
        case 'media_import':
            $item=staged_image($a,$kid);$target='staged:'.$item['sha256'];
            $before=['sha256'=>$item['sha256'],'value'=>$item['file']];break;
        case 'import_image':
            $before=commons('import_image',$a,true);
            $target='commons:'.$a['title'];break;
        case 'extension_change':
            $b=v6_bindings()[$a['resource']]??null;
            v4_require(($b['write']??false)===true&&sanitize_text_field($a['value'])===$a['value'],'resource_not_bound');
            $before=v6_resource($a);$target=$b['route'].'/'.$a['id'].'/'.$b['field'];
            v4_require($before['sha256']===$a['sha256'],'target_changed');break;
        case 'run_ability':
            $b=v6_bindings(true)[$a['resource']]??null;
            v4_require((bool)$b,'ability_not_bound');$target=$b['name'].'/'.$a['id'];$before=['field'=>$b['field']];break;
        default:throw new \RuntimeException('tool_denied');
    }
    return $common+['target'=>$target,'before'=>$before,'expected'=>$expected,'preview'=>[
        'changed_fields'=>[$name],'target'=>$target,'source'=>$name==='import_image'?$before:null]];
}
function v6_tool_apply($r){
    $n=$r['name'];$a=$r['args'];$p=$r['plan'];$kid=$r['kid'];
    v4_require($r['scope']===$p['public_scope']&&!empty($r['decision']['binding'])&&empty($r['decision']['session']),'owner_review_required');
    if(in_array($n,V6_ASSET_WRITES,true)){
        $base=$p['before'];$path=$base['path'];$plugin=$p['plugin'];
        v4_require($base===v6_asset($path,$plugin,true),'target_changed');
        $root=$plugin===null?null:v6_asset_root($plugin);
        return theme_files($p['remove']?'delete_file':'write_file',['path'=>$path,'sha256'=>$base['sha256'],'content'=>$p['expected']??''],null,$root);
    }
    if(in_array($n,V6_THEME_WRITES,true))return workspace($n,$a,$r['scope']);
    if(in_array($n,V6_CSS_WRITES,true)){
        if($n==='create_draft_theme'){
            $d=['key'=>$kid,'css'=>$a['css'],'theme'=>get_stylesheet(),'base'=>$p['before']['base'],
                'token'=>bin2hex(random_bytes(16)),'public_scope'=>$r['scope']];
            v4_require(add_option('fxv_design',$d,'',false),'draft_exists');
        }else{
            $d=v6_css_draft($r['scope']);
            v4_require($d&&$a['sha256']===hash('sha256',$d['css']),'draft_changed');
            if($n==='publish_draft_theme')checked(wp_update_custom_css_post($d['css']));
            v4_require(delete_option('fxv_design'),'draft_delete_failed');
        }
        return ['css'=>true];
    }
    if(str_starts_with($n,'host_')||$n==='visual_check'){
        $binding=v6_service($n);
        v4_require($binding&&$p['before']['binding']===v4_fingerprint([$binding['origin'],$binding['owner'],$binding['site'],$binding['tools'],$binding['token']]),'provider_changed');
        return v6_remote_service($n,$a,$r['request_id'],$binding);
    }
    switch($n){
        case 'memory_write':return memory_op($n,$a);
        case 'save_skill':
            $items=get_option('fxv_skills',[]);$items[$a['name']]=$a['content'];
            v4_require(count($items)<=100&&update_option('fxv_skills',$items,false),'guide_save_failed');
            return ['sha256'=>hash('sha256',$a['content'])];
        case 'snippet_state':return snippets($n,$a);
        case 'maintenance':return maintenance($a);
        case 'flush_cache':return ['flushed'=>wp_cache_flush()===true];
        case 'elementor_layout':
            $a['input']=['elements'=>v6_layout($a)['elements']];
            return elementor_operation($n,$a,true);
        case 'extension_change':return v6_resource($a,true);
        case 'run_ability':return v6_ability($a);
        case 'media_webp':return publishing($n,$a);
        case 'media_import':return import_staged($a,$kid);
        case 'import_image':return commons($n,$a,false,$p['before']);
    }
    throw new \RuntimeException('tool_denied');
}

// Never repeat an effect when an acknowledgement is missing. In particular,
// a provider acknowledging submission is distinct from completing a restore.
function v6_tool_verify($r){
    $n=$r['name'];$a=$r['args'];$p=$r['plan'];$result=$r['result']??null;
    $receipt=[];$scope=$r['scope'];
    if(in_array($n,V6_ASSET_WRITES,true)){
        $current=v6_asset($p['before']['path'],$p['plugin'],true);
        v4_require($current['sha256']===($p['remove']?'new':hash('sha256',$p['expected'])),'asset_verify_failed');
        $receipt=['path'=>$current['path'],'sha256'=>$current['sha256'],'removed'=>$p['remove']];
    }elseif(in_array($n,V6_THEME_WRITES,true)){
        $draft=get_option('fxv_workspace');$live=get_stylesheet();
        if(in_array($n,['clone_theme','create_classic_theme'],true)){
            v4_require($draft&&$draft['key']===$scope&&$draft['slug']===($result['slug']??null)&&$draft['source']===$live,'draft_unverified');
            $receipt=['draft'=>$draft['slug'],'version'=>theme_state($draft['slug'])];
        }elseif($n==='discard_theme'){
            v4_require(!$draft&&!is_dir(get_theme_root($a['slug']).'/'.$a['slug'])&&$live===$p['before']['live'],'discard_unverified');
            $receipt=['discarded'=>$a['slug']];
        }else{
            v4_require($live===$a['slug']&&($n!=='publish_theme'||!$draft),'theme_unverified');
            $receipt=['active'=>$live,'previous'=>$p['before']['live'],'version'=>theme_state($live)];
        }
    }elseif(in_array($n,V6_CSS_WRITES,true)){
        $draft=v6_css_draft($scope);
        v4_require($n==='create_draft_theme'?$draft&&$draft['css']===$a['css']:!$draft,'draft_unverified');
        if($n==='publish_draft_theme')v4_require(hash('sha256',wp_get_custom_css())===$a['sha256'],'css_unverified');
        $receipt=['draft'=>(bool)$draft,'sha256'=>hash('sha256',$draft['css']??wp_get_custom_css())];
    }elseif(in_array($n,V6_MEDIA_WRITES,true)){
        $id=$result['id']??0;
        v4_require($id&&get_post_type($id)==='attachment'&&wp_attachment_is_image($id)&&current_user_can('read_post',$id),'missing_media');
        if($n==='media_webp')v4_require($id!==$a['id']&&get_post_mime_type($id)==='image/webp','invalid_webp');
        if($n==='media_import')v4_require(get_post_meta($id,'_fxv_import_digest',true)===$p['before']['sha256'],'invalid_import');
        if($n==='import_image')v4_require((get_post_meta($id,'_fxv_source',true)['url']??null)===$p['before']['url'],'invalid_source');
        $receipt=['id'=>$id,'sha256'=>media_digest($id)];
    }elseif(str_starts_with($n,'host_')){
        v4_require(($result['request_id']??null)===$r['request_id']&&($result['operation']??null)===substr($n,5)
            &&in_array($result['provider_status']??'', ['pending_approval','completed'],true),'provider_unverified');
        $receipt=['provider_request_id'=>$r['request_id'],'provider_status'=>$result['provider_status'],
            'effect_confirmed'=>$result['provider_status']==='completed','verified_action'=>'submit_to_provider'];
    }else switch($n){
        case 'visual_check':
            v4_require(isset($result['phase'],$result['run_id'],$result['state'])&&$result['phase']===$a['phase'],'missing_qa_result');
            $receipt=$result;break;
        case 'maintenance':
            v4_require(($result[$a['command']==='rewrite flush'?'flushed':'expired_only']??false)===true,'maintenance_failed');
            $receipt=['command'=>$a['command'],'returned'=>true];break;
        case 'flush_cache':
            v4_require(($result['flushed']??null)===true,'cache_flush_failed');
            $receipt=['flushed'=>true];break;
        case 'run_ability':
            v4_require(($result['field']??null)===$p['before']['field']&&isset($result['value']),'ability_failed');
            $receipt=$result;break;
        case 'extension_change':
            $receipt=v6_resource($a);v4_require($receipt['value']===$a['value'],'extension_unverified');break;
        case 'memory_write':
            $v=memory_op('memory_read',['query'=>implode(',',array_keys($a['input']))]);
            foreach($a['input'] as $k=>$value)v4_require(($v['data'][$k]??'')===$value,'memory_unverified');
            v4_require($v['version']===$p['before']['version']+1,'memory_conflict');
            $receipt=['sha256'=>$v['sha256'],'version'=>$v['version']];break;
        case 'save_skill':
            v4_require((get_option('fxv_skills',[])[$a['name']]??null)===$a['content'],'guide_unverified');
            $receipt=['name'=>$a['name'],'sha256'=>hash('sha256',$a['content'])];break;
        case 'snippet_state':
            $item=get_option('fxv_snippets',[])[$a['slug']]??null;
            v4_require($a['action']==='delete'?$item===null:($item&&$item['enabled']===($a['action']==='enable')),'snippet_unverified');
            $receipt=['slug'=>$a['slug'],'sha256'=>$item?hash('sha256',serialize($item)):null];break;
        case 'elementor_layout':
            $v=elementor_operation('elementor_read',['id'=>$a['id']],true);
            v4_require(array_column($v['elements'],'id')===$a['order'],'layout_mismatch');
            $receipt=['id'=>$a['id'],'sha256'=>$v['sha256']];break;
        default:throw new \RuntimeException('verification_failed');
    }
    return ['after'=>v4_fingerprint($receipt),'receipt'=>$receipt];
}
