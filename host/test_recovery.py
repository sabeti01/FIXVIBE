"""Isolated test volumes, synthetic credentials and a local-only HTTP transport."""
import http.client
import json
import os
from pathlib import Path
import secrets
import subprocess
import tempfile
import time
import unittest
from unittest.mock import patch
from uuid import uuid4

import recovery
from actions import version
from providers import Refused


class RecoveryTest(unittest.TestCase):
    def setUp(self):
        temp = str(Path(tempfile.gettempdir()).resolve())
        if os.name == "nt" and not temp.startswith("\\\\"):
            temp = "\\\\?\\" + temp
        folder = tempfile.TemporaryDirectory(dir=temp)
        self.addCleanup(folder.cleanup)
        self.base = Path(folder.name).resolve()
        self.path = self.base / "settings.json"
        self.root = self.base / "site"
        self.slug = "sample"
        self.tree = self.root / "wp-content" / "themes" / self.slug
        self.tree.mkdir(parents=True)
        self.source = self.base / "incoming"
        self.source.mkdir()
        self.tree.joinpath("style.css").write_bytes(b"/*\nTheme Name: Sample\nVersion: 1.0\n*/")
        self.tree.joinpath("mode.txt").write_bytes(b"up")
        self.source.joinpath("style.css").write_bytes(b"/*\nTheme Name: Sample\nVersion: 2.0\n*/")
        self.source.joinpath("mode.txt").write_bytes(b"down")
        self.key = secrets.token_hex(32)
        env = patch.dict(os.environ, FXV_V4_TEST=self.key)
        env.start()
        self.addCleanup(env.stop)
        self.request = str(uuid4())
        self.before = version(self.tree)
        self.after = version(self.source)
        self.pre = secrets.token_hex(32)
        self.cfg = {"root": str(self.root), "state": str(self.base / "state"), "enabled": True,
                    "site": "site.test/stage", "wordpress_owner": 1, "installation": str(uuid4()),
                    "bearer_env": "FXV_V4_TEST",
                    "health": {"origin": "https://site.test", "path": "/stage/health/", "marker": "ready"},
                    "packages": {self.slug: {"source": str(self.source), "kind": "theme",
                                            "tree_sha256": self.after, "target_version": "2.0"}}}
        self.save()
        self.engine = recovery.Recovery(self.path, probe=lambda site: {"ok": True})
        self.addCleanup(self.engine.close)

    def save(self):
        self.path.write_text(json.dumps(self.cfg), encoding="utf-8")

    def approve(self):
        self.engine.approve(self.request, self.slug, self.pre)
        self.base_bind = json.loads(self.engine.row(self.request)["base"])
        self.target = json.loads(self.engine.row(self.request)["target"])
        self.folder = self.base / "state" / self.target["snapshot_id"]

    def call(self, stage, binding=None, nonce=None):
        data = binding if binding is not None else (self.base_bind if stage == "prepared" else self.target)
        req = {"stage": stage, "binding": data, "nonce": nonce or secrets.token_hex(16)}
        result = self.engine.call("Bearer " + self.key, req)
        self.assertEqual(result["nonce"], req["nonce"])
        self.assertEqual(result["binding"], recovery.fingerprint(data))
        self.assertTrue(result["verified"] and result["healthy"])
        self.assertGreater(result["expires"], int(time.time()))
        self.assertLessEqual(result["expires"], int(time.time()) + 30)
        self.assertNotIn(self.key, str(result))
        self.assertNotIn(str(self.root), str(result))
        return result

    def arm(self):
        self.approve()
        first = self.call("prepared")
        second = self.call("prepared")
        self.assertEqual(first["snapshot_id"], second["snapshot_id"])
        self.assertTrue(first["restore_tested"] and first["owner_approved"] and first["space_ok"])
        self.assertEqual(first["tree_sha256"], self.after)
        self.call("armed")

    def test_fresh_authenticated_origin_boot_response(self):
        self.cfg["health"].update(path="/stage/wp-json/fixvibe/v1/recovery-health", marker="fixvibe-ready")
        self.save()
        observed = []
        def healthy(origin, path, headers):
            self.assertEqual(origin, "https://site.test")
            self.assertEqual(headers["Cache-Control"], "no-store")
            self.assertTrue(path.startswith("/stage/wp-json/fixvibe/v1/recovery-health?fxv_probe="))
            observed.append(path.split("=")[-1])
            return {"boot": "fixvibe-ready", "challenge": observed[-1]}
        with patch("recovery.fetch", side_effect=healthy):
            self.arm()
        # Approval, two independent prepared checks, then arming.
        self.assertEqual(len(set(observed)), 4)
        with patch("recovery.fetch", return_value={"boot": "fixvibe-ready", "challenge": observed[-1]}):
            with self.assertRaisesRegex(Refused, "health_challenge_failed"):
                self.call("apply_registered_package")
        self.assertEqual(version(self.tree), self.before)

    def test_theme_verified_then_local_restore(self):
        self.arm()
        self.assertEqual(version(self.tree), self.before)
        self.call("apply_registered_package")
        self.assertEqual(self.engine.recover()["status"], "awaiting_readback")
        self.call("readback")
        self.call("readback")
        self.assertEqual(self.engine.row(self.request)["phase"], "verified")
        self.assertEqual(version(self.tree), self.after)
        with self.assertRaises(Refused):
            self.call("apply_registered_package")
        self.assertEqual(self.engine.restore(self.request)["status"], "restored")
        self.assertEqual(version(self.tree), self.before)
        with self.assertRaises(Refused):
            self.engine.approve(self.request, self.slug, self.pre)

    def test_inactive_plugin_header_and_lint(self):
        self.slug = "sample/main.php"
        self.tree = self.root / "wp-content" / "plugins" / "sample"
        self.tree.mkdir(parents=True)
        header = b"<?php\n/**\n * Plugin Name: Sample\n * Version: "
        self.tree.joinpath("main.php").write_bytes(header + b"1.0\n */")
        self.source.joinpath("main.php").write_bytes(header + b"2.0\n */")
        self.before = version(self.tree)
        self.after = version(self.source)
        self.cfg["packages"] = {self.slug: {"kind": "plugin", "source": str(self.source),
                                           "tree_sha256": self.after, "target_version": "2.0"}}
        self.save()
        with self.assertRaisesRegex(Refused, "php_lint_required"):
            self.approve()
        with patch("recovery.lint") as lint:
            self.arm()
            lint.assert_called_once()
        self.call("apply_registered_package")
        self.call("readback")
        self.assertEqual(version(self.tree), self.after)
        self.engine.restore(self.request)
        self.assertEqual(version(self.tree), self.before)

    def test_scope_and_order(self):
        self.approve()
        for change in ({"site": "site.test"}, {"owner": True}, {"installation": str(uuid4())},
                       {"before": {"version": "1.0", "installed": True, "active": True}},
                       {"request_id": str(uuid4())}, {"sha256": "0"*64}, {"tool": "plugin_activate"},
                       {"path": "/ignored"}, {"source": "https://other.invalid"}):
            with self.assertRaises(Refused):
                self.call("prepared", {**self.base_bind, **change})
        with self.assertRaises(Refused):
            self.call("armed")
        with self.assertRaises(Refused):
            self.call("apply_registered_package")
        with self.assertRaises(Refused):
            self.call("readback")
        nonce = secrets.token_hex(16)
        self.call("prepared", nonce=nonce)
        with self.assertRaisesRegex(Refused, "nonce_reuse"):
            self.call("prepared", nonce=nonce)
        with self.assertRaisesRegex(Refused, "binding_changed"):
            self.call("armed", {**self.target, "digest": "1" * 64})
        self.cfg["enabled"] = False
        self.save()
        with self.assertRaises(Refused):
            self.call("armed")
        self.assertEqual(version(self.tree), self.before)

    def test_catalog_source_and_policy_must_match(self):
        self.source.joinpath("mode.txt").write_bytes(b"edited")
        with self.assertRaisesRegex(Refused, "catalog_mismatch"):
            self.approve()
        self.source.joinpath("mode.txt").write_bytes(b"down")
        self.arm()
        self.cfg["installation"] = str(uuid4())
        self.save()
        with self.assertRaisesRegex(Refused, "policy_changed"):
            self.call("apply_registered_package")
        self.assertEqual(version(self.tree), self.before)

    def test_unapproved_or_expired(self):
        inspect = self.engine.inspect(self.slug)
        with self.assertRaisesRegex(Refused, "approval_required"):
            self.call("prepared", {**inspect, "request_id": self.request})
        self.arm()
        self.engine.db.execute("UPDATE operations SET deadline=0")
        with self.assertRaisesRegex(Refused, "expired"):
            self.call("apply_registered_package")
        self.assertEqual(version(self.tree), self.before)

    def test_staged_candidate_or_backup_tampered(self):
        self.arm()
        for directory in ("candidate", "restore", "backup"):
            marker = self.folder / directory / "mode.txt"
            original = marker.read_bytes()
            marker.write_bytes(b"tamper")
            with self.assertRaisesRegex(Refused, "tree_changed"):
                self.call("apply_registered_package")
            marker.write_bytes(original)
        self.assertEqual(version(self.tree), self.before)

    def test_independent_failed_readback_restores(self):
        self.arm()
        self.call("apply_registered_package")
        self.engine.probe = lambda s: {"ok": version(self.tree) == self.before}
        with self.assertRaisesRegex(Refused, "health_failed"):
            self.call("readback")
        self.assertEqual(version(self.tree), self.before)
        self.assertEqual(self.engine.row(self.request)["phase"], "restored")

    def test_operator_rechecks_restored_tree_after_health_outage(self):
        self.arm()
        # Last pre-swap probe succeeds. Both post-apply and post-restore fail.
        responses = iter((True, False, False))
        self.engine.probe = lambda s: {"ok": next(responses)}
        with self.assertRaisesRegex(Refused, "manual_recovery"):
            self.call("apply_registered_package")
        self.assertEqual(version(self.tree), self.before)
        self.assertEqual(self.engine.row(self.request)["phase"], "manual_recovery")
        with self.assertRaisesRegex(Refused, "manual_recovery"):
            self.engine.recover()
        with patch.object(Path, "rename", side_effect=AssertionError("unexpected file move")):
            responses = iter((True, False))
            with self.assertRaisesRegex(Refused, "manual_recovery"):
                self.engine.restore(self.request)
            self.assertEqual(self.engine.row(self.request)["phase"], "manual_recovery")
            args = ["recovery.py", "--config", str(self.path), "restore", "--request", self.request]
            with patch("sys.argv", args), patch("os.umask"), patch("builtins.print") as output, \
                    patch.object(recovery.Recovery, "check") as healthy:
                recovery.main()
                self.assertEqual(healthy.call_count, 2)
                self.assertEqual(json.loads(output.call_args.args[0])["status"], "restored")
        self.assertEqual(version(self.tree), self.before)
        self.assertEqual(self.engine.recover()["status"], "idle")

    def test_restart_after_hard_stop_between_renames(self):
        self.arm()
        self.engine.record(self.engine.row(self.request), "swapping")
        self.tree.rename(self.folder / "previous")
        self.assertFalse(self.tree.exists())
        restarted = recovery.Recovery(self.path, probe=self.engine.probe)
        self.addCleanup(restarted.close)
        self.assertEqual(restarted.recover()["status"], "restored")
        self.assertEqual(version(self.tree), self.before)

    def test_readback_deadline_restores_unacknowledged_install(self):
        self.arm()
        self.call("apply_registered_package")
        self.engine.db.execute("UPDATE operations SET deadline=0")
        self.assertEqual(self.engine.recover()["status"], "restored")
        self.assertEqual(version(self.tree), self.before)

    def test_intervening_edit_at_swap_boundary_is_preserved(self):
        self.arm()
        self.engine.record(self.engine.row(self.request), "swapping")
        self.tree.joinpath("mode.txt").write_bytes(b"human edit")
        self.tree.rename(self.folder / "previous")
        with self.assertRaisesRegex(Refused, "manual_recovery"):
            self.engine.recover()
        self.assertEqual(self.tree.joinpath("mode.txt").read_bytes(), b"human edit")

    def test_unexpected_changes_require_manual_reconciliation(self):
        self.arm()
        self.call("apply_registered_package")
        self.tree.joinpath("mode.txt").write_bytes(b"human edit")
        self.engine.db.execute("UPDATE operations SET deadline=0")
        with self.assertRaisesRegex(Refused, "manual_recovery"):
            self.engine.recover()
        self.assertEqual(self.tree.joinpath("mode.txt").read_bytes(), b"human edit")
        self.assertEqual(self.engine.row(self.request)["phase"], "manual_recovery")
        with self.assertRaisesRegex(Refused, "unexpected_live_tree"):
            self.engine.restore(self.request)
        self.tree.rename(self.base / "human-edit")
        with self.assertRaisesRegex(Refused, "unexpected_live_tree"):
            self.engine.restore(self.request)
        self.assertFalse(self.tree.exists())
        self.assertEqual(self.engine.row(self.request)["phase"], "manual_recovery")

    def test_loopback_listener_rejects_operator_actions_and_wrong_auth(self):
        self.assertEqual(recovery.Handler.timeout, 4)
        with recovery.Server(("127.0.0.1", 0), recovery.Handler) as server:
            server.engine = self.engine
            for stage, key, path, status in (
                    ("available", self.key, "/v4/recovery", 200), ("available", "wrong", "/v4/recovery", 401),
                    ("approve", self.key, "/v4/recovery", 400), ("restore", self.key, "/v4/recovery", 400),
                    ("available", self.key, "/v1/host", 400)):
                body = {"stage": stage, "nonce": secrets.token_hex(16),
                        "binding": {"site": self.cfg["site"], "tool": "package_update"}}
                client = http.client.HTTPConnection(*server.server_address, timeout=4)
                client.request("POST", path, headers={"Content-Type": "application/json", "Authorization": "Bearer " + key},
                               body=json.dumps(body))
                server.handle_request()
                response = client.getresponse()
                self.assertEqual(response.status, status)
                self.assertNotIn(self.key, response.read().decode())
                client.close()

    @unittest.skipUnless(os.environ.get("FXV_TEST_WORDPRESS"), "Requires an isolated WordPress fixture")
    def test_wordpress_boot_failure_triggers_independent_recovery(self):
        with subprocess.Popen(["node", str(Path(__file__).with_name("outage.mjs")), str(self.tree / "mode.txt")],
                              text=True, stdin=subprocess.PIPE, stdout=subprocess.PIPE) as wp:
            try:
                self.assertEqual(wp.stdout.readline().strip(), "READY")
                states = []

                def probe(site):
                    wp.stdin.write("probe\n")
                    wp.stdin.flush()
                    state = wp.stdout.readline().strip()
                    states.append(state)
                    self.assertIn(state, ("OK", "DOWN"))
                    return {"ok": state == "OK"}

                self.engine.probe = probe
                self.arm()
                with self.assertRaisesRegex(Refused, "health_failed"):
                    self.call("apply_registered_package")
                self.assertEqual(states[-2:], ["DOWN", "OK"])
                self.assertEqual(self.engine.row(self.request)["phase"], "restored")
                self.assertEqual(version(self.tree), self.before)
            finally:
                wp.stdin.close()


if __name__ == "__main__":
    unittest.main()
