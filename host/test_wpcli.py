import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch
from uuid import uuid4

import provision
from providers import Refused, digest
import runner
import wpcli


class Commands(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name).resolve()
        self.site = 'alpha.example.org/news'
        self.binding = dict(site=self.site, owner_id=4, origin='https://operator.example.org',
                            php=self.base/'php', phar=self.base/'wp.phar', root=self.base/'site',
                            confirm_owner=True)

    def test_no_command_channel(self):
        for op in (*wpcli.READS,wpcli.FLUSH):
            request = dict(operation=op, site=self.site, request_id=str(uuid4()))
            runner.validate(request)
            for key in ('args','path','url','origin','file','user','params'):
                with self.assertRaisesRegex(Refused, 'invalid_params'):
                    runner.validate({**request, 'params':{key:'unexpected'}})
        for name in ('wp','wp_cli','cmd','wp_eval','shell','wp_core --help','wp_run'):
            with self.assertRaisesRegex(Refused, 'unsupported_operation'):
                runner.validate(dict(site=self.site,operation=name))

    def test_preflight_failures_precede_launch(self):
        with self.assertRaisesRegex(Refused, 'wp_cli_disabled'):
            wpcli.preflight({},'wp_core')
        b = self.binding
        for dest in ('wp-config.php','wp-includes/version.php','wp-load.php'):
            path = b['root']/dest
            path.parent.mkdir(parents=True,exist_ok=True)
            path.touch()
        b['php'].touch(mode=0o700)
        b['phar'].write_bytes(b'fixture')
        conf = dict(enabled=True, php=str(b['php']), phar=str(b['phar']),sha256=digest(b'fixture'))
        site = dict(root=str(b['root']),wp_cli=conf)
        with patch.object(os,'geteuid',return_value=901,create=True), patch('os.access',return_value=True):
            with self.assertRaisesRegex(Refused, 'exclusive_cache_required'):
                wpcli.preflight(site,wpcli.FLUSH)
            conf['exclusive_cache'] = True
            wpcli.preflight(site,wpcli.FLUSH)
            b['phar'].write_bytes(b'changed')
            with self.assertRaisesRegex(Refused, 'integrity'):
                wpcli.preflight(site,'wp_core')
            conf['arguments'] = []
            with self.assertRaisesRegex(Refused, 'bad_config'):
                wpcli.preflight(site,'wp_core')

    def test_wordpress_home_exact_match(self):
        with patch('wpcli.preflight'), patch('wpcli._invoke',return_value='https://alpha.example.org') as call:
            with self.assertRaisesRegex(Refused, 'site_mismatch'):
                wpcli.run({'domain':'alpha.example.org'},self.site,wpcli.FLUSH)
            self.assertEqual(call.call_count,1)
            self.assertEqual(call.call_args.args[1],('option','get','home'))

    def test_no_secret_environment_and_timeout(self):
        with patch.dict(os.environ,{'FAKE_PROVIDER_BEARER':'private'}), \
                patch('subprocess.run',side_effect=subprocess.TimeoutExpired('php',6)) as run:
            with self.assertRaisesRegex(Refused,'timeout'):
                wpcli._invoke((self.base,self.binding['php'],self.binding['phar']),('core','version'))
            self.assertNotIn('FAKE_PROVIDER_BEARER',run.call_args.kwargs['env'])
            self.assertIs(run.call_args.kwargs['shell'],False)
            self.assertIn('--skip-packages',run.call_args.args[0])
            self.assertIn('--skip-plugins',run.call_args.args[0])

    def test_receipts_are_bounded_and_structured(self):
        item = dict(name='my-plugin',status='active',version='8.0.0-rc.1')
        result = wpcli._project('wp_plugins',json.dumps([item]*64))
        self.assertEqual(len(result['items']),60)
        self.assertTrue(result['truncated'])
        for op,bad in [('wp_core','7.2\ninternal'),('wp_counts','-1'),(wpcli.FLUSH,'debug'),
                       ('wp_plugins','internal'),('wp_themes',json.dumps([{**item,'data':'private'}]))]:
            with self.assertRaises(Refused):
                wpcli._project(op,bad)

    def test_local_consent_only_and_no_existing_file_overwrite(self):
        dest = self.base/'operator'
        with patch('wpcli.run') as query:
            for invalid in (dict(confirm_owner=False),dict(owner_id=0),dict(site='alpha.example.org/../beta'),
                            dict(origin='http://provider.invalid'),dict(origin='https://alpha.example.org')):
                with self.assertRaises(Refused):
                    provision.prepare(dest,**{**self.binding,**invalid})
            query.assert_not_called()
            self.assertFalse(dest.exists())
            result = provision.prepare(dest,**self.binding)
            self.assertNotIn('host_wp_cache_flush',result['tools'])
            data = json.loads((dest/'client.json').read_text())
            self.assertNotIn(data['token'],json.dumps(result))
            self.assertNotIn(data['token'],(dest/'settings.json').read_text())
            if os.name != 'nt':
                self.assertEqual((dest/'client.json').stat().st_mode & 0o777,0o600)
            with self.assertRaises(Refused):
                provision.prepare(dest,**self.binding)
            self.assertEqual(json.loads((dest/'client.json').read_text()),data)

    def test_rotation_revocation_and_veto(self):
        dest = self.base/'private'
        with patch('wpcli.run'):
            provision.prepare(dest,**self.binding,dedicated_cache=True)
        variable,secret = (dest/'operator.env').read_text().strip().split('=',1)
        service=runner.Runner(dest/'settings.json')
        self.addCleanup(service.db.close)
        request=dict(site=self.site,operation=wpcli.FLUSH,params={},request_id=str(uuid4()))
        with patch.dict(os.environ,{variable:secret}),patch('wpcli.preflight'),patch('wpcli.run') as execute:
            auth='Bearer '+secret
            with self.assertRaisesRegex(Refused,'not_authorized'):
                service.call(auth,dict(request,site='other.example.org'))
            self.assertEqual(service.call(auth,request)['status'],'pending_approval')
            os.environ[variable]='new-token-for-a-different-connection'.ljust(48,'z')
            with self.assertRaisesRegex(Refused,'unauthorized'):
                service.call(auth,request)
            self.assertEqual(service.local('operator',self.site,request['request_id'],'reject')['status'],'rejected')
            self.assertEqual(service.call('Bearer '+os.environ[variable],request)['status'],'rejected')
            execute.assert_not_called()
