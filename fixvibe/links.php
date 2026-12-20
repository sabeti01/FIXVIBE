<?php
namespace Fixvibe;
defined('ABSPATH')||exit;

// Only touch a literal, unique text node. Do not reserialize the surrounding
// blocks, convert a shortcode, or insert HTML supplied by the caller.
function internal_link_source($a){
    $id=$a['id'];
    $post=$id>0?get_post($id):null;
    if(!$post||!in_array($post->post_type,['post','page'],true)||!current_user_can('edit_post',$id)||!wp_revisions_enabled($post))throw new \Exception('Editable document with revisions required');
    $src=$post->post_content;
    $text=$a['anchor'];$old=$a['before'];$new=$a['after'];
    if($a['sha256']!==hash('sha256',$src)||$old===$new||trim($text)===''||strlen($text)>500||strpbrk($text,'<>[]&')!==false)throw new \Exception('Stale source or invalid link');
    foreach([$old,$new] as $path)if($path!==''&&!managed_redirect_path($path))throw new \Exception('Use a root-relative public path');
    if($new!==''&&isset(get_option('fxv_redirects',[])[$new]))throw new \Exception('Use the final destination');
    $pos=strpos($src,$text);
    if($pos===false||strpos($src,$text,$pos+1)!==false)throw new \Exception('Anchor must be unique');
    $prefix=substr($src,0,$pos);
    if(strrpos(']'.$prefix,'[')>strrpos(']'.$prefix,']'))throw new \Exception('Shortcode attributes cannot be changed');
    $marker='fixvibe'.bin2hex(random_bytes(16));
    $tags=new \WP_HTML_Tag_Processor(substr_replace($src,$marker,$pos,strlen($text)));
    $inside=false;$found=false;$duplicate=false;
    while($tags->next_token()){
        if($tags->get_token_type()==='#tag'&&$tags->get_tag()==='A'){
            if($tags->is_tag_closer()){$inside=false;continue;}
            if($inside)throw new \Exception('Nested links are unsupported');
            $inside=true;
            $href=$tags->get_attribute('href');
            if($new!==''&&$href===$new)$duplicate=true;
        }
        if($tags->get_token_type()==='#text'&&str_contains($tags->get_modifiable_text(),$marker)){
            if($inside!==($old!==''))throw new \Exception('Anchor state changed');
            $found=true;
        }
    }
    if(!$found||$duplicate)throw new \Exception('Visible unique text and a new destination required');
    $wrap=static fn($url)=>$url===''?$text:'<a href="'.$url.'">'.$text.'</a>';
    $from=$wrap($old);
    if(!str_contains($src,$from))throw new \Exception('Only a simple exact anchor can be unwrapped or retargeted');
    return str_replace($from,$wrap($new),$src);
}
function edit_internal_link($a){
    $next=internal_link_source($a);$id=$a['id'];
    $revision=checked(_wp_put_post_revision(get_post($id)));
    if(!$revision)throw new \Exception('Revision unavailable');
    checked(wp_update_post(wp_slash(['ID'=>$id,'post_content'=>$next]),true));
    if(get_post_field('post_content',$id,'raw')!==$next)throw new \Exception('Readback mismatch. Inspect revision '.$revision);
    return ['id'=>$id,'revision'=>$revision,'sha256'=>hash('sha256',$next)];
}
