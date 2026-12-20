<?php
namespace Fixvibe;
defined('ABSPATH')||exit;
function v4_seo_summary($id){
    central_post($id,true);
    $row=seo_op('seo_read',['id'=>$id]);
    $row['translations']=array_filter($row['translations'],static function($translated){
        $p=get_post($translated);
        return $p&&in_array($p->post_type,['post','page','product'],true)&&central_public($p,$p->post_type);
    });
    return $row;
}
function v4_post_state($id){
    clean_post_cache($id);
    central_post($id);
    $post=get_post($id);
    v4_assert(wp_revisions_enabled($post)&&v4_plain($post->post_title,800)&&v4_plain($post->post_excerpt,4000,true),'plain_post_required');
    $guard=v4_obj_hash([$post->post_type,$post->post_author,$post->post_status,$post->post_content,$post->post_name,$post->post_parent]);
    return ['id'=>$id,'value'=>['title'=>$post->post_title,'excerpt'=>$post->post_excerpt],'guard'=>$guard,'version'=>$post->post_modified_gmt];
}
function v4_post_summary($id){
    $state=v4_post_state($id);
    return ['id'=>$id,'sha256'=>v4_obj_hash($state)]+$state['value'];
}
function v4_post_plan($a){
    $state=v4_post_state($a['id']);
    v4_assert(hash_equals(v4_obj_hash($state),$a['sha256'])&&$a['input']&&!array_diff_key($a['input'],$state['value']),'post_changed');
    $next=array_replace($state['value'],$a['input']);
    v4_assert(trim($next['title'])!==''&&v4_plain($next['title'],800)&&v4_plain($next['excerpt'],4000,true),'plain_post_required');
    return v4_new_plan('post:'.$a['id'],$state,$next,array_keys($a['input']),'R2',['id'=>$a['id']]);
}
function v4_post_apply($plan){
    $id=$plan['before']['id'];
    v4_assert(v4_obj_hash(v4_post_state($id))===v4_obj_hash($plan['before']),'post_changed');
    $changes=['ID'=>$id];
    foreach($plan['preview']['changed_fields'] as $field)$changes['post_'.$field]=$plan['expected'][$field];
    v4_assert(checked(wp_update_post(wp_slash($changes),true))===$id,'save_failed');
    return ['id'=>$id];
}
function v4_post_verify($plan){
    $id=$plan['before']['id'];$after=v4_post_state($id);
    v4_assert(v4_obj_hash($after['value'])===v4_obj_hash($plan['expected'])&&$after['guard']===$plan['before']['guard'],'post_mismatch');
    return ['after'=>$after,'receipt'=>['id'=>$id,'sha256'=>v4_obj_hash($after)]];
}
function v4_projection($name,$a){
    if($name==='get_page_html'){
        $id=$a['id'];central_post($id);
        $source=get_post($id)->post_content;
        $safe=strip_shortcodes(preg_replace('/<!--.*?-->/s','',$source));
        $html=wp_kses($safe,array_fill_keys(['h1','h2','h3','h4','p','ul','li','ol','figure','table','tr','th','td','strong','em','blockquote','a'],[]));
        v4_assert(strlen($html)<=32000,'narrow_the_query');
        return ['id'=>$id,'html'=>$html,'projection'=>'static_text_structure'];
    }
    if($name==='rest_routes'){
        $available=array_keys(rest_get_server()->get_routes());
        return ['collections'=>array_values(array_intersect(['/wp/v2/posts','/wp/v2/pages','/wp/v2/categories','/wp/v2/tags','/wp/v2/search','/wp/v2/media'],$available))];
    }
    $rows=[];
    foreach(wp_get_abilities() as $item){
        if(!method_exists($item,'get_meta_item')||$item->get_meta_item('show_in_rest')!==true)continue;
        $id=$item->get_name();
        if(!preg_match('~^[a-z0-9_-]+/[a-z0-9_-]+$~D',$id))continue;
        if($name==='get_ability_info'&&$a['name']===$id){
            return ['id'=>$id,'label'=>cut_text(wp_strip_all_tags($item->get_label()),120),'executable'=>false];
        }
        if(count($rows)<50)$rows[]=$id;
    }
    v4_assert($name==='discover_abilities','unknown_ability');
    return ['items'=>$rows,'executable'=>false];
}
function v4_history($name,$a,$kid,$key,$ctx){
    global $wpdb;
    $empty=['items'=>[],'next'=>null];
    if((int)get_option('fxv_v4_schema',0)!==1||!get_option('fxv_v4_scope_index'))return $empty;
    $offset=$a['offset']??0;$limit=$a['limit']??10;$items=[];
    $scope=v4_ledger_scope($kid,$key,$ctx);
    $backup=$name==='list_backups'?" AND state='verified'":'';
    // Limit both decryption work and result size. Only scan this grant, even
    // when several ChatGPT accounts have the same WordPress administrator.
    $budget=max(12,2*$limit);
    $ids=$wpdb->get_col($wpdb->prepare("SELECT operation_id FROM {$wpdb->prefix}fxv_operations WHERE scope=%s AND owner_id=%d AND purge_at>%d $backup ORDER BY updated DESC,operation_id DESC LIMIT %d OFFSET %d",$scope,get_current_user_id(),time(),$budget+1,$offset));
    v4_require(!$wpdb->last_error);
    $scanned=0;
    foreach(array_slice($ids,0,$budget) as $op){
        if(count($items)===$limit)break;
        ++$scanned;
        try{
            $r=v4_record($op,true);
            v4_record_access($r,$kid,$key,$ctx);
            $receipt=v4_receipt($r);
            if($name==='list_backups'&&!$receipt['rollback_available'])continue;
            if($r['name']==='operation_rollback'){
                $source=$r['plan']['source_action']??'';
                v4_guard($kid,$key,$source,$ctx,null);
                $receipt['source_action']=$source;
            }
            $items[]=array_intersect_key($receipt,array_flip(['operation_id','request_id','action','source_action','status','risk','backup_id']))+['at'=>gmdate('c',$r['updated']),'retained_until'=>gmdate('c',$r['purge_at'])];
        }catch(\Throwable $error){continue;}
    }
    // Count only our page. Never return another grant's metadata or total.
    return ['items'=>$items,'next'=>count($ids)>$scanned?$offset+$scanned:null];
}
