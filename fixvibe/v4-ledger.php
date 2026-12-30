<?php
namespace Fixvibe;
defined('ABSPATH') || exit;
require_once __DIR__.'/v4-db.php';
require_once __DIR__.'/v5-session.php';

// Identity deliberately excludes rotating key/grant IDs. Scope, on the other
// hand, pins the original grant and key. A re-pair cannot replay an old intent.
function v4_identity_hash($id,$key,$ctx){
    v4_require(v4_uuid_ok($id)&&v4_uuid_ok($key['v4']['installation_id']??null)&&preg_match('/^[a-f0-9]{64}$/D',$ctx['actor']??''),'invalid_operation');
    return v4_fingerprint([$key['v4']['installation_id'],$ctx['actor'],(int)$key['user'],$id]);
}
function v4_ledger_scope($kid,$key,$ctx){
    v4_require(v4_uuid_ok($ctx['grant']??null)&&isset($key['v4']['epoch'],$key['hash']),'scope_changed');
    return v4_fingerprint([site_identity(),rest_url('fixvibe/v1/mcp'),get_current_network_id(),get_current_blog_id(),
        $key['v4']['installation_id'],$ctx['actor'],$ctx['grant'],$kid,$key['hash'],(int)$key['user'],$key['v4']['epoch'],$key['v4']['tools']]);
}
function v4_record_access($r,$kid,$key,$ctx){
    v4_require($r&&$r['scope']===v4_ledger_scope($kid,$key,$ctx)&&$r['owner_id']===get_current_user_id(),'operation_unavailable');
    v4_guard($kid,$key,$r['name'],$ctx,$r['request_id'],false);
}
function v4_can_direct($r,$key,$mode){
    $spec=v4_registry()[$r['name']]??[];
    return $r['risk']==='R1'&&($spec['min_risk']??null)==='R1'&&($spec['direct_allowed']??false)===true
        &&$mode==='direct_low_risk'&&($r['ctx']['direct']??false)===true&&($key['v4']['direct_until']??0)>time()
        &&($r['plan']['rollback']??false)===true;
}
function v4_existing($id,$kid,$key,$ctx){
    $r=v4_record(v4_identity_hash($id,$key,$ctx));
    v4_record_access($r,$kid,$key,$ctx);
    return $r;
}
function v4_plan_for($name,$args,$kid,$key,$ctx,$correlation){
    if(v6_extra($name))return v6_tool_plan($name,$args,$kid,$key,$ctx,$correlation);
    if(in_array($name,V6_ALL_PHP,true))return v6_php_plan($name,$args,$kid,$key,$ctx);
    if($name==='operation_rollback'){
        $src=v4_existing($args['original_id']??null,$kid,$key,$ctx);
        v4_require($src['state']==='verified'&&$src['name']!=='operation_rollback'&&($src['plan']['rollback']??false)===true,'rollback_unavailable');
        $plan=v4_rollback_plan($src['name'],$src['args'],$src['plan'],$src['result'],$src['after']);
        $plan['risk']='R3';
        $plan['rollback']=false;
        $plan['source_action']=$src['name'];
        $plan['original_hash']=v4_fingerprint([$src['operation_id'],$src['plan_hash'],$src['after']]);
    }else{
        $plan=v4_action_plan($name,$args,$correlation,v4_ledger_scope($kid,$key,$ctx));
    }
    $floor=v4_registry()[$name]['min_risk']??'';
    $levels=['R1'=>1,'R2'=>2,'R3'=>3];
    v4_require(is_array($plan)&&is_string($plan['target']??null)&&$plan['target']!==''&&array_key_exists('before',$plan)
        &&is_array($plan['preview']??null)&&isset($levels[$plan['risk']??''],$levels[$floor]),'plan_unavailable');
    $plan['risk']='R'.max($levels[$plan['risk']],$levels[$floor]);
    return $plan;
}
function v4_plan_digest($scope,$name,$args,$correlation,$plan){
    return v4_fingerprint([$scope,$name,$args,$correlation,$plan]);
}
function v4_review_url($op){
    return admin_url('admin.php?page=fixvibe&fxv_check='.$op);
}
function v4_receipt($r){
    $op=$r['operation_id'];
    $state=$r['state'];
    $out=[
        'operation_id'=>$op,'request_id'=>$r['request_id'],'site_id'=>site_identity(),'action'=>$r['name'],
        'status'=>$state,'risk'=>$r['risk'],'policy_version'=>$r['epoch'],'expires_at'=>gmdate('c',$r['expires']),
        'changed_fields'=>array_values($r['plan']['preview']['changed_fields']??[]),'backup_id'=>$r['backup_id'],'trace_id'=>$op,
        'plan_hash'=>$r['plan_hash'],'rollback_available'=>$state==='verified'&&$r['undo_scope']&&($r['plan']['rollback']??false)===true
    ];
    if(!empty($r['decision']['routine']))$out['approval']='owner_routine';
    if($r['mode']==='dry_run')$out['plan_id']=$op;
    if(isset($r['original_plan_hash']))$out['original_plan_hash']=$r['original_plan_hash'];
    if($r['name']==='operation_rollback')$out['original_id']=$r['args']['original_id'];
    if(isset($r['committed_request_id']))$out['committed_request_id']=$r['committed_request_id'];
    if($state==='awaiting_approval')$out+=['ticket_id'=>$op,'review_url'=>v4_review_url($op)];
    if(isset($r['verification']))$out['verification']=$r['verification'];
    if(isset($r['reason']))$out['reason_code']=$r['reason'];
    if(in_array($state,['executing','queued','unknown','reconciling','applied'],true))$out['retry_after']=5;
    return $out;
}
function v4_transition(&$r,$to,$reason=''){
    static $edges=[
        'planned'=>['awaiting_approval','queued','cancelled','denied','expired'],
        'awaiting_approval'=>['queued','rejected','cancelled','expired','denied'],
        'queued'=>['executing','cancelled','expired','denied','failed'],
        'executing'=>['applied','unknown','failed'],
        'applied'=>['verified','verification_failed','unknown'],
        'unknown'=>['reconciling'],
        'reconciling'=>['applied','manual_recovery'],
        'verification_failed'=>['reconciling','manual_recovery'],
        'verified'=>['rollback_pending'],
        'rollback_pending'=>['rolled_back','rollback_failed','manual_recovery'],
    ];
    v4_require(in_array($to,$edges[$r['state']]??[],true),'state_conflict');
    $next=$r;
    $next['state']=$to;
    $next['audit'][]=[$to,time()];
    unset($next['reason']);
    if($reason!=='')$next['reason']=$reason;
    v4_save_record($next);
    $r=$next;
}
function v4_expire(&$r){
    if(time()>=$r['expires']&&!isset($r['committed_request_id'])&&in_array($r['state'],['planned','awaiting_approval','queued'],true))v4_transition($r,'expired');
}
function v4_status($request_id,$kid,$key,$ctx){
    $r=v4_existing($request_id,$kid,$key,$ctx);
    if(in_array($r['state'],['executing','applied','unknown','reconciling','verification_failed','rollback_pending','queued'],true)
        ||($r['expires']<=time()&&in_array($r['state'],['planned','awaiting_approval'],true))){
        try{$lock=v4_lock();}catch(\Throwable $e){return v4_receipt($r);}
        try{
            $r=v4_existing($request_id,$kid,$key,$ctx);
            v4_expire($r);
            v4_reconcile($r,$lock);
        }finally{v4_unlock($lock);}
    }
    return v4_receipt($r);
}
function v4_cancel($request_id,$kid,$key,$ctx){
    $lock=v4_lock();
    try{
        $r=v4_existing($request_id,$kid,$key,$ctx);
        v4_expire($r);
        v4_require(!isset($r['committed_request_id']),'plan_consumed');
        if(in_array($r['state'],['planned','awaiting_approval','queued'],true))v4_transition($r,'cancelled');
        return v4_receipt($r);
    }finally{v4_unlock($lock);}
}
function v4_replay($r,$kid,$key,$ctx,$intent){
    v4_record_access($r,$kid,$key,$ctx);
    v4_require(hash_equals($r['intent'],$intent),'request_conflict');
    return v4_status($r['request_id'],$kid,$key,$ctx);
}
function v4_submit($name,$args,$kid,$key,$request_id,$ctx,$mode='submit',$plan_id='',$plan_hash=''){
    v4_require(in_array($mode,['dry_run','commit','submit'],true)&&($mode==='commit'?
        v4_uuid_ok($plan_id)&&is_string($plan_hash)&&preg_match('/^[0-9a-f]{64}$/D',$plan_hash):$plan_id===''&&$plan_hash===''),'invalid_mode');
    v4_require((int)$key['user']===get_current_user_id()&&is_string($ctx['proof']??null)&&$ctx['proof']!=='','not_authorized');
    $identity=v4_identity_hash($request_id,$key,$ctx);
    $scope=v4_ledger_scope($kid,$key,$ctx);
    v5_require_writes();
    $policy=v4_guard($kid,$key,$name,$ctx,$request_id,false);
    $intent=v4_fingerprint([$name,$args,$mode,$plan_id,$plan_hash]);
    v4_ledger_install();
    $existing=v4_record($identity);
    if($existing)return v4_replay($existing,$kid,$key,$ctx,$intent);
    try{$lock=v4_lock();}catch(\Throwable $e){
        // A concurrent duplicate may have just won the reservation.
        $existing=v4_record($identity);
        if($existing)return v4_replay($existing,$kid,$key,$ctx,$intent);
        throw $e;
    }
    try{
        $existing=v4_record($identity);
        if($existing)return v4_replay($existing,$kid,$key,$ctx,$intent);
        $key=raw_option('fxv_keys')[$kid]??null;
        v4_require($key&&v4_ledger_scope($kid,$key,$ctx)===$scope,'scope_changed');
        $correlation=$request_id;
        $source=null;
        if($mode==='commit'){
            $source=v4_record($plan_id,true);
            v4_record_access($source,$kid,$key,$ctx);
            v4_require($source['mode']==='dry_run'&&!isset($source['committed_request_id'])&&$source['state']==='planned'
                &&$source['expires']>time()&&hash_equals($source['plan_hash'],$plan_hash),'plan_expired');
            $correlation=$source['correlation'];
        }
        $plan=v4_plan_for($name,$args,$kid,$key,$ctx,$correlation);
        $digest=v4_plan_digest($scope,$name,$args,$correlation,$plan);
        if($source)v4_require(hash_equals($plan_hash,$digest)&&$source['expires']>time(),'plan_changed');
        $now=time();
        $ttl=min((int)(v4_registry()[$name]['ttl']??0),$plan['risk']==='R3'?300:($mode==='dry_run'?600:DAY_IN_SECONDS));
        $op=wp_generate_uuid4();
        $r=[
            'identity_hash'=>$identity,'operation_id'=>$op,'source_ref'=>$source?'p'.$plan_id:'s'.$op,
            'target_hash'=>v4_fingerprint($plan['target']),'owner_id'=>get_current_user_id(),'scope'=>$scope,
            'request_id'=>$request_id,'kid'=>$kid,'epoch'=>$key['v4']['epoch'],'ctx'=>$ctx,'correlation'=>$correlation,
            'mode'=>$mode,'intent'=>$intent,'name'=>$name,'args'=>$args,'risk'=>$plan['risk'],'plan'=>$plan,
            'undo_scope'=>($key['v4']['tools']['operation_rollback']??null)==='review',
            'plan_hash'=>$digest,'backup_id'=>wp_generate_uuid4(),'nonce_id'=>bin2hex(random_bytes(16)),
            'expires'=>min($now+$ttl,$key['until']),'purge_at'=>$now+DAY_IN_SECONDS*min(14,max(2,(int)apply_filters('fixvibe_v4_snapshot_days',7))),
            'state'=>'planned','revision'=>0,'audit'=>[['planned',$now]]
        ];
        v4_require($r['expires']>$now,'scope_changed');
        v4_capacity($r);
        v4_check_resource($r);
        v4_fence($lock);
        v4_save_record($r);
        if($source){
            $source['committed_request_id']=$request_id;
            v4_save_record($source);
        }
        if($mode==='dry_run')return v4_receipt($r);
        if(v4_can_direct($r,$key,$policy))return v4_run($r,$lock,true);
        v4_transition($r,'awaiting_approval');
        if(in_array($name,['php_draft_patch','php_project_batch'],true)){
            // Only a scoped, previously approved text overlay can reach this point.
            $d=v6_php_scope($kid,$key,$ctx,$args['path']??$args['changes'][0]['path'],$args['slug']);
            $r['decision']=['binding'=>v4_approval_binding($r,'approve'),'approver'=>$d['owner'],
                'workspace'=>$d['public']['authorization'],'at'=>time()];
            return v4_run($r,$lock,false);
        }
        $session=v5_match($r);
        if($session){
            $r['decision']=['binding'=>v4_approval_binding($r,'approve'),'approver'=>$session['owner'],
                'session'=>$session['id'],'routine'=>($session['kind']??'')==='routine','origin'=>$session['origin'],'at'=>time()];
            return v4_run($r,$lock,false);
        }
        return v4_receipt($r);
    }finally{v4_unlock($lock);}
}

