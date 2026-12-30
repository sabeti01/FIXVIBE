<?php
defined('WP_UNINSTALL_PLUGIN') || exit;
delete_option('fxv_php_draft');
delete_option('fxv_php_generation');
delete_option('fxv_probe');
foreach(['fxv_design','fxv_keys','fxv_events','fxv_skills','fxv_backups','fxv_previous','fxv_workspace','fxv_namespaces','fxv_snippets'] as $name)delete_option($name);
global $wpdb;
foreach(['fxv_v4_schema','fxv_v4_scope_index','fxv_v4_installation','fxv_v4_policies'] as $name)delete_option($name);
wp_unschedule_hook('fxv_v4_gc');
$wpdb->query("DROP TABLE IF EXISTS {$wpdb->prefix}fxv_operations");
foreach(['fxv_gateway','fxv_memory','fxv_mutation_lock','fxv_redirects'] as $name)delete_option($name);
foreach(['fxv_routines_','fxv_pair_','fxv_job_','fxv_lock_','fxv_change_','fxv_req_','fxv_v4_design_'] as $prefix){
    foreach($wpdb->get_col($wpdb->prepare("SELECT option_name FROM $wpdb->options WHERE option_name LIKE %s",$wpdb->esc_like($prefix).'%')) as $name)delete_option($name);
}
wp_unschedule_hook('fxv_expire');
wp_unschedule_hook('fxv_pair_expire');
wp_unschedule_hook('fxv_gc');
delete_post_meta_by_key('_fxv_central_restore');
delete_post_meta_by_key('_fxv_v4_marker');
delete_post_meta_by_key('_fxv_v4_editor');
