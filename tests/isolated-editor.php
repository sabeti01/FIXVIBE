<?php
namespace Fixvibe;
// Requires PHP CLI with SQLite, a clean test-only WordPress copy, and db.php
// from SQLite Database Integration. Never use an existing installation.
if(PHP_SAPI!=='cli')exit(2);
$base=realpath($argv[1]??'');
if(!$base||!is_file($base.'/wp-content/db.php')||file_exists($base.'/wp-config.php'))exit(3);
define('ABSPATH',str_replace('\\','/',$base).'/');
define('FXV_TEST_ROOT',sys_get_temp_dir().'/fxv-'.bin2hex(random_bytes(12)));
if(!mkdir(FXV_TEST_ROOT,0700))exit(4);
define('FQDBDIR',FXV_TEST_ROOT.'/');
define('FQDB',FQDBDIR.'fixture.sqlite');
define('WP_ADMIN',true);
define('WP_INSTALLING',true);
define('DISABLE_WP_CRON',true);
define('WP_HTTP_BLOCK_EXTERNAL',true);
define('WP_ENVIRONMENT_TYPE','local');
define('DB_NAME','fixture');define('DB_USER','');define('DB_PASSWORD','');define('DB_HOST','localhost');
define('WP_HOME','https://127.0.0.1:8897');define('WP_SITEURL',WP_HOME);
$_SERVER+=['HTTP_HOST'=>'127.0.0.1:8897','SERVER_NAME'=>'127.0.0.1','SERVER_PORT'=>8897,
 'HTTP_USER_AGENT'=>'test','REQUEST_URI'=>'/','REQUEST_METHOD'=>'GET','REMOTE_ADDR'=>'127.0.0.1','HTTPS'=>'on'];
$table_prefix='fixture_';
require ABSPATH.'wp-settings.php';
require_once ABSPATH.'wp-admin/includes/admin.php';
require_once ABSPATH.'wp-admin/includes/upgrade.php';
wp_install('Editor fixture','owner','owner@example.org',false,'',wp_generate_password(24,true));
wp_installing(false);
require dirname(__DIR__).'/fixvibe/fixvibe.php';
function check($ok,$msg){if(!$ok)throw new \Exception($msg);echo "OK $msg\n";}
wp_set_current_user(1);
$tokens=\WP_Session_Tokens::get_instance(1);
$token=$tokens->create(time()+1800);
$_COOKIE[LOGGED_IN_COOKIE]=wp_generate_auth_cookie(1,time()+1800,'logged_in',$token);
$kid='aaaaaaaaaaaaaaaa';
$key=['until'=>time()+1800,'user'=>1,'mode'=>'review','product'=>true,'management'=>true,'name'=>'Test','epoch'=>1];
update_option('fxv_keys',[$kid=>$key],false);
require __DIR__.'/php-session.php';
require __DIR__.'/php-overlay.php';
