<?php
namespace Fixvibe;
defined('ABSPATH') || exit;

// Only these capabilities may be explicitly granted to a FIXVIBE-created role.
const V4_ROLE_CAPS=['read','edit_posts','upload_files','delete_posts','edit_published_posts','publish_posts'];

function v4_role_name($slug){
    return is_string($slug)&&preg_match('/^fxv_[a-z][a-z0-9_]{2,31}$/D',$slug);
}
function v4_role_input($input){
    v4_assert(is_array($input)&&($input['read']??null)===true&&!array_diff(array_keys($input),V4_ROLE_CAPS));
    foreach($input as $key=>$value)v4_assert(is_bool($value)&&(!$value||current_user_can($key)));
    if(!empty($input['publish_posts'])||!empty($input['edit_published_posts']))v4_assert(!empty($input['edit_posts']));
    ksort($input);
    return $input;
}
function v4_role_admin(){
    v4_assert(!is_multisite()&&wp_roles()->use_db&&current_user_can('manage_options')&&current_user_can('list_users')
        &&current_user_can('promote_users')&&current_user_can('edit_users'));
    require_once ABSPATH.'wp-admin/includes/user.php';
    // Avoid overwriting changes made by another administrator since WordPress initialized.
    v4_assert(get_option(wp_roles()->role_key)===wp_roles()->roles,'role_state_changed');
}
function v4_role_profile($slug,$role){
    $limits=[
        'subscriber'=>['read','level_0'],
        'contributor'=>['read','level_0','level_1','edit_posts','delete_posts'],
        'author'=>['read','level_0','level_1','level_2','edit_posts','delete_posts','edit_published_posts','delete_published_posts','publish_posts','upload_files'],
        'editor'=>['read','moderate_comments','manage_categories','manage_links','upload_files','unfiltered_html',
            'edit_posts','edit_others_posts','edit_published_posts','publish_posts','edit_pages','edit_others_pages',
            'edit_published_pages','publish_pages','delete_pages','delete_others_pages','delete_published_pages',
            'delete_posts','delete_others_posts','delete_published_posts','delete_private_posts','edit_private_posts',
            'read_private_posts','delete_private_pages','edit_private_pages','read_private_pages',
            'level_0','level_1','level_2','level_3','level_4','level_5','level_6','level_7'],
    ];
    $caps=$role['capabilities']??null;
    $allowed=$limits[$slug]??(v4_role_name($slug)?V4_ROLE_CAPS:[]);
    v4_assert(is_array($caps)&&($caps['read']??false)===true&&!array_diff(array_keys($caps),$allowed),'unsupported_role');
    foreach($caps as $k=>$v){
        // A stock editor carries the legacy Links flag even on installations where
        // WordPress unconditionally maps it to do_not_allow for every account.
        $disabled=$k==='manage_links'&&!get_option('link_manager_enabled')&&!empty(wp_get_current_user()->allcaps[$k]);
        v4_assert(is_bool($v)&&(!$v||$disabled||current_user_can($k)),'unsupported_role');
    }
    ksort($caps);
    return $caps;
}
function v4_roles_read(){
    v4_role_admin();
    $roles=[];
    foreach(get_editable_roles() as $slug=>$role){
        try{$caps=v4_role_profile($slug,$role);}
        catch(\RuntimeException $e){continue;}
        $roles[]=['slug'=>$slug,'capabilities'=>array_keys(array_filter($caps))];
        if(count($roles)>=100)break;
    }
    return ['assignable'=>$roles,'custom_capabilities'=>V4_ROLE_CAPS];
}
function v4_member_state($id){
    v4_role_admin();
    v4_assert(is_int($id)&&$id>0&&$id!==get_current_user_id()&&is_user_member_of_blog($id)
        &&current_user_can('promote_user',$id)&&current_user_can('edit_user',$id));
    clean_user_cache($id);
    $user=get_user_by('id',$id);
    v4_assert($user&&!is_super_admin($id)&&!user_can($id,'manage_options')
        &&count($user->roles)===1&&count($user->caps)===1,'protected_member');
    $role=reset($user->roles);
    $caps=v4_role_profile($role,get_editable_roles()[$role]??[]);
    v4_assert(($user->caps[$role]??false)===true&&!array_diff_key(array_filter($user->allcaps),array_filter($caps)+[$role=>true]));
    foreach(get_option('fxv_keys',[]) as $key)v4_assert((int)($key['user']??0)!==$id,'protected_member');
    foreach(['edit_users','promote_users','install_plugins','edit_plugins','activate_plugins','update_core','edit_themes','switch_themes','edit_theme_options'] as $privilege)
        v4_assert(!user_can($id,$privilege),'protected_member');
    v4_assert(!apply_filters('fixvibe_protected_member',false,$id),'protected_member');
    return ['value'=>$role,'guard'=>v4_obj_hash([$id,$user->user_registered,wp_roles()->roles]),'caps'=>$caps];
}
function v4_member_read($id){
    $state=v4_member_state($id);
    return ['id'=>$id,'roles'=>[$state['value']],'capabilities'=>array_keys(array_filter($state['caps'])),'sha256'=>v4_obj_hash($state)];
}
function v4_role_state($slug){
    v4_role_admin();
    v4_assert(v4_role_name($slug)&&get_option('default_role')!==$slug);
    $roles=wp_roles()->roles;
    $value=$roles[$slug]??null;
    if($value!==null){
        v4_assert(isset(get_editable_roles()[$slug]));
        $value['capabilities']=v4_role_input($value['capabilities']);
        v4_assert(v4_plain($value['name'],180)&&!array_diff(array_keys($value),['name','capabilities']));
        unset($roles[$slug]);
    }
    // Never implicitly grant or revoke permissions for a group of live accounts.
    $members=get_users(['role'=>$slug,'number'=>1,'fields'=>'ID','count_total'=>false]);
    v4_assert(!$members,'role_in_use');
    return ['value'=>$value,'guard'=>v4_obj_hash([$roles,get_option('default_role')])];
}
function v4_identity_plan($name,$a){
    if($name==='member_role'){
        $state=v4_member_state($a['id']);
        v4_assert(v4_obj_hash($state)===$a['sha256'],'member_changed');
        $next=$a['role'];
        $caps=v4_role_profile($next,get_editable_roles()[$next]??[]);
        $old=array_keys(array_filter($state['caps']));
        $new=array_keys(array_filter($caps));
        return v4_new_plan('user:'.$a['id'],$state,$next,['role'],'R3',[
            'from'=>$state['value'],'to'=>$next,'grant'=>array_values(array_diff($new,$old)),'revoke'=>array_values(array_diff($old,$new))]);
    }
    $state=v4_role_state($a['slug']);
    $current=$state['value'];
    v4_assert(($name==='role_create')===($current===null),'role_state_changed');
    $next=null;
    if($name!=='role_delete'){
        $label=$current['name']??$a['label'];
        v4_assert(v4_plain($label,180)&&trim($label)!=='');
        $next=['name'=>$label,'capabilities'=>v4_role_input(array_replace($current['capabilities']??[],$a['input']))];
    }
    return v4_new_plan('role:'.$a['slug'],$state,$next,['capabilities'],'R3',[
        'affected_users'=>0,'before'=>array_keys(array_filter($current['capabilities']??[])),
        'after'=>array_keys(array_filter($next['capabilities']??[]))]);
}
function v4_identity_apply($name,$a,$next){
    if($name==='member_role'){
        $user=get_user_by('id',$a['id']);
        v4_role_profile($next,get_editable_roles()[$next]??[]);
        $user->set_role($next);
        clean_user_cache($a['id']);
        return ['id'=>$a['id']];
    }
    $slug=$a['slug'];
    $role=get_role($slug);
    if($next===null)remove_role($slug);
    elseif(!$role)v4_assert((bool)add_role($slug,$next['name'],$next['capabilities']));
    else{
        foreach(array_diff_key($role->capabilities,$next['capabilities']) as $cap=>$_)$role->remove_cap($cap);
        foreach($next['capabilities'] as $cap=>$grant)if(($role->capabilities[$cap]??null)!==$grant)$role->add_cap($cap,$grant);
    }
    return ['slug'=>$slug];
}
