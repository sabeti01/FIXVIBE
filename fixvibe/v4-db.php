<?php
namespace Fixvibe;
defined('ABSPATH') || exit;

function v4_require($ok,$code='ledger_unavailable'){
    if(!$ok)throw new \RuntimeException($code);
}
function v4_uuid_ok($id){
    return is_string($id)&&preg_match('/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/D',$id);
}
function v4_fingerprint($value){
    return hash('sha256',json_encode(stable_args($value),JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES|JSON_PRESERVE_ZERO_FRACTION));
}

// A single, non-autoloaded lease per blog. The random owner is a fencing token:
// takeover and release compare the full previous value, including its expiry.
// Never take over an unknown (including legacy non-expiring) lock.
function v4_lock(){
    global $wpdb;
    $name='fxv_mutation_lock';
    $token='v4:'.(time()+120).':'.bin2hex(random_bytes(16));
    if(claim_option($name,$token))return $token;
    $old=raw_option($name);
    v4_require(is_string($old)&&preg_match('/^v4:([0-9]+):[a-f0-9]{32}$/D',$old,$m)&&(int)$m[1]<=time(),'mutation_busy');
    v4_require($wpdb->update($wpdb->options,['option_value'=>$token],['option_name'=>$name,'option_value'=>$old])===1,'mutation_busy');
    wp_cache_delete($name,'options');
    return $token;
}
function v4_fence($token){
    v4_require(preg_match('/^v4:([0-9]+):[a-f0-9]{32}$/D',$token,$m)&&(int)$m[1]>time()&&raw_option('fxv_mutation_lock')===$token,'lease_lost');
}
function v4_unlock($token){
    global $wpdb;
    if(is_string($token)&&preg_match('/^v4:[0-9]+:[a-f0-9]{32}$/D',$token)){
        $wpdb->delete($wpdb->options,['option_name'=>'fxv_mutation_lock','option_value'=>$token]);
        wp_cache_delete('fxv_mutation_lock','options');
    }
}

// One row is the atomic record of plan, snapshot, decision, audit trail and
// receipt. Independent writes to these fields would leave crash windows.
function v4_ledger_install(){
    global $wpdb;
    if(!wp_next_scheduled('fxv_v4_gc'))wp_schedule_event(time()+HOUR_IN_SECONDS,'daily','fxv_v4_gc');
    if((int)get_option('fxv_v4_schema',0)===1&&get_option('fxv_v4_scope_index'))return;
    $table=$wpdb->prefix.'fxv_operations';
    $charset=$wpdb->get_charset_collate();
    $ok=$wpdb->query("CREATE TABLE IF NOT EXISTS $table (
        identity_hash char(64) NOT NULL,
        operation_id char(36) NOT NULL,
        source_ref char(37) NOT NULL,
        owner_id bigint unsigned NOT NULL,
        scope char(64) NULL,
        target_hash char(64) NOT NULL,
        state varchar(32) NOT NULL,
        revision bigint unsigned NOT NULL,
        updated bigint unsigned NOT NULL,
        expires bigint unsigned NOT NULL,
        purge_at bigint unsigned NOT NULL,
        sealed longtext NOT NULL,
        PRIMARY KEY (identity_hash),
        UNIQUE KEY op (operation_id),
        UNIQUE KEY commit_once (source_ref),
        KEY owner_queue (owner_id,state,expires),
        KEY grant_history (scope,updated,operation_id),
        KEY resource (target_hash,state),
        KEY retention (purge_at)
    ) $charset");
    v4_require($ok!==false&&$wpdb->query("SELECT identity_hash,operation_id,source_ref,owner_id,target_hash,state,revision,updated,expires,purge_at,sealed FROM $table LIMIT 0")!==false);
    // The alpha stored this opaque fingerprint only in the sealed snapshot.
    // Preserve all rows. New grants cannot inherit an old grant's history.
    if(!in_array('scope',$wpdb->get_col("SHOW COLUMNS FROM $table"),true)){
        v4_require($wpdb->query("ALTER TABLE $table ADD COLUMN scope char(64) NULL")!==false);
        v4_require($wpdb->query("CREATE INDEX grant_history ON $table (scope,updated,operation_id)")!==false);
    }
    v4_require($wpdb->query("SELECT scope FROM $table LIMIT 0")!==false);
    update_option('fxv_v4_schema',1,false);
    update_option('fxv_v4_scope_index',1,false);
}
function v4_purge(){
    global $wpdb;
    if((int)get_option('fxv_v4_schema',0)!==1)return;
    // Keep an irreversible tombstone so expiry cannot turn a retry into a new mutation.
    $forget_scope=get_option('fxv_v4_scope_index')?'scope=NULL,':'';
    $wpdb->query($wpdb->prepare("UPDATE {$wpdb->prefix}fxv_operations SET $forget_scope sealed='', state='expired', owner_id=0, target_hash='', revision=revision+1, purge_at=0 WHERE purge_at>0 AND purge_at<=%d",time()));
}
add_action('fxv_v4_gc',__NAMESPACE__.'\v4_purge');

