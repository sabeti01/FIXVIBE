<?php
// Disposable WordPress test doubles only. No credentials or external I/O.
defined('ABSPATH')||exit;
if(!defined('WP_HTTP_BLOCK_EXTERNAL')||!WP_HTTP_BLOCK_EXTERNAL||home_url()!=='https://fixture.example.org')return;
define('FIXVIBE_PLUGIN_ALLOWLIST','fxv-example');
define('FIXVIBE_MEDIA_ROOT','/tmp/fxv-media');
add_filter('fixvibe_public_services',static function($all,$site,$owner){
    if($owner!==1)return [];
    $host=array_values(array_filter(array_keys(Fixvibe\v4_registry()),fn($n)=>str_starts_with($n,'host_')));
    $row=['site'=>$site,'owner'=>1,'origin'=>'https://provider.invalid','token'=>str_repeat('f',48)];
    return ['host'=>['tools'=>$host]+$row,'qa'=>['tools'=>['visual_check']]+$row];
},10,3);
add_filter('fixvibe_public_extensions',static function($all,$site,$owner){
    return ['demo'=>['site'=>$site,'owner'=>1,'route'=>'/demo/v1/records','field'=>'label','write'=>true]];
},10,3);
add_filter('fixvibe_public_abilities',static function($all,$site,$owner){
    return ['counter'=>['site'=>$site,'owner'=>1,'name'=>'demo/counter','field'=>'count']];
},10,3);
add_action('wp_abilities_api_categories_init',static function(){
    wp_register_ability_category('fxv-example',['label'=>'Test','description'=>'WordPress fixture']);
});
add_action('wp_abilities_api_init',static function(){
    wp_register_ability('demo/counter',['label'=>'Example','description'=>'Fixture counter','category'=>'fxv-example',
      'input_schema'=>['type'=>'object','properties'=>['id'=>['type'=>'integer']],'required'=>['id']],
      'output_schema'=>['type'=>'object','properties'=>['count'=>['type'=>'integer']]],
      'execute_callback'=>fn($args)=>['count'=>$args['id']+1],
      'permission_callback'=>fn($args)=>current_user_can('manage_options'),
      'meta'=>['annotations'=>['readonly'=>true,'destructive'=>false,'idempotent'=>true]]]);
});
add_action('rest_api_init',static function(){
    register_rest_route('demo/v1','/records/(?P<id>\d+)',[
        'methods'=>['GET','POST'],'permission_callback'=>fn()=>current_user_can('manage_options'),
        'callback'=>static function($request){
            if($request->get_method()==='POST')update_option('fxv_demo_label',$request['label']);
            return ['id'=>(int)$request['id'],'label'=>get_option('fxv_demo_label','first'),'private'=>'must_stay_hidden'];
        }
    ]);
});
add_filter('fixvibe_media_registry',static function($items,$site,$kid){
    return ['example_sample_01'=>['site'=>$site,'key'=>$kid,'file'=>'sample.png','sha256'=>hash_file('sha256','/tmp/fxv-media/sample.png'),'publish'=>true,'expires'=>time()+600]];
},10,3);
add_filter('pre_http_request',static function($prev,$args,$url){
    $ok=static fn($data)=>['response'=>['code'=>200],'headers'=>[],'body'=>is_string($data)?$data:wp_json_encode($data)];
    if(str_starts_with($url,'https://commons.wikimedia.org/w/api.php?')){
        $meta=['url'=>'https://upload.wikimedia.org/fixture/sample.png','descriptionurl'=>'https://commons.wikimedia.org/wiki/File:sample.png',
          'mime'=>'image/png','width'=>1,'height'=>1,'size'=>filesize('/tmp/fxv-media/sample.png'),'sha1'=>sha1_file('/tmp/fxv-media/sample.png'),
          'extmetadata'=>['LicenseShortName'=>['value'=>'CC0'],'Artist'=>['value'=>'Fixture']]];
        return $ok(['query'=>['pages'=>[['title'=>'File:sample.png','imageinfo'=>[$meta]]]]]);
    }
    if($url==='https://upload.wikimedia.org/fixture/sample.png'){
        if($args['redirection']!==0)throw new RuntimeException('Unexpected redirect policy');
        return $ok(file_get_contents('/tmp/fxv-media/sample.png'));
    }
    if(!str_starts_with($url,'https://provider.invalid/'))return $prev;
    if($args['method']!=='POST'||$args['redirection']!==0||!$args['sslverify']||$args['headers']['Authorization']!=='Bearer '.str_repeat('f',48))throw new RuntimeException('Invalid provider request');
    $data=json_decode($args['body'],true,16,JSON_THROW_ON_ERROR);
    $mode=get_option('fxv_provider_fault','');
    $site=$mode==='mismatch'?'other.invalid':Fixvibe\site_identity();
    $request=$data['request_id'];
    if($url==='https://provider.invalid/v1/check'){
        return $ok(['site_id'=>$site,'phase'=>$data['phase'],'page_id'=>$data['page_id'],'state'=>'passed',
            'run_id'=>hash('sha256',$request),'results'=>[['width'=>390,'token'=>'must_stay_hidden']]]);
    }
    if($url!=='https://provider.invalid/v1/host'||$data['site']!==Fixvibe\site_identity())throw new RuntimeException('Invalid provider route');
    $op=$data['operation'];
    $read=in_array($op,['inventory','history','status','health','wp_core','wp_plugins','wp_themes','wp_counts'],true);
    return $ok(['site'=>$site,'ok'=>true,'operation'=>$op,'request_id'=>$request,'status'=>$read?'completed':'pending_approval',
       'data'=>['runner_connected'=>true,'address'=>'must_stay_hidden','token'=>'must_stay_hidden']]);
},20,3);
