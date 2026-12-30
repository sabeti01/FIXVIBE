<?php
// Pure contract check. No installed WordPress or active keys. Exercise the
// actual project and draft decision functions with fixed identity/modes.
namespace Fixvibe;
if(PHP_SAPI!=='cli')exit(2);
define('ABSPATH',dirname(__DIR__).'/');
require ABSPATH.'fixvibe/v4-registry.php';
require ABSPATH.'fixvibe/v7-policy.php';
require ABSPATH.'fixvibe/v6-drafts.php';
function get_current_user_id(){return 1;}
function is_multisite(){return false;}
function v5_writes_paused(){return false;}
function v4_live_key($kid,$key){return $key['v4'];}
function v4_available($name,$uid){return true;}
function v4_require($ok,$msg){if(!$ok)throw new \RuntimeException($msg);}
function check8($revision,$tools,$draft,$project){
    $key=['central'=>true,'user'=>1,'v4'=>compact('revision','tools')];
    $actual=v6_php_key('fixture',$key);
    try{v6_project_key('fixture',$key);$allowed=true;}
    catch(\RuntimeException $error){if($error->getMessage()!=='project_access_denied')throw $error;$allowed=false;}
    if($actual!==$draft||$allowed!==$project)throw new \RuntimeException('Contract mismatch '.substr($revision,0,10).' '.json_encode([$actual,$allowed]));
}
$basic=['php_draft_request'=>'review','php_draft_slice'=>'read','php_draft_patch'=>'review','operation_status'=>'read'];
$all=$basic+['php_project_request'=>'review','php_project_batch'=>'review'];
check8(V7_PREVIOUS,$all,true,true);
check8(V6_RC5,$all,true,true);
check8(V6_CLASSIC,$basic,true,false);
check8(V6_PREVIOUS,$all,false,false);
check8('unknown',$all,false,false);
check8(V4_REVISION,$all,true,true);
check8(V7_PREVIOUS,$all+['editorial_update'=>'review'],false,false);
foreach(V6_PHP_TOOLS as $name){
    $reduced=$all;unset($reduced[$name]);check8(V7_PREVIOUS,$reduced,false,false);
}
if(defined(__NAMESPACE__.'\V8_PREVIOUS')){
    check8(V8_PREVIOUS,$all,true,true);
    check8(V8_PREVIOUS,$all+['host_wp_core'=>'read'],false,false);
}
echo "PASS frozen PHP draft and project contracts, RC6 included, missing scopes denied\n";
