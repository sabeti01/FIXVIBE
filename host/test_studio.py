from pathlib import Path
import tempfile
import unittest
from zipfile import ZipFile
import os
import shutil
import studio

class Studio(unittest.TestCase):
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