// Called with the per-blog lease held. Replay after a process crash is a
// readback of the exact target, never a second call to the mutation adapter.
function v4_finish_restore($r){
    if($r['name']!=='operation_rollback')return;
    $src=v4_record($r['source_operation'],true);
    if($src['state']!=='rollback_pending'||$src['rollback_operation']!==$r['operation_id'])return;
    if($r['state']==='verified')v4_transition($src,'rolled_back');
    elseif(in_array($r['state'],['denied','failed','expired','manual_recovery'],true))v4_transition($src,'rollback_failed','recovery_required');
}
function v4_verified(&$r,$lock){
    if(v6_extra($r['name']))$readback=v6_tool_verify($r);
    else $readback=in_array($r['name'],V6_ALL_PHP,true)?v6_php_verify($r):v4_action_verify($r['name'],$r['args'],$r['plan'],$r['result']??[]);
    v4_require(isset($readback['after'])&&is_array($readback['receipt']??null),'verification_failed');
    v4_fence($lock);
    if($r['state']==='reconciling')v4_transition($r,'applied');
    $r['verification']=$readback['receipt'];
    $r['after']=$readback['after'];
    $r['result']=$r['result']??array_intersect_key($readback['receipt'],['id'=>true]);
    v4_transition($r,'verified');
}
function v4_reconcile(&$r,$lock){
    v4_fence($lock);
    if($r['state']==='rollback_pending'){
        $child=v4_record($r['rollback_operation'],true);
        v4_require($child&&$child['scope']===$r['scope']&&$child['name']==='operation_rollback','scope_changed');
        $key=raw_option('fxv_keys')[$r['kid']]??null;
        v4_record_access($child,$r['kid'],$key,$r['ctx']);
        v4_reconcile($child,$lock);
        v4_finish_restore($child);
        $r=v4_record($r['identity_hash']);
        return;
    }
    if($r['state']==='queued')v4_transition($r,'failed','interrupted_before_execution');
    if(in_array($r['state'],['executing','applied'],true))v4_transition($r,'unknown','interrupted');
    if(in_array($r['state'],['unknown','verification_failed'],true))v4_transition($r,'reconciling');
    if($r['state']==='reconciling'){
        try{v4_verified($r,$lock);}
        catch(\Throwable $e){
            v4_fence($lock);
            if($r['state']==='reconciling')v4_transition($r,'manual_recovery','verification_inconclusive');
            else throw $e;
        }
    }
    if(isset($r['source_operation']))v4_finish_restore($r);
}
function v4_run(&$r,$lock,$direct){
    v4_require($r['state']===($direct?'planned':'awaiting_approval')&&$r['mode']!=='dry_run','state_conflict');
    $kid=$r['kid'];
    $ctx=$r['ctx'];
    $source=null;
    try{
        $key=raw_option('fxv_keys')[$kid]??null;
        v4_record_access($r,$kid,$key,$ctx);
        if(!$direct){
            v4_require($r['decision']['approver']===$r['owner_id']&&$r['decision']['binding']===v4_approval_binding($r,'approve'),'invalid_approval');
            if($r['risk']==='R3')v4_require(v4_step_up_ok($r),'reauth_required');
        }
        // The gateway revalidates the live OAuth grant for the exact request.
        // No OAuth credential is kept in WordPress. An outage stops the write.
        $mode=v4_guard($kid,$key,$r['name'],$ctx,$r['request_id'],true,!empty($r['decision']['routine']));
        v4_require(!$direct||v4_can_direct($r,$key,$mode),'direct_disabled');
        $fresh=raw_option('fxv_keys')[$kid]??null;
        v4_require($fresh&&$fresh===$key&&owner($fresh),'scope_changed');
        v4_check_resource($r);
        $plan=v4_plan_for($r['name'],$r['args'],$kid,$key,$ctx,$r['correlation']);
        v4_require(hash_equals($r['plan_hash'],v4_plan_digest($r['scope'],$r['name'],$r['args'],$r['correlation'],$plan)),'plan_changed');
        if($r['name']==='operation_rollback'){
            $source=v4_existing($r['args']['original_id'],$kid,$key,$ctx);
            $r['source_operation']=$source['operation_id'];
        }
        v4_fence($lock);
        v4_require(time()<$r['expires'],'expired');
        if(isset($r['decision']['session']))v5_consume($r);
        $r['fence']=hash('sha256',$lock);
        $r['approval_used_at']=time();
        v4_transition($r,'queued');
        if($source){
            $source['rollback_operation']=$r['operation_id'];
            v4_transition($source,'rollback_pending');
        }
        // The CAS above consumes the one-time approval. Persist executing
        // before any adapter runs, with a final fence immediately before it.
        v4_fence($lock);
        v4_require(time()<$r['expires'],'expired');
        v4_transition($r,'executing');
        v4_fence($lock);
        if(v6_extra($r['name']))$r['result']=v6_tool_apply($r);
        else $r['result']=in_array($r['name'],V6_ALL_PHP,true)?v6_php_apply($r,$lock):v4_action_apply($r['name'],$r['args'],$r['plan']);
        v4_fence($lock);
        v4_transition($r,'applied');
        v4_verified($r,$lock);
    }catch(\Throwable $error){
        v4_fence($lock);
        if(in_array($r['state'],['planned','awaiting_approval','queued'],true)){
            $reason=in_array($error->getMessage(),['plan_changed','target_changed','member_changed','restore_conflict','role_state_changed','creation_already_observed'],true)?'plan_changed':'precondition_failed';
            v4_transition($r,time()<$r['expires']?'denied':'expired',$reason);
        }elseif($r['state']==='executing'&&$error->getMessage()==='editorial_reverted'&&($r['name']==='editorial_update'||($r['plan']['restore']['name']??'')==='editorial_update')){
            v4_transition($r,'failed','editorial_reverted');
        }elseif($r['state']==='executing')v4_transition($r,'unknown','outcome_uncertain');
        elseif($r['state']==='applied')v4_transition($r,'verification_failed','verification_failed');
        else throw $error;
    }
    if(isset($r['source_operation']))v4_finish_restore($r);
    return v4_receipt($r);
}

