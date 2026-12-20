<?php
namespace Fixvibe;
defined('ABSPATH')||exit;
require_once __DIR__.'/v4-recovery.php';
function v4_package_names(){
    return ['plugin_activate','plugin_deactivate','activate_theme','package_update','plugin_install','install_theme','plugin_uninstall','theme_delete'];
}
function v4_extra_handles($name){
    return in_array($name,['shop_edit','post_revise'],true)||in_array($name,v4_package_names(),true);
}
function v4_shop_read($a){
    v4_assert(($a['kind']??null)==='product'&&function_exists('wc_get_product'),'woocommerce_required');
    $post=get_post($a['id']);
    v4_assert($post&&in_array($post->post_type,['product','product_variation'],true)&&$post->post_status==='publish'&&!$post->post_password,'product_unavailable');
    $parent=$post->post_type==='product_variation'?get_post($post->post_parent):$post;
    v4_assert(central_public($parent,'product'),'product_unavailable');
    return shop_op('shop_read',$a);
}
function v4_price_state($a){
    $item=v4_shop_read(['kind'=>'product','id'=>$a['id']]);
    $o=wc_get_product($a['id']);
    v4_assert($o&&$o->is_type(['simple','variation'])&&$o->get_sale_price('edit')===''&&$o->get_regular_price('edit')!=='','unsupported_product');
    return ['value'=>(string)$o->get_regular_price('edit'),'id'=>$a['id'],'parent'=>(int)$o->get_parent_id(),'sha256'=>$item['sha256']];
}
function v4_inventory($name,$args){
    require_once ABSPATH.'wp-admin/includes/plugin.php';
    $plugin=$name==='plugin_inventory';
    $list=$plugin?get_plugins():wp_get_themes();
    ksort($list);
    $updates=get_site_transient($plugin?'update_plugins':'update_themes');
    $auto=(array)get_site_option($plugin?'auto_update_plugins':'auto_update_themes',[]);
    $offset=$args['offset']??0;$limit=$args['limit']??20;
    $rows=[];
    foreach(array_slice($list,$offset,$limit,true) as $slug=>$item){
        $update=(array)($updates->response[$slug]??[]);
        $header=static fn($k)=>wp_strip_all_tags((string)($plugin?($item[$k]??''):$item->get($k)));
        $rows[]=['slug'=>$slug,'title'=>$header('Name'),'version'=>$header('Version'),'active'=>$plugin?is_plugin_active($slug):$slug===get_stylesheet(),
            'network'=>$plugin&&is_plugin_active_for_network($slug),'available'=>$update['new_version']??null,'auto_update'=>in_array($slug,$auto,true),
            'requires_php'=>$header('RequiresPHP'),'requires_wp'=>$header('RequiresWP'),
            'requires'=>$plugin?$header('RequiresPlugins'):$header('Template'),'external_source'=>(bool)$header('UpdateURI')];
    }
    return ['items'=>$rows,'last_checked'=>(int)($updates->last_checked??0),'next'=>$offset+$limit<count($list)?$offset+$limit:null];
}
// Only a separately provisioned host adapter can enable code changes. Its
// allowlist, storage keys, recovery files and credentials never enter MCP.
function v4_recovery_ready($name){
    if(is_multisite()||!in_array($name,v4_package_names(),true)||!wp_is_file_mod_allowed('fixvibe'))return false;
    // A provider outage must not take down the WordPress permissions screen.
    try{
        if(v4_bridge_configured())return $name==='package_update'&&v4_bridge_available();
        return has_filter('fixvibe_v4_recovery')&&apply_filters('fixvibe_v4_recovery',null,'available',['tool'=>$name,'site'=>site_identity()])===true;
    }
    catch(\Throwable $error){return false;}
}
function v4_package_tool($kind,$action){
    return ['plugin'=>['activate'=>'plugin_activate','deactivate'=>'plugin_deactivate','install'=>'plugin_install','delete'=>'plugin_uninstall','update'=>'package_update'],
        'theme'=>['activate'=>'activate_theme','install'=>'install_theme','delete'=>'theme_delete','update'=>'package_update']][$kind][$action]??'';
}
// Use the same on-disk tree commitment as host/actions.py::version. Only a
// WordPress-discovered exact package can be inspected. Never accept a path.
function v4_package_tree($kind,$slug,$list,&$budget){
    v4_assert(isset($list[$slug])&&preg_match('~^[a-zA-Z0-9_-]+(?:/[a-zA-Z0-9_-]+)?(?:[.]php)?$~D',$slug),'unknown_package');
    $plugin=$kind==='plugin';
    $base=untrailingslashit(wp_normalize_path($plugin?WP_PLUGIN_DIR:get_theme_root()));
    $path=$plugin?$base.'/'.explode('/',$slug)[0]:wp_normalize_path($list[$slug]->get_stylesheet_directory());
    clearstatcache(true);
    v4_assert($path===$base.'/'.explode('/',$slug)[0]&&!is_link($path)&&realpath($path)!==false
        &&wp_normalize_path(realpath($path))===$path,'unsafe_package');
    $one=$plugin&&strpos($slug,'/')===false;
    v4_assert($one?is_file($path):is_dir($path),'missing_package');
    $files=$one?[new \SplFileInfo($path)]:new \RecursiveIteratorIterator(
        new \RecursiveDirectoryIterator($path,\FilesystemIterator::SKIP_DOTS),\RecursiveIteratorIterator::SELF_FIRST);
    $rows=[];
    foreach($files as $item){
        v4_assert(++$budget['nodes']<=8000&&($one||$files->getDepth()<=18)&&!$item->isLink(),'unsafe_package');
        if($item->isDir())continue;
        $file=$item->getPathname();
        $stat=lstat($file);
        v4_assert($stat&&$item->isFile()&&$stat['nlink']===1&&$item->isReadable(),'unsafe_package');
        $budget['bytes']+=$stat['size'];
        v4_assert($budget['bytes']<=128*1024*1024,'package_too_large');
        $hash=hash_file('sha256',$file);
        clearstatcache(true,$file);
        $end=lstat($file);
        v4_assert($hash&&$end&&!is_link($file)&&$end['ino']===$stat['ino']&&$end['size']===$stat['size']
            &&$end['mtime']===$stat['mtime']&&$end['ctime']===$stat['ctime'],'package_changed');
        if($one)return $hash;
        $relative=substr(wp_normalize_path($file),strlen($path)+1);
        v4_assert(!isset($rows[$relative])&&!preg_match('/[\x00-\x1f\x7f]/',$relative),'unsafe_package');
        $rows[$relative]=$hash;
    }
    v4_assert($rows,'missing_package');
    ksort($rows,SORT_STRING);
    $entries=[];
    foreach($rows as $name=>$hash)$entries[]=[(string)$name,$hash];
    return hash('sha256',json_encode($entries,JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR));
}
function v4_package_state($kind,$slug,$inspect=true){
    require_once ABSPATH.'wp-admin/includes/plugin.php';
    $plugin=$kind==='plugin';
    $list=$plugin?get_plugins():wp_get_themes();
    $entry=$list[$slug]??null;
    $active=$plugin?array_values((array)get_option('active_plugins',[])):[get_stylesheet(),get_template()];
    $version=$entry?(string)($plugin?$entry['Version']:$entry->get('Version')):null;
    $network=$plugin&&$entry&&is_plugin_active_for_network($slug);
    $needed=$entry?($plugin?($entry['RequiresPlugins']??''):$entry->get('Template')):'';
    $deps=[];
    if($plugin){
        $base=preg_replace('/[.]php$/D','',explode('/',$slug)[0]);
        foreach($list as $file=>$data){
            $req=array_filter(array_map('trim',explode(',',$data['RequiresPlugins']??'')));
            if(in_array($base,$req,true))$deps[]=$file;
        }
    }else foreach($list as $file=>$data)if($data->get('Template')===$slug)$deps[]=$file;
    $trees=[];$budget=['nodes'=>0,'bytes'=>0];
    if($inspect){
        $targets=$entry?[$slug]:[];
        if(!$plugin)$targets=array_merge($targets,$active,$needed?[$needed]:[]);
        foreach(array_unique($targets) as $target)$trees[$target]=v4_package_tree($kind,$target,$list,$budget);
    }
    return ['value'=>['installed'=>(bool)$entry,'version'=>$version,'active'=>in_array($slug,$active,true)],'network'=>$network,'requires'=>$needed,
        'trees'=>$trees,
        'dependents'=>$deps,'active'=>$active,'kind'=>$kind,'slug'=>$slug];
}
function v4_preflight($a,&$inspected=null){
    $kind=$a['kind'];$slug=$a['slug'];$act=$a['action'];$tool=v4_package_tool($kind,$act);
    $plugin=$kind==='plugin';
    v4_assert($tool&&current_user_can($plugin?'activate_plugins':'edit_theme_options'),'package_denied');
    v4_assert(preg_match($plugin?'~^[a-zA-Z0-9_-]+(?:/[a-zA-Z0-9_-]+)?[.]php$~D':'~^[a-zA-Z0-9_-]+$~D',$slug)
        &&!preg_match('~(^|/)(fixvibe|sqlite-database-integration)(/|[.]|$)~i',$slug),'protected_package');
    v4_assert(!apply_filters('fixvibe_v4_protected_package',false,$kind,$slug),'protected_package');
    $ready=v4_recovery_ready($tool);
    $bridge=v4_bridge_configured();
    $listed=!$bridge||($tool==='package_update'&&v4_bridge_listed($kind,$slug));
    $state=v4_package_state($kind,$slug,$ready&&$listed);
    $current=$state['value'];$issues=[];
    if(!$ready)$issues[]='independent_recovery_required';
    if($bridge){
        if($tool!=='package_update')$issues[]='recovery_operation_unsupported';
        elseif(!$listed)$issues[]='package_not_allowlisted';
        elseif($current['installed']&&!v4_bridge_inactive($state))$issues[]='inactive_single_package_required';
    }
    if(!wp_is_file_mod_allowed('fixvibe'))$issues[]='file_modifications_disabled';
    if($state['network']||is_multisite())$issues[]='network_not_supported';
    if($current['installed']===($act==='install'))$issues[]='installation_state_mismatch';
    if(($current['active']&&in_array($act,['activate','delete'],true))||(!$current['active']&&$act==='deactivate'))$issues[]='active_state_mismatch';
    if(($act==='delete'&&$state['dependents'])||($act==='deactivate'&&array_intersect($state['active'],$state['dependents'])))$issues[]='has_dependents';
    if($plugin&&$act==='activate'&&$state['requires']){
        $active=array_map(static fn($v)=>preg_replace('/[.]php$/D','',explode('/',$v)[0]),$state['active']);
        if(array_diff(array_map('trim',explode(',',$state['requires'])),$active))$issues[]='missing_dependencies';
    }
    $cap=match($act){
        'activate'=>$plugin?'activate_plugin':'switch_themes','deactivate'=>'deactivate_plugin',
        default=>$act.'_'.$kind.'s'
    };
    if(!current_user_can($cap,$slug))$issues[]='wordpress_permission_required';
    if($current['installed']&&$act==='activate'){
        require_once ABSPATH.'wp-admin/includes/theme.php';
        if($plugin&&is_wp_error(validate_plugin_requirements($slug)))$issues[]='requirements_not_met';
        if(!$plugin&&(wp_get_theme($slug)->errors()||!wp_get_theme($slug)->is_allowed()||
            !function_exists('validate_theme_requirements')||is_wp_error(validate_theme_requirements($slug))))$issues[]='requirements_not_met';
    }
    $step=!$issues?'submit_for_owner_review':($issues===['independent_recovery_required']?'configure_independent_recovery':'resolve_preflight_issues');
    $inspected=$issues?null:$state;
    if($bridge&&!$issues)$step='obtain_host_approval_before_dry_run';
    return ['tool'=>$tool,'target'=>$slug,'current'=>$current,'issues'=>$issues,'sha256'=>v4_obj_hash([$tool,$state]),
        'recovery_ready'=>$ready,'next_step'=>$step,'review'=>'owner_reauthentication',
        'active_dependents'=>array_values(array_intersect($state['active'],$state['dependents']))];
}
function v4_provider_check($stage,$binding){
    $r=v4_bridge_configured()?v4_bridge_post($stage,$binding):apply_filters('fixvibe_v4_recovery',null,$stage,$binding);
    v4_assert(is_array($r)&&($r['verified']??false)===true&&($r['binding']??'')===v4_obj_hash($binding)
        &&($r['healthy']??false)===true&&is_int($r['expires']??null)&&$r['expires']>time(),'recovery_unavailable');
    return $r;
}
function v4_extra_plan($name,$a,$correlation=null){
    if($name==='post_revise')return v4_post_plan($a);
    if($name==='shop_edit'){
        $before=v4_price_state($a);
        $price=$a['input']['regular_price']??null;
        v4_assert($before['sha256']===$a['sha256']&&is_string($price)&&array_keys($a['input'])===['regular_price']
          &&preg_match('/^[0-9]{1,10}(?:[.][0-9]{1,4})?$/D',$price)&&strlen(explode('.',$price)[1]??'')<=wc_get_price_decimals(),'invalid_or_stale_price');
        return v4_new_plan('product:'.$a['id'],$before,(string)wc_format_decimal($price),['regular_price'],'R2',['id'=>$a['id'],'from'=>$before['value'],'to'=>$price]);
    }
    v4_assert(v4_recovery_ready($name),'independent_recovery_required');
    $kind=$a['kind']??(str_contains($name,'theme')?'theme':'plugin');
    $action=match($name){'plugin_activate','activate_theme'=>'activate','plugin_deactivate'=>'deactivate','package_update'=>'update','plugin_install','install_theme'=>'install','plugin_uninstall','theme_delete'=>'delete'};
    $slug=$a['slug'];$check=v4_preflight(compact('kind','action','slug'),$inspected);
    v4_assert(!$check['issues']&&$check['tool']===$name&&hash_equals($check['sha256'],$a['sha256']),'package_not_ready');
    v4_assert(v4_uuid_ok($correlation),'invalid_operation');
    $binding=['site'=>site_identity(),'installation'=>raw_option('fxv_v4_installation')['id'],'owner'=>get_current_user_id(),'request_id'=>$correlation,
        'tool'=>$name,'slug'=>$slug,'kind'=>$kind,'sha256'=>$check['sha256']];
    if(v4_bridge_configured()){
        $binding+=['before'=>$inspected['value'],'before_tree_sha256'=>$inspected['trees'][$slug]];
    }
    // Owner-authenticated immutable catalog. No URL or code from a tool argument.
    $proof=v4_provider_check('prepared',$binding);
    $ticket=$proof['snapshot_id']??'';
    v4_assert(v4_uuid_ok($ticket)&&($proof['restore_tested']??false)===true&&($proof['owner_approved']??false)===true
        &&preg_match('/^[a-f0-9]{64}$/D',$proof['digest']??'')&&($proof['space_ok']??false)===true,'snapshot_required');
    $before=v4_package_state($kind,$slug);
    v4_assert(v4_obj_hash([$name,$before])===$check['sha256'],'package_changed');
    $expected=$before['value'];
    if($action==='delete')$expected=['installed'=>false,'version'=>null,'active'=>false];
    elseif(in_array($action,['install','update'],true)){
        $version=$proof['target_version']??'';
        v4_assert(is_string($proof['tree_sha256']??null)&&preg_match('/^[a-f0-9]{64}$/D',$proof['tree_sha256']),'missing_target_digest');
        v4_assert(preg_match('/^[0-9]+(?:[.][0-9]+){1,4}$/D',$version)&&($action==='install'||version_compare($version,$expected['version'],'>')),'package_version');
        $expected['installed']=true;$expected['version']=$version;
    }else $expected['active']=$action==='activate';
    $plan=v4_new_plan($kind.':'.$slug,$before,$expected,['installed','version','active'],'R3',['package'=>$slug,'current'=>$before['value'],'expected'=>$expected,'snapshot_id'=>$ticket]);
    $plan['rollback']=false; // host restore is independently authorized
    $plan['provider']=$binding+['snapshot_id'=>$ticket,'digest'=>$proof['digest'],'expected'=>$expected];
    if($expected['installed'])$plan['provider']['tree_sha256']=in_array($action,['install','update'],true)?$proof['tree_sha256']:$before['trees'][$slug];
    return $plan;
}
function v4_extra_rollback_plan($name,$a,$plan,$result,$after){
    if($name==='post_revise'){
        $before=v4_post_state($a['id']);
        v4_assert(v4_obj_hash($before)===v4_obj_hash($after),'post_changed');
        $undo=v4_new_plan($plan['target'],$before,$plan['before']['value'],$plan['preview']['changed_fields'],'R3',['restore'=>$name]);
        $undo['extra_original']=$name;$undo['rollback']=false;
        return $undo;
    }
    v4_assert($name==='shop_edit','independent_restore_required');
    $state=v4_price_state($a);
    v4_assert(v4_obj_hash($state)===v4_obj_hash($after),'price_changed');
    $undo=v4_new_plan($plan['target'],$state,$plan['before']['value'],['regular_price'],'R3',['restore'=>'shop_edit','from'=>$state['value'],'to'=>$plan['before']['value']]);
    $undo['extra_original']=$name;$undo['rollback']=false;
    return $undo;
}
function v4_extra_apply($name,$a,$plan){
    if(($plan['extra_original']??$name)==='post_revise')return v4_post_apply($plan);
    if(($plan['extra_original']??$name)==='shop_edit'){
        $id=$plan['before']['id'];
        $params=['kind'=>'product','id'=>$id];
        v4_assert(v4_obj_hash(v4_price_state($params))===v4_obj_hash($plan['before']),'price_changed');
        shop_op('shop_edit',$params+['sha256'=>$plan['before']['sha256'],'input'=>['regular_price'=>$plan['expected']]]);
        return ['id'=>$id];
    }
    $target=$plan['provider'];$slug=$target['slug'];$kind=$target['kind'];
    v4_assert(v4_recovery_ready($name)&&v4_obj_hash(v4_package_state($kind,$slug))===v4_obj_hash($plan['before']),'package_changed');
    v4_provider_check('armed',$target);
    $current=v4_package_state($kind,$slug);
    v4_assert(v4_recovery_ready($name)&&v4_obj_hash($current)===v4_obj_hash($plan['before']),'package_changed');
    if(v4_bridge_configured())v4_assert($name==='package_update'&&v4_bridge_inactive($current),'package_changed');
    if($name==='plugin_activate')checked(activate_plugin($slug,'',false,false));
    elseif($name==='plugin_deactivate')deactivate_plugins($slug,false,false);
    elseif($name==='activate_theme')switch_theme($slug);
    else v4_provider_check('apply_registered_package',$target);
    wp_clean_plugins_cache(false);wp_clean_themes_cache(false);
    return ['target'=>$slug];
}
function v4_extra_verify($name,$a,$plan,$result){
    if(($plan['extra_original']??$name)==='post_revise')return v4_post_verify($plan);
    if(($plan['extra_original']??$name)==='shop_edit'){
        $id=$plan['before']['id'];
        clean_post_cache($id);wc_delete_product_transients($id);
        $after=v4_price_state(['id'=>$id,'kind'=>'product']);
        v4_assert($after['value']===$plan['expected']&&$after['parent']===$plan['before']['parent'],'price_mismatch');
        return ['after'=>$after,'receipt'=>['id'=>$id,'sha256'=>$after['sha256'],'regular_price'=>$after['value']]];
    }
    $target=$plan['provider'];
    $after=v4_package_state($target['kind'],$target['slug']);
    if(v4_bridge_configured())v4_assert($name==='package_update'&&v4_bridge_inactive($after),'unexpected_package_change');
    v4_assert(v4_obj_hash($after['value'])===v4_obj_hash($plan['expected']),'package_mismatch');
    if($plan['expected']['installed'])v4_assert(hash_equals($target['tree_sha256'],$after['trees'][$target['slug']]),'package_digest_mismatch');
    $expected=$plan['before']['active'];
    if($target['kind']==='plugin'){
        if($name==='plugin_activate')$expected[]=$target['slug'];
        if($name==='plugin_deactivate')$expected=array_values(array_diff($expected,[$target['slug']]));
        $actual=$after['active'];
        sort($expected,SORT_STRING);sort($actual,SORT_STRING);
        v4_assert($actual===$expected,'unexpected_plugin_change');
    }else{
        if($name==='activate_theme')$expected=[$target['slug'],$after['requires']?:$target['slug']];
        v4_assert($after['active']===$expected,'unexpected_theme_change');
        foreach($expected as $active){
            if($active!==$target['slug'])v4_assert($after['trees'][$active]===$plan['before']['trees'][$active],'unexpected_theme_change');
        }
    }
    v4_provider_check('readback',$target);
    v4_assert(v4_obj_hash(v4_package_state($target['kind'],$target['slug']))===v4_obj_hash($after),'package_changed_during_health_check');
    return ['after'=>$after,'receipt'=>$after['value']+['healthy'=>true,'restore'=>'independent_provider']];
}
