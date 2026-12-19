
$ok=activate_plugin('fixvibe/fixvibe.php');
if(is_wp_error($ok))die($ok->get_error_message());
function expect_ok($cond,$label){if(!$cond)throw new Exception('FAIL '.$label);echo " PASS $label\n";}
expect_ok(Fixvibe\gateway()==='https://gateway.test','private gateway');expect_ok(is_plugin_active('fixvibe/fixvibe.php'),'activation');
ob_start();Fixvibe\panel();file_put_contents('/panel.html',ob_get_clean());
$did=Fixvibe\web_draft(['kind'=>'page','title'=>'سلام','body'=>'آزمایش [gallery]']);
expect_ok(get_post_status($did)==='draft' && get_post_type($did)==='page' && !str_contains(get_post($did)->post_content,'[gallery]'),'webdraft');
$code=Fixvibe\make_pair();
[, $endpoint,$pairid,$pairsecret]=explode('.',$code);
$pr=new WP_REST_Request('POST','/fixvibe/v1/pair');
$pr->set_header('X-Fx-Id',$pairid);$pr->set_header('X-Fx-Code','bad');
expect_ok(rest_do_request($pr)->get_status()===403,'bad code');
$pr->set_header('X-Fx-Code',$pairsecret);
$pairkey=rest_do_request($pr)->get_data()['key'];
expect_ok(rest_do_request($pr)->get_status()===403,'one use');
expect_ok(callfx($pairkey,'site_info')['mode']==='review','pair');
expect_ok(isset(callfx($pairkey,'read_file',['path'=>'style.css'])['error']),'file blocked');
echo base64_decode(strtr($endpoint,'-_','+/'));
function keygen($mode){
 $_POST=['fxv_nonce'=>wp_create_nonce('fxv_create'),'fxv_op'=>'create','fxv_id'=>'','label'=>'test','days'=>'30','mode'=>$mode];
 $_REQUEST=$_POST;ob_start();Fixvibe\panel();$html=ob_get_clean();$_POST=[];
 preg_match('/fxv_[0-9a-f]{16}_[0-9a-f]{64}/',$html,$m);return $m[0];
}
function callfx($t,$name,$args=[],$method='tools/call'){
 $r=new WP_REST_Request('POST','/fixvibe/v1/mcp');
 $r->set_header('Authorization','Bearer '.$t);
 $r->set_header('Content-Type','application/json');
 $r->set_body(json_encode(['jsonrpc'=>'2.0','id'=>1,'method'=>$method,'params'=>['name'=>$name,'arguments'=>$args,'site_id'=>Fixvibe\site_identity(),'request_id'=>wp_generate_uuid4()]]));
 $res=rest_do_request($r);$d=$res->get_data();
 if($res->is_error())return $res->get_status();
 return isset($d['result']['content'])?json_decode($d['result']['content'][0]['text'],true):$d;
}
$t=keygen('review');$read=keygen('read');
wp_set_current_user(0);
expect_ok(callfx('bad','site_info')===401,'401');
expect_ok(isset(callfx($t,'',[],'initialize')['result']['protocolVersion']),'init');
expect_ok(count(callfx($t,'',[],'tools/list')['result']['tools'])>=20,'tools');
expect_ok(callfx($t,'site_info')['mode']==='review','site');
$args=['route'=>'/wp/v2/posts','method'=>'POST','params'=>['title'=>'testing','content'=>'<h2>Hey</h2>','status'=>'publish']];
expect_ok(isset(callfx($read,'rest_api',$args)['error']),'read protection');
$job=callfx($t,'rest_api',$args);$ticket=$job['pending_approval'];
wp_set_current_user(1);echo Fixvibe\decide($ticket,'approve');wp_set_current_user(0);
$r=callfx($t,'check_approval_status',['ticket'=>$ticket]);echo substr(json_encode($r),0,250);expect_ok($r['status']==='applied','approve');
$post=$r['data']['data']['id'];
expect_ok(callfx($read,'audit_page',['id'=>$post])['headings']===['H2'],'audit');
expect_ok(callfx($read,'rest_api',['route'=>"/wp/v2/posts/$post"])['data']['title']['rendered']==='testing','get');
expect_ok(isset(callfx($t,'read_file',['path'=>'../wp-config.php'])['error']),'traversal');
expect_ok(isset(callfx($t,'read_file',['path'=>'style.css'])['sha256']),'read file');
expect_ok(get_current_user_id()===0,'restore');
wp_set_current_user(1);$direct=keygen('direct');wp_set_current_user(0);
$verify=new WP_REST_Request('GET','/fixvibe/v1/verify');
$verify->set_header('Authorization','Bearer '.$direct);
expect_ok(rest_do_request($verify)->get_status()===200,'verify');
$verify->set_header('Origin','https://other.invalid');
expect_ok(rest_do_request($verify)->get_status()===401,'origin');
expect_ok(is_array(callfx($direct,'discover_abilities')),'abilities');
expect_ok(str_contains(callfx($direct,'create_draft_theme',['css'=>'body{color:red}']),'fxv_preview'),'stage');
function do_review($t,$tool,$args){
 $result=callfx($t,$tool,$args);$ticket=$result['pending_approval'];
 wp_set_current_user(1);echo Fixvibe\decide($ticket,'approve');wp_set_current_user(0);
 $result=callfx($t,'check_approval_status',['ticket'=>$ticket]);if($result['status']!=='applied')print_r($result);
 expect_ok($result['status']==='applied',$tool);
}
do_review($direct,'publish_draft_theme',['css'=>'body{color:red}']);
do_review($direct,'write_file',['path'=>'test.css','sha256'=>'new','content'=>'body{color:red}']);
$sha=callfx($direct,'read_file',['path'=>'test.css'])['sha256'];
do_review($direct,'edit_file',['path'=>'test.css','sha256'=>$sha,'before'=>'red','after'=>'green']);
$sha=callfx($direct,'read_file',['path'=>'test.css'])['sha256'];
do_review($direct,'delete_file',['path'=>'test.css','sha256'=>$sha]);
expect_ok(count(get_option('fxv_backups'))===2,'backups');
$upload=callfx($direct,'upload_media',['filename'=>'test.png','base64'=>'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=']);if(!isset($upload['id']))print_r($upload);
expect_ok(isset($upload['id']),'upload');
do_review($direct,'save_skill',['name'=>'test','content'=>'hello']);
expect_ok(callfx($direct,'load_skill',['name'=>'test'])==='hello','load_skill');
expect_ok(isset(callfx($direct,'content_types')['post']),'types');
wp_set_current_user(1);deactivate_plugins('fixvibe/fixvibe.php');expect_ok(!get_option('fxv_keys'),'deactivated');
activate_plugin('fixvibe/fixvibe.php');file_put_contents('/test.token',keygen('read'));