function v4_reviewable($op){
    $r=v4_record($op,true);
    v4_require(is_ssl()&&current_user_can('manage_options')&&$r&&$r['owner_id']===get_current_user_id()&&$r['state']==='awaiting_approval'&&$r['expires']>time(),'review_unavailable');
    return $r;
}
function v4_approval_binding($r,$decision){
    if(isset($r['original_plan_hash'])){
        $original=$r;
        $original['plan_hash']=$r['original_plan_hash'];
        unset($original['original_plan_hash']);
        return v4_fingerprint(['draft_review_R1_to_R2',v4_approval_binding($original,$decision),
            $r['original_plan_hash'],$r['plan_hash']]);
    }
    return v4_fingerprint([$r['scope'],$r['owner_id'],$r['operation_id'],$r['request_id'],$r['name'],$r['target_hash'],
        $r['intent'],$r['plan_hash'],$r['backup_id'],$r['expires'],$r['nonce_id'],$r['challenge']??null,$decision]);
}
// A wp-admin-only save callback can raise draft risk. Never change the
// sealed proposal on GET or weaken the live recheck in v4_run.
function v4_review_draft($r){
    if($r['name']!=='draft_create'||$r['mode']!=='submit'||$r['risk']!=='R1'
        ||($r['ctx']['direct']??null)!==false)return $r;
    $old=$r['plan'];
    v4_require($old['risk']==='R1'&&hash_equals($r['plan_hash'],
        v4_plan_digest($r['scope'],$r['name'],$r['args'],$r['correlation'],$old)),'plan_changed');
    $plan=v4_draft_plan($r['args'],$r['correlation'],$r['scope']);
    if($plan===$old)return $r;
    v4_require($plan===array_replace($old,['risk'=>'R2']),'plan_changed');
    $r['original_plan_hash']=$r['plan_hash'];
    $r['risk']='R2';
    $r['plan']=$plan;
    $r['plan_hash']=v4_plan_digest($r['scope'],$r['name'],$r['args'],$r['correlation'],$plan);
    return $r;
}
function v4_review_nonce($op,$decision){
    $r=v4_reviewable($op);
    if($decision!=='reject')$r=v4_review_draft($r);
    return wp_create_nonce(v4_approval_binding($r,$decision));
}

