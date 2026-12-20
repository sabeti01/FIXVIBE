<?php
namespace Fixvibe;
defined('ABSPATH')||exit;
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
    return has_filter('fixvibe_v4_recovery')&&apply_filters('fixvibe_v4_recovery',null,'available',['tool'=>$name,'site'=>site_identity()])===true;
}
function v4_package_tool($kind,$action){
    return ['plugin'=>['activate'=>'plugin_activate','deactivate'=>'plugin_deactivate','install'=>'plugin_install','delete'=>'plugin_uninstall','update'=>'package_update'],
        'theme'=>['activate'=>'activate_theme','install'=>'install_theme','delete'=>'theme_delete','update'=>'package_update']][$kind][$action]??'';
}
function v4_package_state($kind,$slug){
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
        $base=explode('/',$slug)[0];
        foreach($list as $file=>$data){
            $req=array_filter(array_map('trim',explode(',',$data['RequiresPlugins']??'')));
            if(in_array($base,$req,true))$deps[]=$file;
        }
    }else foreach($list as $file=>$data)if($data->get('Template')===$slug)$deps[]=$file;
    return ['value'=>['installed'=>(bool)$entry,'version'=>$version,'active'=>in_array($slug,$active,true)],'network'=>$network,'requires'=>$needed,
        'dependents'=>$deps,'active'=>$active,'kind'=>$kind,'slug'=>$slug];
}
function v4_preflight($a){
    $kind=$a['kind'];$slug=$a['slug'];$act=$a['action'];$tool=v4_package_tool($kind,$act);
    $plugin=$kind==='plugin';
    v4_assert($tool&&current_user_can($plugin?'activate_plugins':'edit_theme_options'),'package_denied');
    v4_assert(preg_match($plugin?'~^[a-zA-Z0-9_-]+(?:/[a-zA-Z0-9_-]+)?[.]php$~D':'~^[a-zA-Z0-9_-]+$~D',$slug)
        &&!preg_match('~(^|/)(fixvibe|sqlite-database-integration)(/|[.]|$)~i',$slug),'protected_package');
    $state=v4_package_state($kind,$slug);
    $current=$state['value'];$issues=[];
    if(!v4_recovery_ready($tool))$issues[]='independent_recovery_required';
    if($state['network']||is_multisite())$issues[]='network_not_supported';
    if($current['installed']===($act==='install'))$issues[]='installation_state_mismatch';
    if(($current['active']&&in_array($act,['activate','delete'],true))||(!$current['active']&&$act==='deactivate'))$issues[]='active_state_mismatch';
    if(($act==='delete'&&$state['dependents'])||($act==='deactivate'&&array_intersect($state['active'],$state['dependents'])))$issues[]='has_dependents';
    if($plugin&&$act==='activate'&&$state['requires']){
        $active=array_map(static fn($v)=>explode('/',$v)[0],$state['active']);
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
    return ['tool'=>$tool,'target'=>$slug,'current'=>$current,'issues'=>$issues,'sha256'=>v4_obj_hash([$tool,$state]),'active_dependents'=>array_values(array_intersect($state['active'],$state['dependents']))];
}
function v4_provider_check($stage,$binding){
    $r=apply_filters('fixvibe_v4_recovery',null,$stage,$binding);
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
    $slug=$a['slug'];$check=v4_preflight(compact('kind','action','slug'));
    v4_assert(!$check['issues']&&$check['tool']===$name&&hash_equals($check['sha256'],$a['sha256']),'package_not_ready');
    v4_assert(v4_uuid_ok($correlation),'invalid_operation');
    $binding=['site'=>site_identity(),'installation'=>raw_option('fxv_v4_installation')['id'],'owner'=>get_current_user_id(),'request_id'=>$correlation,
        'tool'=>$name,'slug'=>$slug,'kind'=>$kind,'sha256'=>$check['sha256']];
    // Owner-authenticated immutable catalog. No URL or code from a tool argument.
    $proof=v4_provider_check('prepared',$binding);
    $ticket=$proof['snapshot_id']??'';
    v4_assert(v4_uuid_ok($ticket)&&($proof['restore_tested']??false)===true&&($proof['owner_approved']??false)===true
        &&preg_match('/^[a-f0-9]{64}$/D',$proof['digest']??'')&&($proof['space_ok']??false)===true,'snapshot_required');
    $before=v4_package_state($kind,$slug);
    $expected=$before['value'];
    if($action==='delete')$expected=['installed'=>false,'version'=>null,'active'=>false];
    elseif(in_array($action,['install','update'],true)){
        $version=$proof['target_version']??'';
        v4_assert(preg_match('/^[0-9]+(?:[.][0-9]+){1,4}$/D',$version)&&($action==='install'||version_compare($version,$expected['version'],'>')),'package_version');
        $expected['installed']=true;$expected['version']=$version;
    }else $expected['active']=$action==='activate';
    $plan=v4_new_plan($kind.':'.$slug,$before,$expected,['installed','version','active'],'R3',['package'=>$slug,'current'=>$before['value'],'expected'=>$expected,'snapshot_id'=>$ticket]);
    $plan['rollback']=false; // host restore is independently authorized
    $plan['provider']=$binding+['snapshot_id'=>$ticket,'digest'=>$proof['digest'],'expected'=>$expected];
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
    v4_assert(v4_obj_hash($after['value'])===v4_obj_hash($plan['expected']),'package_mismatch');
    v4_provider_check('readback',$target);
    return ['after'=>$after,'receipt'=>$after['value']+['healthy'=>true,'restore'=>'independent_provider']];
}
