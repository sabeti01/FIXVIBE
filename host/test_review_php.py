import os
from pathlib import Path
import shutil
import tempfile
import unittest
from io import BytesIO
from zipfile import ZipFile
from review_php import bundle, verify, digest, prepare, inventory

PHP = os.getenv("FXV_LINT_PHP") or shutil.which("php")


@unittest.skipUnless(PHP, "set FXV_LINT_PHP to a trusted local PHP CLI")
class Review(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.old = Path(tmp.name).resolve() / "base"
        self.new = self.old.with_name("proposed")
        for root, value in [(self.old, 1), (self.new, 2)]:
            root.mkdir()
            for f in ["a.php", "b.php"]:
                (root / f).write_text("<?php exit(42); return %d;" % value, encoding="utf-8")
        self.args = ("https://first.example.org/shop", "1.2", self.old, self.new, PHP)

    def test_exact_review(self):
        data = bundle(*self.args)
        sha = digest(data)
        verify(data, sha, *self.args)
        with ZipFile(BytesIO(data)) as archive:
            for name in ("a.php", "b.php"):
                self.assertEqual(archive.read("rollback/" + name), (self.old / name).read_bytes())
                self.assertEqual(archive.read("proposed/" + name), (self.new / name).read_bytes())
                self.assertIn(name.encode(), archive.read("preview.diff"))
        for args in [("https://first.example.org/", *self.args[1:]),
                     (self.args[0], "1.3", *self.args[2:])]:
            self.assertRaises(ValueError, verify, data, sha, *args)
        self.assertRaises(ValueError, verify, data+b"x", sha, *self.args)
        (self.old / "a.php").write_bytes(b"<?php return 4;")
        self.assertRaises(ValueError, verify, data, sha, *self.args)

    def test_malformed_and_extra_file(self):
        (self.new / "b.php").write_bytes(b"<?php function (")
        self.assertRaisesRegex(ValueError, "syntax", bundle, *self.args)
        (self.new / "outside.txt").write_bytes(b"fixture")
        self.assertRaisesRegex(ValueError, "PHP-only", bundle, *self.args)

    def test_selected_project_and_fresh_baseline(self):
        project = self.old
        work = project.with_name("review")
        (project / "style.css").write_bytes(b"untouched")
        (project / "inc").mkdir()
        (project / "inc/nested.php").write_bytes(b"<?php return 1;")
        selection = ["a.php", "inc/nested.php"]
        original = inventory(project, selection)
        prepare(project, work, selection)
        self.assertRaises(FileExistsError, prepare, project, work, selection)
        for name in selection:
            for i in range(25):
                (work / "proposed" / name).write_bytes(b"<?php return %d;" % i)
        args = (*self.args[:2], work / "base", work / "proposed", PHP)
        data = bundle(*args)
        self.assertEqual(inventory(project, selection), original)
        self.assertEqual(inventory(work / "base"), original)
        self.assertEqual(bundle(*self.args[:2], project, args[3], PHP, selection), data)
        with ZipFile(BytesIO(data)) as archive:
            self.assertEqual(set(archive.namelist()), {"manifest.json", "preview.diff"} |
                             {p + name for name in selection for p in ("proposed/", "rollback/")})
        (project / "a.php").write_bytes(b"<?php return 99;")
        self.assertRaises(ValueError, verify, data, digest(data), *self.args[:2],
                          project, args[3], PHP, selection)

    def test_no_traversal_duplicates_links_or_in_place_writes(self):
        for name in ("../a.php", "C:/a.php", "/a.php", "a.txt", "a.php:stream", "nul.php",
                     "inc./a.php", "a.php", "sub\\a.php"):
            with self.subTest(name=name), self.assertRaises(ValueError):
                inventory(self.old, ["a.php", name])
        self.assertRaises(ValueError, prepare, self.old, self.old / "work", ["a.php"])
        self.assertRaises(ValueError, inventory, self.old, [])
        os.link(self.old / "a.php", self.old / "alias.php")
        self.assertRaises(ValueError, inventory, self.old, ["alias.php"])