// Reauthenticate via WordPress itself (including site login/MFA plugins).
// Only a newly issued WP session for this operation can satisfy the challenge.
// FIXVIBE never asks for or processes the administrator's password.
function v4_login_identity($set=null){
    static $authenticated=0;
    if($set!==null){$authenticated=$set;return;}
    $id=$authenticated;
    $authenticated=0;
    return $id;
}
add_filter('authenticate',function($user){
    if(isset($_POST['redirect_to'])&&did_action('wp_authenticate')){
        v4_login_identity($user instanceof \WP_User?(int)$user->ID:0);
    }
    return $user;
},PHP_INT_MAX,1);
add_filter('attach_session_information',function($session,$user_id){
    if(!is_ssl()||($_SERVER['REQUEST_METHOD']??'')!=='POST'||!is_string($_POST['redirect_to']??null))return $session;
    if(v4_login_identity()!==(int)$user_id)return $session;
    $redirect=wp_unslash($_POST['redirect_to']);
    if(!preg_match('/[?&]fxv_check=([0-9a-f-]{36})$/D',$redirect,$m)||v4_review_url($m[1])!==$redirect)return $session;
    try{
        $r=v4_record($m[1],true);
        if($r&&$r['state']==='awaiting_approval'&&$r['risk']==='R3'&&$r['owner_id']===(int)$user_id
            &&$r['expires']>time()&&isset($r['challenge']))$session['fxv_approval']=v4_approval_binding($r,'approve');
    }catch(\Throwable $e){}
    return $session;
},10,2);
function v4_step_up_ok($r){
    if(!isset($r['challenge'])||wp_validate_auth_cookie('','logged_in')!==$r['owner_id'])return false;
    $session=\WP_Session_Tokens::get_instance($r['owner_id'])->get(wp_get_session_token());
    return ($session['fxv_approval']??null)===v4_approval_binding($r,'approve');
}
function v4_decide($op,$decision,$nonce,$tools=[]){
    v4_require(($_SERVER['REQUEST_METHOD']??'')==='POST'&&is_string($nonce)&&in_array($decision,['reauth','approve','reject','session','drafts','routine'],true),'invalid_review');
    $lock=v4_lock();
    try{
        if($decision!=='reject')v5_require_writes();
        $r=v4_reviewable($op);
        if($decision!=='reject')$r=v4_review_draft($r);
        $binding=v4_approval_binding($r,$decision);
        v4_require(wp_validate_auth_cookie('','logged_in')===$r['owner_id']&&wp_verify_nonce($nonce,$binding),'invalid_review');
        if(isset($r['original_plan_hash'])){
            v4_require(in_array($decision,['approve','session'],true),'invalid_review');
            $r['audit'][]=['draft_review_R1_to_R2',time(),$r['original_plan_hash'],$r['plan_hash']];
        }
        if($decision==='reauth'){
            v4_require($r['risk']==='R3','invalid_review');
            $r['challenge']=bin2hex(random_bytes(24));
            v4_save_record($r);
            return ['status'=>'reauth'];
        }
        $session=null;
        if(in_array($decision,['session','drafts','routine'],true)){
            $session=match($decision){
                'routine'=>v7_prepare($r,$tools),
                'drafts'=>v5_draft_prepare($r,$tools),
                default=>v5_prepare_session($r,$tools)
            };
            $binding=v4_approval_binding($r,'approve');
        }
        $r['decision']=['binding'=>$binding,'approver'=>get_current_user_id(),'at'=>time()];
        if($session)$r['decision']['starts_session']=$session['tools'];
        if($decision==='routine')$r['decision']['routine']=true;
        if($decision==='reject'){
            v4_transition($r,'rejected');
            return v4_receipt($r);
        }
        if($r['risk']==='R3')v4_require(v4_step_up_ok($r),'reauth_required');
        $result=v4_run($r,$lock,false);
        if($session&&$result['status']==='verified'){
            v4_fence($lock);
            $saved=match($decision){
                'routine'=>v7_save($session,$r),
                'drafts'=>v5_draft_save($session),
                default=>v5_active($session)&&update_option(v5_option($session['owner']),$session,false)
            };
            if($saved){
                log_event('FIXVIBE','start • '.$op.' • '.implode(',',$session['tools']));
                $result['session_started']=true;
            }else $result['session_started']=false;
        }
        return $result;
    }finally{v4_unlock($lock);}
}
add_action('admin_post_fxv_v4_decide',function(){
    $op=wp_unslash($_POST['fxv_operation']??'');
    try{
        $out=v4_decide($op,wp_unslash($_POST['fxv_decision']??''),wp_unslash($_POST['fxv_review_nonce']??''),wp_unslash($_POST['fxv_tools']??[]));
    }catch(\Throwable $e){
        wp_die('این درخواست معتبر نیست یا امکان بررسی آن وجود ندارد. وضعیت عملیات را دوباره بررسی کنید.','',['response'=>403]);
    }
    nocache_headers();
    header('Referrer-Policy: no-referrer');
    $return=v4_review_url($op);
    wp_safe_redirect($out['status']==='reauth'?wp_login_url($return,true):$return,303);
    exit;
});

