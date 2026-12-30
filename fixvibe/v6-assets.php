<?php
namespace Fixvibe;
defined('ABSPATH')||exit;

// Public file methods are confined to plain text and styles. PHP remains
// exclusively in the named project protocol with its own owner consent.
const V6_ASSET_WRITES=['write_file','edit_file','selective_patch','delete_file','restore_file','plugin_patch'];
function v6_asset_allowed($path){
    return is_string($path)&&strlen($path)<=240
        &&preg_match('~^(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*\.(css|txt)$~D',$path)
        &&!preg_match('~(?:^|/)(?:vendor|node_modules|storage|backups?|logs?|cache|private|secrets?)/|(?:^|[/. _-])(?:error[_-]?log|passw(?:or)?d|secret|tokens?|credentials?|config|debug|access|backup|env|php[0-9]?|phtml|phar|cgi|pl|asp|htaccess|ini)(?:[._/-]|$)~i',$path);
}
function v6_plugin_allowed($slug){
    return defined('FIXVIBE_PLUGIN_ALLOWLIST')&&is_string(FIXVIBE_PLUGIN_ALLOWLIST)&&$slug!=='fixvibe'
        &&preg_match('~^[a-z0-9_-]{1,60}$~D',$slug)&&in_array($slug,array_map('trim',explode(',',FIXVIBE_PLUGIN_ALLOWLIST)),true)
        &&is_dir(WP_PLUGIN_DIR.'/'.$slug)&&!is_link(WP_PLUGIN_DIR.'/'.$slug);
}
function v6_asset_root($plugin=null,$draft=null){
    if($plugin!==null)v4_require(v6_plugin_allowed($plugin),'plugin_not_approved');
    $base=$plugin!==null?WP_PLUGIN_DIR.'/'.$plugin:($draft===null?get_stylesheet_directory():get_theme_root($draft).'/'.$draft);
    $real=realpath($base);
    v4_require($real&&is_dir($base)&&!is_link($base)&&wp_normalize_path($base)===wp_normalize_path($real),'asset_root_denied');
    return $real;
}
function v6_asset($path,$plugin=null,$allow_new=false){
    v4_require(v6_asset_allowed($path),'asset_denied');
    $base=v6_asset_root($plugin);
    $file=$base.DIRECTORY_SEPARATOR.str_replace('/',DIRECTORY_SEPARATOR,$path);
    clearstatcache(true,$file);
    v4_require(!is_link($file)&&realpath(dirname($file))===dirname($file),'asset_denied');
    if(!file_exists($file)){
        v4_require($allow_new,'missing_asset');
        return ['path'=>$path,'sha256'=>'new','content'=>''];
    }
    v4_require(is_file($file)&&realpath($file)===$file&&filesize($file)<=1048576&&(stat($file)['nlink']??0)===1,'asset_denied');
    $content=file_get_contents($file);
    v4_require(is_string($content)&&!str_contains($content,"\0")&&preg_match('//u',$content)&&!str_contains($content,'<?'),'asset_denied');
    return ['path'=>$path,'sha256'=>hash('sha256',$content),'content'=>$content];
}
function v6_asset_paths($draft=null){
    $root=v6_asset_root(null,$draft);
    $rows=[];$count=0;
    $it=new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($root,\FilesystemIterator::SKIP_DOTS),\RecursiveIteratorIterator::SELF_FIRST);
    $it->setMaxDepth(12);
    foreach($it as $file){
        v4_require(++$count<=12000,'asset_tree_too_large');
        if($file->isLink()||!$file->isFile()||$file->getSize()>1048576)continue;
        $path=wp_normalize_path(substr($file->getPathname(),strlen($root)+1));
        if(v6_asset_allowed($path))$rows[]=$path;
    }
    sort($rows,SORT_STRING);
    return $rows;
}
function v6_asset_find($name,$a,$draft=null){
    $rows=[];$limit=$a['limit']??20;$total=0;$query=$a['query']??'';
    foreach(v6_asset_paths($draft) as $path){
        if($name==='list_files'||$name==='draft_list'){
            if($query===''||stripos($path,$query)!==false)$rows[]=$path;
            continue;
        }
        try{$file=v6_asset($path);}catch(\Throwable $e){continue;}
        $total+=strlen($file['content']);
        if($total>4194304)return ['matches'=>$rows,'partial'=>true];
        foreach(explode("\n",$file['content']) as $n=>$line){
            $at=stripos($line,$query);
            if($at===false)continue;
            $rows[]=['path'=>$path,'line'=>$n+1,'sha256'=>$file['sha256'],'excerpt'=>wp_check_invalid_utf8(substr($line,$at,240),true)];
            if(count($rows)>=($name==='locate_source'?1:$limit))return ['matches'=>$rows,'partial'=>true];
        }
    }
    if(in_array($name,['list_files','draft_list'],true)){
        $offset=$a['offset']??0;
        return ['files'=>array_slice($rows,$offset,$limit),'count'=>count($rows),'next_offset'=>count($rows)>$offset+$limit?$offset+$limit:null];
    }
    return ['matches'=>$rows,'partial'=>false];
}
function v6_asset_read($name,$a){
    $file=v6_asset($a['path'],$a['slug']??null);
    $text=$file['content'];$size=strlen($text);
    if($name==='get_file_outline'){
        $rows=[];
        foreach(explode("\n",$text) as $i=>$line){
            if(preg_match('~^\s*(?:#|/\*|[^{}]{1,180}\{)~',$line))$rows[]=['line'=>$i+1,'text'=>cut_text(trim($line),160)];
            if(count($rows)>=60)break;
        }
        return ['path'=>$a['path'],'sha256'=>$file['sha256'],'outline'=>$rows];
    }
    $offset=$a['offset']??0;
    v4_require(!$offset||isset($a['sha256']),'hash_required');
    v4_require(($a['sha256']??$file['sha256'])===$file['sha256'],'target_changed');
    v4_require($offset<=$size&&($offset===$size||(ord($text[$offset])&192)!==128),'invalid_offset');
    $end=min($size,$offset+($name==='read_file'?16000:4096));
    while($end<$size&&(ord($text[$end])&192)===128)$end--;
    $file['content']=substr($text,$offset,$end-$offset);
    return $file+['bytes'=>$size,'next_offset'=>$end<$size?$end:null];
}
function v6_asset_plan($name,$a,$kid,$key,$ctx){
    $plugin=$name==='plugin_patch'?$a['slug']:null;
    if($name==='restore_file'){
        $src=v4_existing($a['original_id'],$kid,$key,$ctx);
        v4_require(in_array($src['name'],['write_file','edit_file','delete_file','selective_patch'],true)
            &&$src['state']==='verified'&&$src['plan']['before']['sha256']!=='new'
            &&$src['plan']['theme']===get_stylesheet()&&$src['verification']['sha256']===$a['sha256'],'restore_conflict');
        $a['path']=$src['args']['path'];
        $a['content']=$src['plan']['before']['content'];
    }
    $path=$a['path'];$base=v6_asset($path,$plugin,in_array($name,['write_file','restore_file'],true));
    v4_require($base['sha256']===$a['sha256']&&strlen($base['content'])<=48000,'target_changed');
    $remove=$name==='delete_file';
    if(($base['sha256']==='new'&&$name!=='restore_file')||$remove)
        v4_require((bool)preg_match('~(?:^|/)fxv-[a-zA-Z0-9_-]+\.(css|txt)$~D',$path),'managed_asset_required');
    if(isset($a['before'])){
        if(in_array($name,['plugin_patch','selective_patch'],true))patch_check($a,$base);
        v4_require(trim($a['before'])!==''&&substr_count($base['content'],$a['before'])===1,'ambiguous_edit');
        $new=str_replace($a['before'],$a['after'],$base['content']);
    }else $new=$a['content']??'';
    v4_require($remove||($new!==$base['content']&&strlen($new)<=48000&&!str_contains($new,'<?')&&!str_contains($new,"\0")),'invalid_asset');
    if(!$remove&&str_ends_with($path,'.css'))v6_style_check($new);
    if($path==='style.css'&&!$plugin){
        v4_require($base['sha256']!=='new'&&preg_match('~^\s*/\*.*?\*/~s',$base['content'],$head)&&str_starts_with($new,$head[0]),'stylesheet_header_required');
    }
    return ['target'=>'asset:'.($plugin?'plugin/'.$plugin:'theme/'.get_stylesheet()).'/'.$path,'before'=>$base,
        'expected'=>$remove?null:$new,'plugin'=>$plugin,'theme'=>get_stylesheet(),'remove'=>$remove,
        'preview'=>['changed_fields'=>[$path],'old'=>$base['content'],'new'=>$remove?null:$new]];
}
