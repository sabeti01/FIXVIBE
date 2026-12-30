from pathlib import Path
import tempfile
import unittest
from zipfile import ZipFile
import os
import json
import shutil
import studio
from unittest.mock import patch

class Studio(unittest.TestCase):
    def test_review_binds_changes_to_bytes_and_refuses_stale_preview(self):
        from hashlib import sha256
        project = studio.create(self.root, 'review-demo')
        baseline = self.root / 'snapshot.json'
        baseline.write_text(json.dumps(studio.snapshot(project, self.php)), encoding='utf-8')
        dest = self.root / 'review.zip'
        with self.assertRaisesRegex(ValueError, 'no changes'):
            studio.review_bundle(project, self.php, baseline, dest)
        feature = project / 'inc/features.php'
        feature.write_text("<?php // reviewed version\n", encoding='utf-8')
        result = studio.review_bundle(project, self.php, baseline, dest)
        self.assertEqual(result['changed'], ['inc/features.php'])
        self.assertEqual(result['archive_sha256'], sha256(dest.read_bytes()).hexdigest())
        original = studio.bundle
        def intervening(*args):
            feature.write_text("<?php // second version\n", encoding='utf-8')
            return original(*args)
        with patch.object(studio, 'bundle', intervening), self.assertRaisesRegex(ValueError, 'changed'):
            studio.review_bundle(project, self.php, baseline, self.root/'race.zip')

    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.root = Path(d.name)
        self.php = os.environ.get('FXV_LINT_PHP') or shutil.which('php')

    def test_explicit_child_plugin_and_extra_files(self):
        if not self.php:
            self.skipTest('requires PHP CLI')
        for name, template in [('my-module', None), ('my-child', 'parent')]:
            src = studio.create(self.root, name, template)
            target = self.root / (name + '.zip')
            (src / 'inc/new.php').write_text("<?php throw new Exception('must never execute');")
            self.assertEqual(len(studio.bundle(src,self.php,target)),64)
            with ZipFile(target) as z:
                self.assertIn(name + '/inc/new.php', z.namelist())
                self.assertIn(name + ('/style.css' if template else '/' + name + '.php'), z.namelist())
            with self.assertRaises(FileExistsError):
                studio.bundle(src,self.php,target)

    def test_no_live_directory_or_unsafe_paths(self):
        for name in ['../bad','bad/entry','aux','../config','bad\n']:
            with self.assertRaises(ValueError):
                studio.create(self.root,name)
        (self.root/'wp-config.php').touch()
        with self.assertRaises(ValueError):
            studio.create(self.root,'example')

    def test_import_needs_owner_and_makes_an_independent_review_copy(self):
        self.assertTrue(self.php)
        workspace = self.root / 'workspace'
        workspace.mkdir()
        for name, template in [('my-child', 'parent'), ('my-module', None)]:
            src = studio.create(self.root, name, template)
            extra = src / 'inc' / 'feature.php'
            extra.write_text("<?php throw new Exception('must not run');",encoding='utf-8')
            before = extra.read_bytes()
            with self.assertRaises(ValueError):
                studio.import_owned(src, workspace, self.php)
            self.assertFalse((workspace / name).exists())
            dest = studio.import_owned(src, workspace, self.php, confirmed=True)
            record = json.loads(studio.owner_file(dest).read_text(encoding='utf-8'))
            self.assertEqual(record['origin'], 'imported')
            self.assertEqual(record['template'], template)
            (dest/'inc/feature.php').write_bytes(b'<?php // owner review')
            self.assertEqual(extra.read_bytes(), before)
            first = self.root / (name+'-copy.zip')
            second = self.root / (name+'-again.zip')
            self.assertEqual(studio.bundle(dest,self.php,first),studio.bundle(dest,self.php,second))
            with ZipFile(first) as z:
                self.assertEqual(z.read(name+'/inc/feature.php'), b'<?php // owner review')
                self.assertFalse(any('.fixvibe-studio' in f for f in z.namelist()))
            with self.assertRaises(FileExistsError):
                studio.import_owned(src, workspace, self.php, confirmed=True)

    def test_unregistered_copy_folder_replacement_and_parent_change_stop_review(self):
        self.assertTrue(self.php)
        src = studio.create(self.root, 'my-child', 'parent')
        output = self.root/'bad.zip'
        copy = self.root/'other'/'my-child'
        shutil.copytree(src,copy)
        with self.assertRaises(ValueError):
            studio.bundle(copy,self.php,output)
        css = src/'style.css'
        original = css.read_bytes()
        css.write_bytes(original.replace(b'parent',b'new-parent'))
        with self.assertRaises(ValueError):
            studio.bundle(src,self.php,output)
        css.write_bytes(original)
        moved = self.root/'original'
        src.rename(moved)
        shutil.copytree(moved,src)
        with self.assertRaises(ValueError):
            studio.bundle(src,self.php,output)
        self.assertFalse(output.exists())

    def test_import_rejects_reserved_targets_space_shortage_and_source_mutation(self):
        self.assertTrue(self.php)
        for name in ['wp-config','fixvibe','wp-admin','wp-includes','mu-plugins']:
            with self.assertRaises(ValueError):
                studio.create(self.root,name)
        src = studio.create(self.root,'custom')
        dest = self.root/'review'
        dest.mkdir()
        with self.assertRaises(ValueError):
            studio.import_owned(src,src,self.php,confirmed=True)
        with patch.object(studio.shutil,'disk_usage') as space:
            space.return_value.free = 0
            with self.assertRaises(ValueError):
                studio.import_owned(src,dest,self.php,confirmed=True)
        (src/'wp-config.php').write_bytes(b'<?php // reserved')
        with self.assertRaises(ValueError):
            studio.import_owned(src,dest,self.php,confirmed=True)
        self.assertEqual(list(dest.iterdir()),[])
        self.assertEqual((src/'wp-config.php').read_bytes(),b'<?php // reserved')

    def test_corrupted_owner_record_or_missing_plugin_header(self):
        self.assertTrue(self.php)
        src = studio.create(self.root,'own')
        record = studio.owner_file(src)
        saved = record.read_bytes()
        record.write_text('{}')
        with self.assertRaises(ValueError):
            studio.bundle(src,self.php,self.root/'bad.zip')
        record.write_bytes(saved)
        (src/'own.php').write_text('<?php // header removed')
        with self.assertRaises(ValueError):
            studio.bundle(src,self.php,self.root/'bad.zip')
        self.assertFalse((self.root/'bad.zip').exists())

    def test_mixed_project_snapshot_and_review(self):
        if not self.php or not shutil.which('node'):
            self.skipTest('requires PHP CLI and Node.js')
        src = studio.create(self.root,'client-child','parent')
        js = src/'inc/app.min.js'
        js.write_text("throw new Error('never execute');")
        style = src/'inc/cards.css'
        style.write_text('a { color: red; content: "}"; } /* { */')
        baseline = self.root/'baseline.json'
        baseline.write_text(json.dumps(studio.snapshot(src,self.php)), encoding='utf-8')
        js.write_text("export const count = 2;")
        style.unlink()
        (src/'inc/new.php').write_text('<?php /* added */')
        diff = studio.compare(src,self.php,baseline)
        self.assertEqual(diff['added'], ['inc/new.php'])
        self.assertEqual(diff['removed'], ['inc/cards.css'])
        self.assertEqual(diff['changed'], ['inc/app.min.js'])
        target = self.root/'checked.zip'
        studio.bundle(src,self.php,target)
        with ZipFile(target) as z:
            self.assertEqual(z.read('client-child/inc/app.min.js'),js.read_bytes())
        other = studio.create(self.root, 'other-example')
        with self.assertRaises(ValueError):
            studio.compare(other,self.php,baseline)
        for name,data in [('bad.js','let = ;'),('bad.css','a{color:red'),('bad.css','/*'),
                          ('bad.js','<?php'),('bad.php.js','true'),('wrong.css','\x00')]:
            asset = src/name
            asset.write_text(data)
            with self.assertRaises(ValueError):
                studio.snapshot(src,self.php)
            asset.unlink()

    def test_invalid_project_does_not_produce_zip(self):
        if not self.php:
            self.skipTest('requires PHP CLI')
        src = studio.create(self.root,'example')
        target = self.root / 'bad.zip'
        for name,data in [('broken.php','<?php if ('),('shell.txt','invalid')]:
            (src/name).write_text(data)
            with self.assertRaises(ValueError):
                studio.bundle(src,self.php,target)
            self.assertFalse(target.exists())
            (src/name).unlink()