function v4_review_form($op,$decision,$label,$displayed=null){
    echo '<form method="post" action="'.esc_url(admin_url('admin-post.php')).'">',
        '<input type="hidden" name="action" value="fxv_v4_decide">',
        '<input type="hidden" name="fxv_operation" value="'.esc_attr($op).'">',
        '<input type="hidden" name="fxv_decision" value="'.esc_attr($decision).'">',
        '<input type="hidden" name="fxv_review_nonce" value="'.esc_attr($displayed?wp_create_nonce(v4_approval_binding($displayed,$decision)):v4_review_nonce($op,$decision)).'">',
        '<button type="submit">'.esc_html($label).'</button></form>';
}
function v4_review_panel(){
    global $wpdb;
    if(!is_ssl()||!current_user_can('manage_options')||(int)get_option('fxv_v4_schema',0)!==1)return;
    $focus=wp_unslash($_GET['fxv_check']??'');
    $items=$wpdb->get_col($wpdb->prepare("SELECT operation_id FROM {$wpdb->prefix}fxv_operations WHERE owner_id=%d AND state='awaiting_approval' AND expires>%d ORDER BY expires ASC LIMIT 10",get_current_user_id(),time()));
    if(v4_uuid_ok($focus))array_unshift($items,$focus);
    if(!$items)return;
    echo '<section id="fxv-review-v4"><h2>بررسی تغییرات اتصال عمومی</h2>';
    $changed=onboarding_text('The plan changed. Nothing was applied. Check the target before submitting a fresh request.',
        'طرح تغییر کرده و چیزی اجرا نشده است. پیش از درخواست تازه وضعیت مقصد را بررسی کنید.');
    $labels=['verified'=>'تغییر انجام شد و نتیجه بررسی شد.','rejected'=>'درخواست را رد کردید.','cancelled'=>'درخواست لغو شده است.',
        'expired'=>'مهلت درخواست گذشته است.','denied'=>'اجازه یا وضعیت مقصد تغییر کرده یا درگاه در دسترس نیست. تغییری اعمال نشد.',
        'planned'=>'این طرح هنوز برای اجرا ثبت نشده است.','rolled_back'=>'وضعیت قبلی بازگردانده شد.'];
    foreach(array_unique($items) as $op){
        try{
            $r=v4_record($op,true);
            if(!$r||$r['owner_id']!==get_current_user_id())continue;
            $state=$r['state'];
            if($state==='awaiting_approval'&&$r['expires']<=time())$state='expired';
            if($state!=='awaiting_approval'){
                $status=($r['reason']??'')==='plan_changed'?$changed:($labels[$state]??'هنوز نتیجهٔ قطعی در دسترس نیست. پیش از هر تلاش تازه، وضعیت مقصد را بررسی کنید.');
                echo '<p>',esc_html($status),' <code>',esc_html($op),'</code></p>';
                continue;
            }
            try{$r=v4_review_draft($r);}
            catch(\Throwable $error){
                echo '<p role="alert">',esc_html($changed),' <code>',esc_html($op),'</code></p>';
                v4_review_form($op,'reject','رد درخواست');
                continue;
            }
            $p=$r['plan'];
            $diff=['before'=>$p['before']['value']??null,'after'=>$p['expected']??null,'change'=>$p['preview']];
            echo '<details',($focus===$op?' open':''),'><summary><bdi>',esc_html($r['name'].' · '.$r['risk'].' · '.$p['target']),'</bdi></summary>';
            if(isset($r['original_plan_hash'])){
                echo '<p role="alert">',esc_html(onboarding_text(
                    'Risk increased from R1 to R2. Additional WordPress save callbacks may run. Review this new risk before approving. Persistent draft access is unavailable.',
                    'ریسک از R1 به R2 افزایش یافت. هنگام ذخیره ممکن است توابع اضافی وردپرس اجرا شوند. پیش از تأیید این خطر را بررسی کنید. مجوز مستمر در دسترس نیست.')),'</p>';
            }
            if($r['name']==='upload_media')echo v4_upload_preview($p);
            if($r['name']==='php_project_request')echo '<p role="alert">'.esc_html(onboarding_text(
                'Project access. Check each file below. Existing files can be read and rewritten. Only the listed new names and removal sources may be used for renames. Check for secrets. Changes stay in text until you approve this revision in WordPress.',
                'مجوز پروژه است. نام‌ها را بررسی کنید. فایل‌های فعلی قابل خواندن و بازنویسی هستند. ایجاد و حذف فقط طبق فهرست و تغییر نام فقط بین مبدأ و مقصد مجاز است. محرمانه بودن محتوا را بررسی کنید. انتشار به تأیید جداگانه نیاز دارد.')).'</p>';
            if($r['name']==='php_draft_request')echo '<p role="alert">'.esc_html(onboarding_text(
                'This connection can read the entire source of each listed theme file and repeatedly edit a text-only draft until revoked while authorization is valid. Check for secrets first. Publication requires a separate WordPress review.',
                'این اتصال می‌تواند متن کامل فایل‌های فهرست‌شده را بخواند و تا زمان لغو با مجوز معتبر پیش‌نویس را بدون سقف دفعات ویرایش کند. وجود اطلاعات محرمانه را بررسی کنید. انتشار به تأیید جداگانه در وردپرس نیاز دارد.')).'</p>';
            echo '<p>مقصد <bdi>',esc_html(site_identity()),'</bdi> · پایان مهلت ',esc_html(wp_date('Y-m-d H:i:s',$r['expires'])),'</p>',
                '<p>مقادیر زیر داده‌های سایت هستند. تغییر را پیش از تأیید بررسی کنید.</p>',
                '<pre dir="ltr" style="text-align:left;overflow:auto;max-height:24em;white-space:pre-wrap;overflow-wrap:anywhere">',
                esc_html(wp_json_encode($diff,JSON_UNESCAPED_UNICODE|JSON_PRETTY_PRINT|JSON_UNESCAPED_SLASHES)),'</pre>',
                '<p>شناسهٔ عملیات <code>',esc_html($op),'</code><br>نسخهٔ پشتیبان <code>',esc_html($r['backup_id']),'</code> تا ',esc_html(wp_date('Y-m-d H:i',$r['purge_at'])),'</p>';
            if($r['risk']==='R3'&&!v4_step_up_ok($r)){
                echo '<p>برای تأیید این تغییر حساس، یک بار دیگر وارد وردپرس شوید. پس از ورود، همین درخواست را جداگانه تأیید کنید.</p>';
                v4_review_form($op,'reauth','ورود دوباره به وردپرس');
            }else v4_review_form($op,'approve','تأیید و اجرای همین تغییر',$r);
            v7_form($r);
            v5_session_form($r);
            v4_review_form($op,'reject','رد درخواست');
            echo '</details>';
        }catch(\Throwable $e){
            echo '<p>امکان بررسی این درخواست وجود ندارد. تغییری اعمال نشد.</p>';
        }
    }
    echo '</section>';
}
