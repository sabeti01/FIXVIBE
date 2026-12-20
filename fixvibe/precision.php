<?php
namespace Fixvibe;
defined('ABSPATH')||exit;
require_once __DIR__.'/transactions.php';
require_once __DIR__.'/records.php';
require_once __DIR__.'/publishing.php';
require_once __DIR__.'/inventory.php';
require_once __DIR__.'/links.php';

function precision_catalog($add){
    $add('link_edit','Edit one unique internal link in stored post HTML. Use exact plain anchor text, before and after paths. Empty before adds, empty after removes a simple link. Requires document_slice hash.','id sha256 before after anchor',true);
    $add('site_inventory','Versioned projection. input.fields list of language, theme, builders, dependencies, types, routes, files. input.directory selects a theme subdirectory, cursor and limit page that projection. Send version to check for changes.','?input');
    $add('media_import','Import an operator-approved temporary image handle into the public media library after local review. No filenames or URLs.','handle ?alt',true);
    $add('connector_status','Live identity, version, capabilities, expiry and site policy.');
    $add('read_slice','Read bounded active theme text. Optional input.start is one-based, input.limit lines, input.query literal, input.offset bytes on long lines.','path ?input');
    $add('selective_patch','Approve one unique, nonempty CSS, JS, HTML, JSON or text replacement against a SHA256 base. Preserves unrelated edits.','path sha256 before after',true);
    $add('undo_patch','Reverse an approved patch by change_id without replacing unrelated changes.','change_id',true);
    $add('memory_read','Read selected site conventions and their current hash. Optional comma-separated field names.','?query');
    $add('memory_write','Merge approved plaintext site notes by hash. Input keys brand, language, fonts, protected, design, decisions.','sha256 input',true);
    $add('document_slice','Read a short section of an editable document. input.kind text, html, elementor or blocks. input.query, start and limit optional.','id ?input');
    $add('block_edit','Edit one uniquely identified Gutenberg block text fragment. Path example 0.1. Preserve block delimiters and attributes.','id path sha256 before after',true);
    $add('text_edit','Replace one unique visible plain-text fragment using the source hash from document_slice kind text. Requires revisions.','id sha256 before after',true);
    $add('media_edit','Update image alt, title or caption with a media_summary digest.','id sha256 input',true);
    $add('seo_read','Read provider, stored SEO overrides, locale and translation IDs. Verify final head tags separately.','id');
    $add('seo_edit','Edit Yoast or Rank Math input.title, description, focus_keyword, same-origin canonical URL, robots (index/noindex, follow/nofollow), og_title, og_description, twitter_title, twitter_description. Rank Math also supports twitter_use_facebook (on/off). Empty string clears an override.','id sha256 input',true);
    $add('shop_read','Minimal WooCommerce product or order projection.','kind id');
    $add('shop_edit','Request inventory, product price, product name or order note edits against a fresh hash.','kind id sha256 input',true);
    $add('member_read','WordPress user ID, public display name and roles.','id');
    $add('member_role','Assign one editable non-administrator role with administrator review.','id role sha256',true);
    $add('media_summary','Find image IDs, titles and dimensions. Limit 20.','query ?limit');
    $add('approval_status','Look up a request by its original RPC request_id.','request_id');
    $add('plugin_slice','Read approved plugin text with a line range. Use plugin slug and relative path.','slug path ?input');
    $add('plugin_patch','Change non-PHP plugin assets in an explicitly permitted plugin using an exact match and hash.','slug path sha256 before after',true);
    $add('redirect_list','Read same-site rules, statuses and digest. Optional input.offset from 0, input.limit 1 to 50.','?query ?input');
    $add('redirect_save','Set a local redirect between public paths. Optional integer input.status 301, 302 (default), 307 or 308. Use empty target and status 410 for Gone, empty target without status to delete.','path target sha256 ?input',true);
    $add('translation_link','Associate existing Polylang posts using input language to ID map with seo_read hash.','id sha256 input',true);
    $add('media_webp','Create a WebP sibling of a local media item with media_summary digest.','id sha256',true);
    $add('media_attach','Set a local image as a featured image using media_summary digest and input.post_id, input.previous_id.','id sha256 input',true);
}
function precision_names(){
    $names=[];
    precision_catalog(function($name)use(&$names){$names[]=$name;});
    return $names;
}
function cut_text($content,$size){
    if(function_exists('mb_strcut'))return mb_strcut($content,0,$size,'UTF-8');
    $text=substr($content,0,$size);
    while($text!==''&&!preg_match('//u',$text))$text=substr($text,0,-1);
    return $text;
}
function text_slice($text,$opts,$path=''){
    if(!preg_match('//u',$text))throw new \Exception('Expected UTF-8 text');
    $n=max(1,(int)($opts['start']??1));
    $limit=max(1,min(100,(int)($opts['limit']??12)));
    $query=$opts['query']??'';
    $offset=max(0,(int)($opts['offset']??0));
    $lines=explode("\n",$text);
    if($query!==''){
        while(isset($lines[$n-1])&&stripos($lines[$n-1],$query)===false)$n++;
        if(!isset($lines[$n-1]))return ['match'=>false,'sha256'=>hash('sha256',$text)];
    }
    $buf='';$start=$n;
    for(;$n<$start+$limit&&isset($lines[$n-1]);$n++){
        $line=substr($lines[$n-1],$offset);
        if(!preg_match('//u',$line))throw new \Exception('Use a valid next offset');
        if(strlen($line)+strlen($buf)>2400){
            if($buf===''){
                $buf=cut_text($line,2400);
                $offset+=strlen($buf);
            }
            break;
        }
        $buf.=$line."\n";$offset=0;
    }
    return ['path'=>$path,'sha256'=>hash('sha256',$text),'start'=>$start,'content'=>rtrim($buf,"\n"),'lines'=>count($lines),'next'=>isset($lines[$n-1])?['start'=>$n,'offset'=>$offset]:null];
}
function memory_op($name,$a){
    $allowed=['brand','language','fonts','protected','design','decisions'];
    $record=get_option('fxv_memory',['version'=>0,'data'=>[]]);
    $digest=hash('sha256',serialize($record));
    if($name==='memory_read'){
        $fields=empty($a['query'])?$allowed:array_map('trim',explode(',',$a['query']));
        return ['version'=>$record['version'],'sha256'=>$digest,'data'=>array_intersect_key($record['data'],array_flip($fields))];
    }
    if(!hash_equals($digest,$a['sha256'])||!$a['input'])throw new \Exception('Memory changed or empty patch');
    foreach($a['input'] as $field=>$value){
        if(!in_array($field,$allowed,true)||!is_string($value)||strlen($value)>1024)throw new \Exception('Unsupported field or oversized note');
        if($value==='')unset($record['data'][$field]);else $record['data'][$field]=sanitize_textarea_field($value);
    }
    $record['version']++;
    if(!update_option('fxv_memory',$record,false))throw new \Exception('Memory save failed');
    return ['version'=>$record['version'],'sha256'=>hash('sha256',serialize($record))];
}
function patch_check($a,$base){
    if(!preg_match('/\.(css|js|json|html|txt)$/D',$a['path']))throw new \Exception('Selective edits support non-PHP text only');
    if($base['sha256']!==$a['sha256'])throw new \Exception('Base changed. Fetch a fresh slice.');
    if(trim($a['before'])===''||trim($a['after'])===''||$a['before']===$a['after']||substr_count($base['content'],$a['before'])!==1)throw new \Exception('Select one unique nonempty fragment');
    $next=str_replace($a['before'],$a['after'],$base['content']);
    if(substr_count($next,$a['after'])!==1)throw new \Exception('Result must have a unique reverse match');
    return substr_count(substr($base['content'],0,strpos($base['content'],$a['before'])),"\n")+1;
}
function reverse_args($id,$kid){
    if(!preg_match('/^[a-f0-9]{24}$/D',$id))throw new \Exception('Invalid change ID');
    $d=get_option('fxv_change_'.$id);
    if(!$d||$d['key']!==$kid||$d['site']!==site_identity()||$d['theme']!==get_stylesheet()||$d['expires']<=time()||empty($d['applied']))throw new \Exception('Restore point unavailable');
    return $d['reverse'];
}
function apply_patch($a,$kid){
    $now=theme_files('read_file',['path'=>$a['path']]);
    $base=$a['sha256'];
    $a['sha256']=$now['sha256'];
    // Three inputs: unique fragment captured in reviewed base, proposed replacement, current live bytes.
    // Exact anchor required on both sides. Never overwrite the entire file from draft.
    try{$line=patch_check($a,$now);}
    catch(\Throwable $error){throw new \Exception('Conflict in '.$a['path'].' near reviewed line '.($a['_line']??'?').'. Read current text and resubmit or keep live.');}
    $next=str_replace($a['before'],$a['after'],$now['content']);
    $sha=hash('sha256',$next);
    $change=bin2hex(random_bytes(12));
    $point=['key'=>$kid,'site'=>site_identity(),'theme'=>get_stylesheet(),'expires'=>time()+7*DAY_IN_SECONDS,'reverse'=>['path'=>$a['path'],'sha256'=>$sha,'before'=>$a['after'],'after'=>$a['before'],'_line'=>$line]];
    if(!add_option('fxv_change_'.$change,$point,'',false))throw new \Exception('Restore point failed');
    wp_schedule_single_event($point['expires'],'fxv_gc',['change',$change]);
    theme_files('edit_file',$a);
    if(theme_files('read_file',$a)['sha256']!==$sha)throw new \Exception('Readback mismatch. Inspect the live file before further changes.');
    $point['applied']=true;
    if(!update_option('fxv_change_'.$change,$point,false))throw new \Exception('File saved. Reverse record unavailable. Inspect backups.');
    return ['change_id'=>$change,'path'=>$a['path'],'line'=>$line,'sha256'=>$sha,'merged'=>$base!==$now['sha256'],'verified'=>'source'];
}
function precision($name,$a,$kid,$key){
    switch($name){
        case 'link_edit':return edit_internal_link($a);
        case 'site_inventory':return inventory($a,$kid,$key);
        case 'text_edit':return edit_text_fragment($a);
        case 'media_edit':return edit_image_text($a);
        case 'media_import':return import_staged($a,$kid);
        case 'connector_status':
            return ['site'=>site_identity(),'fixvibe'=>'4.0.0-alpha.1','wordpress'=>get_bloginfo('version'),'theme'=>get_stylesheet(),'read'=>true,'review'=>$key['mode']==='review','management'=>management($key),'draft_direct'=>management($key)&&!empty($key['quick']),'expires'=>gmdate('c',$key['until']),'host'=>'independent','scope_epoch'=>hash('sha256',$kid.scope_digest($key))];
        case 'read_slice':
            $r=theme_files('read_file',$a);
            return text_slice($r['content'],$a['input']??[],$a['path']);
        case 'memory_read':case 'memory_write':return memory_op($name,$a);
        case 'selective_patch':return apply_patch($a,$kid);
        case 'undo_patch':return apply_patch(reverse_args($a['change_id'],$kid),$kid);
        case 'approval_status':return request_lookup($kid,$key,$a['request_id']);
        default:return record_op($name,$a,$kid);
    }
}