function v4_storage_key(){
    v4_require(function_exists('openssl_encrypt')&&function_exists('openssl_decrypt')&&in_array('aes-256-gcm',openssl_get_cipher_methods(),true),'snapshot_crypto_unavailable');
    return hash_hmac('sha256','fixvibe/ledger/v1/'.get_current_network_id().'/'.get_current_blog_id().'/'.site_identity(),wp_salt('secure_auth'),true);
}
function v4_seal_record($record){
    $json=json_encode($record,JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES|JSON_PRESERVE_ZERO_FRACTION,62);
    v4_require(json_decode($json,true,64,JSON_THROW_ON_ERROR)===$record,'snapshot_invalid');
    v4_require(strlen($json)<=2*1024*1024,'snapshot_too_large');
    $iv=random_bytes(12);
    $cipher=openssl_encrypt($json,'aes-256-gcm',v4_storage_key(),OPENSSL_RAW_DATA,$iv,$tag,$record['identity_hash'],16);
    v4_require(is_string($cipher)&&strlen($tag)===16,'snapshot_unavailable');
    return base64_encode($iv.$tag.$cipher);
}
function v4_unpack_record($row){
    if(!$row)return null;
    v4_require((int)$row['purge_at']>time()&&$row['sealed']!=='','receipt_expired');
    $blob=base64_decode($row['sealed'],true);
    v4_require(is_string($blob)&&strlen($blob)>28,'snapshot_invalid');
    $json=openssl_decrypt(substr($blob,28),'aes-256-gcm',v4_storage_key(),OPENSSL_RAW_DATA,substr($blob,0,12),substr($blob,12,16),$row['identity_hash']);
    v4_require(is_string($json),'snapshot_invalid');
    $record=json_decode($json,true,64,JSON_THROW_ON_ERROR);
    unset($row['sealed']);
    if(!isset($row['scope']))unset($row['scope']); // Pre-index rows still require the sealed scope.
    foreach($row as $k=>$v)v4_require(isset($record[$k])&&(string)$record[$k]===(string)$v,'snapshot_invalid');
    return $record;
}
function v4_record($id,$by_op=false){
    global $wpdb;
    if((int)get_option('fxv_v4_schema',0)!==1)return null;
    $column=$by_op?'operation_id':'identity_hash';
    v4_require($by_op?v4_uuid_ok($id):is_string($id)&&preg_match('/^[a-f0-9]{64}$/D',$id),'invalid_operation');
    $row=$wpdb->get_row($wpdb->prepare("SELECT * FROM {$wpdb->prefix}fxv_operations WHERE $column=%s",$id),ARRAY_A);
    v4_require(!$wpdb->last_error);
    return v4_unpack_record($row);
}
function v4_save_record(&$record){
    global $wpdb;
    $table=$wpdb->prefix.'fxv_operations';
    $old=$record['revision'];
    $next=$record;
    $next['revision']++;
    $next['updated']=time();
    $row=array_intersect_key($next,array_flip(['identity_hash','operation_id','source_ref','owner_id','target_hash','state','revision','updated','expires','purge_at']));
    if(get_option('fxv_v4_scope_index'))$row['scope']=$next['scope'];
    $row['sealed']=v4_seal_record($next);
    $suppress=$wpdb->suppress_errors();
    try{
        $ok=$old===0?$wpdb->insert($table,$row):$wpdb->update($table,$row,['identity_hash'=>$record['identity_hash'],'revision'=>$old]);
    }finally{$wpdb->suppress_errors($suppress);}
    v4_require($ok===1,'ledger_conflict');
    // Require a decryptable byte-equivalent readback before releasing the mutation.
    $saved=v4_record($next['identity_hash']);
    v4_require($saved===$next,'snapshot_unverified');
    $record=$saved;
}
function v4_capacity($record){
    global $wpdb;
    $row=$wpdb->get_row($wpdb->prepare("SELECT COUNT(*) AS n, SUM(LENGTH(sealed)) AS bytes FROM {$wpdb->prefix}fxv_operations WHERE purge_at>%d",time()),ARRAY_A);
    $limit=max(8,min(512,(int)apply_filters('fixvibe_v4_ledger_mb',64)))*1024*1024;
    v4_require($row&&(!$wpdb->last_error)&&(int)$row['n']<5000&&(int)$row['bytes']+strlen(v4_seal_record($record))+262144<=$limit,'snapshot_capacity');
}
function v4_check_resource($r){
    global $wpdb;
    $busy=$wpdb->get_var($wpdb->prepare("SELECT operation_id FROM {$wpdb->prefix}fxv_operations WHERE target_hash=%s AND operation_id<>%s AND state IN ('executing','applied','unknown','reconciling','verification_failed','manual_recovery') LIMIT 1",$r['target_hash'],$r['operation_id']));
    v4_require(!$wpdb->last_error&&!$busy,'recovery_required');
}
