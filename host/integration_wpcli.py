"""Disposable real WordPress + SQLite + WP-CLI integration. No running site is accepted."""
import hashlib
import http.client
import json
import os
from pathlib import Path
import provision
import studio
import shutil
import subprocess
import tempfile
from threading import Thread
import uuid
from zipfile import ZipFile

import runner
import wpcli

SITE = 'fixture.example.org'
HOME = 'https://' + SITE
PHAR_SHA = '9fa301a5a49818abc77f5a0c70656978487cefc53150c1abc3ac2562d733a161'
PROJ = Path(__file__).resolve().parents[1]
VER = json.loads((PROJ/'package.json').read_text(encoding='utf-8'))['version']


def site_fixture(base, php):
    fixture = Path(os.environ['FXV_NATIVE_WP']).resolve(strict=True)
    assert not (fixture/'wp-config.php').exists()
    root = base/'sample'
    root.mkdir()
    for name in ('wp-includes','wp-admin','wp-content/themes/twentytwentyfive',
                 'wp-content/plugins/sqlite-database-integration'):
        shutil.copytree(fixture/name,root/name)
    for name in ('wp-load.php','wp-settings.php','wp-blog-header.php','wp-content/db.php','index.php','wp-login.php'):
        shutil.copyfile(fixture/name,root/name)
    with ZipFile(PROJ/'dist'/('FIXVIBE-'+VER+'.zip')) as archive:
        assert all(k.startswith('fixvibe/') and '\\' not in k and '..' not in k for k in archive.namelist())
        archive.extractall(root/'wp-content/plugins')
    config = """<?php
define('DB_NAME','fixture');
define('DB_USER','');define('DB_PASSWORD','');define('DB_HOST','localhost');
define('WP_ENVIRONMENT_TYPE','local');
define('WP_HTTP_BLOCK_EXTERNAL',true);
define('DISABLE_WP_CRON',true);
define('WP_AUTO_UPDATE_CORE',false);
define('WP_HOME','https://fixture.example.org');
define('WP_SITEURL','https://fixture.example.org');
$table_prefix='fixture_';
if(!defined('ABSPATH'))define('ABSPATH',__DIR__.'/');
require_once ABSPATH . 'wp-settings.php';
"""
    (root/'wp-config.php').write_text(config, encoding='utf-8')
    bootstrap = r"""
$_SERVER['HTTPS']='on';$_SERVER['HTTP_HOST']='fixture.example.org';
$_SERVER['SERVER_PORT']=443;$_SERVER['REQUEST_METHOD']='GET';$_SERVER['REQUEST_URI']='/';
define('WP_INSTALLING',true);
require 'wp-load.php';
require_once ABSPATH.'wp-admin/includes/upgrade.php';
add_filter('pre_wp_mail','__return_true');
wp_install('CLI Fixture','owner','owner@example.invalid',false,'',wp_generate_password(48));
wp_installing(false);
wp_set_current_user(1);
require_once ABSPATH.'wp-admin/includes/plugin.php';
$result=activate_plugin('fixvibe/fixvibe.php');
if(is_wp_error($result))exit(4);
echo 'ready';
"""
    out = subprocess.run([str(php),'-r',bootstrap],cwd=root,capture_output=True,timeout=75)
    if out.returncode or not out.stdout.endswith(b'ready'):
        raise RuntimeError('Test installation failed: '+out.stderr.decode(errors='replace')[-600:])
    return root


def preview_fixture(base, root, php):
    # Only the fixed test plugin below is installed in this throwaway site.
    project=studio.create(base, 'preview-fixture')
    before=base/'baseline.json'
    before.write_text(json.dumps(studio.snapshot(project,php)), encoding='utf-8')
    features=project/'inc/features.php'
    with features.open('a',encoding='utf-8') as out:
        out.write("add_filter('fxv_fixture_caption',static function(){return 'preview-current';});\n")
    archive=base/'preview.zip'
    report=studio.review_bundle(project,php,before,archive)
    assert report['changed']==['inc/features.php']
    assert hashlib.sha256(archive.read_bytes()).hexdigest()==report['archive_sha256']
    with ZipFile(archive) as z:
        assert set(z.namelist())=={'preview-fixture/preview-fixture.php','preview-fixture/inc/features.php'}
        z.extractall(root/'wp-content/plugins')
    bootstrap=r"""
$_SERVER['HTTPS']='on';$_SERVER['HTTP_HOST']='fixture.example.org';
$_SERVER['SERVER_PORT']=443;$_SERVER['REQUEST_METHOD']='GET';$_SERVER['REQUEST_URI']='/';
require 'wp-load.php';wp_set_current_user(1);
require_once ABSPATH.'wp-admin/includes/plugin.php';
"""
    for job,expected in [
        ("if(is_wp_error(activate_plugin('preview-fixture/preview-fixture.php')))exit(8);echo 'active';",b'active'),
        ("echo apply_filters('fxv_fixture_caption','original');",b'preview-current'),
        ("deactivate_plugins('preview-fixture/preview-fixture.php');echo 'inactive';",b'inactive'),
        ("echo apply_filters('fxv_fixture_caption','original');",b'original')]:
        run=subprocess.run([str(php),'-r',bootstrap+job],cwd=root,capture_output=True,timeout=25)
        assert run.returncode==0 and run.stdout.endswith(expected),('preview',expected,run.returncode)
    print('PASS reviewed Studio ZIP, activation, fresh WordPress request and return to baseline',flush=True)


