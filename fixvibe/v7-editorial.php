<?php
namespace Fixvibe;
defined('ABSPATH')||exit;

// The same attachment may appear on other pages. Keep the alternative text
// on this post only. Ignore a stale override after a manual thumbnail change.
const V7_FEATURE_ALT='_fxv_featured_alt';
add_filter('post_thumbnail_html',function($html,$post_id,$image_id){
    if(!$html||!$image_id||!class_exists('WP_HTML_Tag_Processor'))return $html;
    $alt=get_post_meta($post_id,V7_FEATURE_ALT,true);
    if(!is_array($alt)||($alt['image_id']??null)!==(int)$image_id||!is_string($alt['text']??null))return $html;
    $tags=new \WP_HTML_Tag_Processor($html);
    if(!$tags->next_tag('img'))return $html;
    $tags->set_attribute('alt',$alt['text']);
    return $tags->get_updated_html();
},20,3);

function v7_editorial_state($id,$image){
    $media=v4_media_state('media_attach',['id'=>$image,'input'=>['post_id'=>$id]]);
    $summary=v4_seo_summary($id);
    $provider=$summary['provider'];
    $seo=v4_seo_state(['id'=>$id],['keys'=>['description'],'provider'=>$provider]);
    $alt=get_post_meta($id,V7_FEATURE_ALT,false);
    v4_require(count($alt)<=1&&(!$alt||(is_array($alt[0])&&is_int($alt[0]['image_id']??null)
        &&is_string($alt[0]['text']??null)&&strlen($alt[0]['text'])<=450)),'invalid_featured_alt');
    $fields=$summary['fields'];unset($fields['description']);
    $guard=v4_fingerprint([$id,$image,$media['guard'],$seo['guard'],$provider,$fields,get_post_type($id)]);
    return ['value'=>['image_id'=>$media['value'],'alt'=>$alt[0]??null,'description'=>$seo['value']['description']],
        'guard'=>$guard,'provider'=>$provider];
}
function v7_editorial_read($a){
    $s=v7_editorial_state($a['id'],$a['image_id']);
    return ['id'=>$a['id'],'candidate'=>$a['image_id'],'provider'=>$s['provider'],'sha256'=>v4_obj_hash($s),
        'image_id'=>$s['value']['image_id'],'featured_alt'=>$s['value']['alt']['text']??null,
        'description'=>$s['value']['description'],'alt_scope'=>'post_thumbnail_only'];
}
function v7_editorial_plan($a){
    $input=$a['input'];
    $id=$a['id'];$image=$input['image_id'];
    $before=v7_editorial_state($id,$image);
    v4_require(hash_equals(v4_obj_hash($before),$a['sha256']),'editorial_conflict');
    v4_require(v4_plain($input['alt'],450)&&v4_plain($input['description'],600)
        &&sanitize_text_field($input['alt'])===$input['alt']&&trim($input['description'])!==''&&wp_get_attachment_image($image,'thumbnail'),'invalid_editorial_fields');
    $old=$before['value']['image_id'];
    if($old)v4_require((bool)wp_get_attachment_image($old,'thumbnail'),'rollback_unavailable');
    $value=['image_id'=>$image,'alt'=>['image_id'=>$image,'text'=>$input['alt']],'description'=>$input['description']];
    return v4_new_plan('post:'.$id,$before,$value,['image_id','featured_alt','description'],'R2',['id'=>$id,'image_id'=>$image,'provider'=>$before['provider']]);
}
function v7_meta_read($id,$key){
    $values=get_post_meta($id,$key,false);
    v4_require(count($values)<=1,'duplicate_metadata');
    return $values[0]??null;
}
function v7_meta_change($id,$key,$old,$value){
    v4_require(v7_meta_read($id,$key)===$old,'editorial_conflict');
    if($old===$value)return;
    if($value===null)$ok=delete_post_meta($id,$key,$old);
    elseif($old===null)$ok=add_post_meta($id,$key,wp_slash($value),true);
    else $ok=update_post_meta($id,$key,wp_slash($value),$old);
    v4_require($ok&&v7_meta_read($id,$key)===$value,'editorial_write_failed');
}
function v7_editorial_apply($a,$plan){
    $id=$a['id'];$image=$a['input']['image_id'];$before=$plan['before'];$next=$plan['expected'];
    $read=fn()=>v7_editorial_state($id,$image);
    v4_require(v4_obj_hash($read())===v4_obj_hash($before),'editorial_conflict');
    if($next['image_id'])v4_require(central_image($next['image_id'])&&current_user_can('edit_post',$next['image_id'])
        &&wp_get_attachment_image($next['image_id'],'thumbnail'),'image_unavailable');
    $key=seo_keys($before['provider'])['description'];
    $map=static fn($v)=>['_thumbnail_id'=>$v['image_id']?(string)$v['image_id']:null,V7_FEATURE_ALT=>$v['alt'],$key=>$v['description']];
    $old=$map($before['value']);$update=$map($next);$done=[];
    try{
        foreach($update as $field=>$value){
            if($old[$field]===$value)continue;
            v7_meta_change($id,$field,$old[$field],$value);
            $done[]=$field;
        }
        clean_post_cache($id);
        $after=$read();
        v4_require(v4_obj_hash($after['value'])===v4_obj_hash($next)&&$before['guard']===$after['guard'],'editorial_conflict');
        if($next['alt']&&$next['image_id']===$next['alt']['image_id']){
            $img=new \WP_HTML_Tag_Processor(get_the_post_thumbnail($id,'thumbnail'));
            v4_require($img->next_tag('img')&&$img->get_attribute('alt')===$next['alt']['text'],'thumbnail_render_failed');
        }
        return ['id'=>$id];
    }catch(\Throwable $error){
        // Reverse only our writes, in reverse order. A concurrent change is
        // never overwritten. An uncertain readback stays in the ledger.
        foreach(array_reverse($done) as $field){
            try{v7_meta_change($id,$field,$update[$field],$old[$field]);}catch(\Throwable $ignored){}
        }
        clean_post_cache($id);
        if(v4_obj_hash($read())===v4_obj_hash($before))throw new \RuntimeException('editorial_reverted');
        throw new \RuntimeException('editorial_recovery_required');
    }
}
