<?php
defined('WP_UNINSTALL_PLUGIN') || exit;
foreach(['fxv_design','fxv_keys','fxv_events','fxv_skills','fxv_backups'] as $name)delete_option($name);
global $wpdb;
foreach(['fxv_pair_','fxv_job_','fxv_lock_'] as $prefix){
    foreach($wpdb->get_col($wpdb->prepare("SELECT option_name FROM $wpdb->options WHERE option_name LIKE %s",$wpdb->esc_like($prefix).'%')) as $name)delete_option($name);
}
wp_unschedule_hook('fxv_expire');