def integration(base):
    php = Path(os.environ['FXV_LINT_PHP']).resolve(strict=True)
    phar = Path(os.environ['FXV_WP_CLI']).resolve(strict=True)
    assert hashlib.sha256(phar.read_bytes()).hexdigest()==PHAR_SHA
    root = site_fixture(base,php)
    print('PASS disposable WordPress site + SQLite + FIXVIBE ZIP',flush=True)
    dest = base/'private'
    report=provision.prepare(dest, site=SITE, origin='https://provider.invalid', owner_id=1,
                             root=root, php=php, phar=phar, dedicated_cache=True, confirm_owner=True)
    variable,auth=(dest/'operator.env').read_text(encoding='utf-8').strip().split('=',1)
    path=dest/'settings.json'
    assert auth not in json.dumps(report) and auth not in path.read_text(encoding='utf-8')
    os.environ[variable]=auth
    print('PASS offline operator binding, secrets confined to separate private files',flush=True)
    service=runner.HTTPServer(('127.0.0.1',0),runner.Handler)
    port=service.server_address[1]
    def listen():
        service.runner=runner.Runner(path)
        try:
            service.serve_forever(poll_interval=0.1)
        finally:
            service.runner.db.close()
    thread=Thread(target=listen,daemon=True)
    thread.start()
    def call(op,request=None,status=200,**fields):
        conn=http.client.HTTPConnection('127.0.0.1',port,timeout=25)
        body=dict(site=SITE,operation=op,params=fields,request_id=request or str(uuid.uuid4()))
        try:
            conn.request('POST','/v1/host',json.dumps(body),{'Content-Type':'application/json','Authorization':'Bearer '+auth})
            response=conn.getresponse()
            result=json.loads(response.read())
            assert response.status==status,(op,response.status,result.get('error'))
            assert auth not in json.dumps(result) and str(root) not in json.dumps(result)
            return result
        finally:
            conn.close()
    operator=runner.Runner(path)
    try:
        version=call('wp_core')['data']['version']
        assert version in (root/'wp-includes/version.php').read_text(encoding='utf-8')
        plugins=call('wp_plugins')['data']['items']
        assert any(p['name']=='fixvibe' and p['version']==VER and p['status']=='active' for p in plugins)
        assert any(t['name']=='twentytwentyfive' for t in call('wp_themes')['data']['items'])
        assert call('wp_counts')['data']['published_posts']==1
        print('PASS real WP-CLI core, plugins, themes and published count on WP '+version,flush=True)
        assert call('wp_core',status=400,extra='refused')['error']=='invalid_params'
        job=str(uuid.uuid4())
        assert call(wpcli.FLUSH,job)['status']=='pending_approval'
        assert operator.local('operator',SITE,job,'inspect')['operation']==wpcli.FLUSH
        done=operator.local('operator',SITE,job,'approve')
        assert done.get('data',{}).get('object_cache_flushed') is True,done.get('error')
        assert call(wpcli.FLUSH,job)==done
        assert operator.local('operator',SITE,job,'approve')==done
        print('PASS reviewed object cache flush through actual WP-CLI, repeat returns original receipt',flush=True)
        # A local test shim relays only this installation's HTTPS provider
        # request to the loopback runner. No change to production TLS checks.
        bridge=r"""
$_SERVER['HTTPS']='on';$_SERVER['HTTP_HOST']='fixture.example.org';
$_SERVER['SERVER_PORT']=443;$_SERVER['REQUEST_METHOD']='GET';$_SERVER['REQUEST_URI']='/';
define('FIXVIBE_HOST_BINDING_FILE',getenv('FXV_TEST_BINDING'));
require 'wp-load.php';wp_set_current_user(1);
require_once WP_PLUGIN_DIR.'/fixvibe/v4-public.php';
require_once WP_PLUGIN_DIR.'/fixvibe/v6-tools.php';
add_filter('pre_http_request',static function($pre,$args,$url){
    if($url!=='https://provider.invalid/v1/host')return new WP_Error('blocked');
    if(!$args['sslverify']||$args['redirection']!==0)throw new RuntimeException('provider TLS');
    $http=stream_context_create(['http'=>['method'=>'POST','header'=>"Content-Type: application/json\r\nAuthorization: ".$args['headers']['Authorization'],
       'content'=>$args['body'],'timeout'=>20,'follow_location'=>0]]);
    $body=file_get_contents('http://127.0.0.1:'.intval(getenv('FXV_TEST_PORT')).'/v1/host',false,$http);
    return ['response'=>['code'=>200],'body'=>$body,'headers'=>[]];
},10,3);
if(!Fixvibe\v4_available('host_wp_core',1)||!Fixvibe\v4_available('host_wp_plugins',1))exit(6);
wp_set_current_user(0);
if(Fixvibe\v6_service('host_wp_core')!==null)exit(7);
wp_set_current_user(1);
$state=Fixvibe\v6_remote_service('host_wp_core',[],wp_generate_uuid4());
echo 'verified:'.$state['data']['version'];
"""
        result=subprocess.run([str(php),'-r',bridge],cwd=root,capture_output=True,
                              env={**{k:v for k,v in os.environ.items() if k!=variable},
                                   'FXV_TEST_PORT':str(port),'FXV_TEST_BINDING':str(dest/'client.json')},timeout=40)
        if result.returncode or not result.stdout.endswith(('verified:'+version).encode()):
            raise RuntimeError('plugin to runner failed '+str(result.returncode)+' '+result.stderr.decode(errors='replace')[-480:])
        print('PASS plugin -> isolated runner HTTP protocol -> actual WP-CLI -> same site readback',flush=True)
        preview_fixture(base,root,php)
    finally:
        operator.db.close()
        service.shutdown()
        thread.join(timeout=10)
        service.server_close()
        del os.environ[variable]


if __name__=='__main__':
    if not __debug__:raise SystemExit('assertions required')
    with tempfile.TemporaryDirectory(prefix='fxv8-') as workspace:
        integration(Path(workspace).resolve())
