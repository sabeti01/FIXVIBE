<?php
namespace Fixvibe;
defined('ABSPATH') || exit;
function theme_files($name,$a,$draft=null,$plugin=null){
    if(!current_user_can('edit_themes')||!wp_is_file_mod_allowed('fixvibe')) throw new \Exception('Theme editor disabled');
    $root=realpath($plugin??($draft?get_theme_root($draft).'/'.$draft:get_stylesheet_directory()));
    if(!$root)throw new \Exception('No theme directory');
    $root.=DIRECTORY_SEPARATOR;
    $allowed='~^(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*\.(css|js|php|json|html|txt)$~D';
    if(in_array($name,['list_files','search_files'])){
        $rows=[];
        foreach(new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($root,\FilesystemIterator::SKIP_DOTS)) as $f){
            if($f->isLink()||!$f->isFile())continue;
            $path=wp_normalize_path(substr($f->getPathname(),strlen($root)));
            if(!preg_match($allowed,$path))continue;
            if($name==='list_files'){
                if(stripos($path,$a['query']??'')!==false)$rows[]=$path;
            }elseif($f->getSize()<1048576){
                foreach(file($f->getPathname())?:[] as $i=>$line){
                    if(stripos($line,$a['query'])!==false)$rows[]=[$path,$i+1,substr(trim($line),0,240)];
                    if(count($rows)>=100)return $rows;
                }
            }
        }
        return $rows;
    }
    $path=$a['path']??'';
    if(!preg_match($allowed,$path))throw new \Exception('Invalid path');
    $file=$root.str_replace('/',DIRECTORY_SEPARATOR,$path);
    if(is_link($file)||realpath(dirname($file))!==dirname($file))throw new \Exception('Invalid directory or symlink');
    $exists=is_file($file);
    if($exists&&filesize($file)>2097152)throw new \Exception('File exceeds 2 MiB');
    $content=$exists?file_get_contents($file):'';
    if($content===false||(!$exists&&$name!=='write_file'))throw new \Exception('File unavailable');
    $sha256=$exists?hash('sha256',$content):'new';
    if($name==='read_file')return compact('path','content','sha256');
    if($name==='get_file_outline'){
        $lines=[];
        foreach(explode("\n",$content) as $i=>$line)if(preg_match('/\b(function|class|interface|const|trait)\s+\w+|^\s*[^{}]+\{\s*$/',$line))$lines[$i+1]=substr(trim($line),0,180);
        return $lines;
    }
    if(!in_array($name,['delete_file','edit_file','write_file'],true)||$sha256!==$a['sha256'])throw new \Exception('Unsupported file or stale hash');
    $php=str_ends_with($path,'.php');
    if($php&&(!$exists||$name!=='edit_file'||!current_user_can('edit_themes')))throw new \Exception('PHP requires an existing editable theme file and an exact edit');
    if($name==='delete_file'&&$path==='style.css')throw new \Exception('Theme stylesheet protected');
    $next=$a['content']??'';
    if($name==='edit_file'){
        if($a['before']===''||substr_count($content,$a['before'])!==1)throw new \Exception('Expected exactly one match');
        $next=str_replace($a['before'],$a['after'],$content);
    }
    if(strlen($next)>2097152)throw new \Exception('File exceeds 2 MiB');
    if(!$php&&str_contains($next,'<?'))throw new \Exception('PHP tags are disabled');
    if($name!=='delete_file'&&str_ends_with($path,'.json'))json_decode($next,true,512,JSON_THROW_ON_ERROR);
    if($exists&&hash_file('sha256',$file)!==$sha256)throw new \Exception('File changed');
    if($exists){
        $backup=get_option('fxv_backups',[]);
        array_unshift($backup,[$plugin?'plugin:'.basename($plugin):($draft?:get_stylesheet()),$path,time(),base64_encode($content)]);
        if(!update_option('fxv_backups',array_slice($backup,0,5),false))throw new \Exception('Backup failed');
    }
    if($php){
        if($plugin||!function_exists('token_get_all'))throw new \Exception('PHP validation unavailable');
        token_get_all($next,TOKEN_PARSE);
        require_once ABSPATH.'wp-admin/includes/file.php';
        $theme=get_stylesheet();
        checked(wp_edit_theme_plugin_file(['file'=>$path,'theme'=>$theme,'newcontent'=>$next,'nonce'=>wp_create_nonce('edit-theme_'.$theme.'_'.$path)]));
        if(hash_file('sha256',$file)!==hash('sha256',$next))throw new \Exception('Theme editor did not retain the change');
    }elseif($name==='delete_file'){
        if(!unlink($file))throw new \Exception('Delete failed');
    }else{
        $tmp=tempnam(dirname($file),'fxv');
        if(!$tmp||dirname($tmp)!==dirname($file)||file_put_contents($tmp,$next)!==strlen($next)||!chmod($tmp,0644)||!rename($tmp,$file)){
            if($tmp&&file_exists($tmp))unlink($tmp);
            throw new \Exception('Write failed');
        }
    }
    return ['changed'=>$path];
}
