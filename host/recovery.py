"""Independent, single-installation recovery for preapproved inactive package updates.

Only the operator can create an approval or request a post-verification restore.
An HTTPS proxy exposes POST /v4/recovery from the WordPress host to loopback.
"""
import argparse
from contextlib import contextmanager
import hmac
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import sqlite3
import time
from uuid import UUID, uuid4

from actions import asset, copy, files, lint, version
from providers import Refused, classify, digest, fetch, health, require, secret

HEX = re.compile(r"[a-f0-9]{64}")
VERSION = re.compile(r"[0-9]+(?:[.][0-9]+){1,4}")
STAGES = {"available", "prepared", "armed", "apply_registered_package", "readback"}
BASE = {"site", "tool", "installation", "owner", "request_id", "slug", "kind", "sha256", "before", "before_tree_sha256"}
ACTIVE = {"swapping", "applied", "restoring", "manual_recovery"}
APPROVAL_SECONDS = 900
READBACK_SECONDS = 90


def canonical(obj):
    return json.dumps(obj, sort_keys=True, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def fingerprint(obj):
    return digest(canonical(obj).encode())


def uuid_ok(value):
    try:
        return isinstance(value, str) and str(UUID(value)) == value
    except ValueError:
        return False


def unique_pairs(items):
    result = {}
    for key, value in items:
        require(key not in result, "duplicate_key")
        result[key] = value
    return result


def numeric(value):
    require(isinstance(value, str) and len(value) <= 48 and VERSION.fullmatch(value), "invalid_version")
    return (tuple(int(x) for x in value.split(".")) + (0,) * 5)[:5]


def inspect_tree(path, kind, entry):
    require(path.is_dir() and path.resolve() == path, "unsafe_package")
    for name, _ in files(path):
        require(not re.search(r"[\x00-\x1f\x7f\\]", name) and len(name.split("/")) <= 19, "invalid_tree")
        require(not name.lower().endswith((".phar", ".phtml", ".ini", ".htaccess", ".user.ini", ".env")), "unsafe_file")
    main = path / entry
    require(main.is_file(), "missing_header")
    with main.open("rb") as fp:
        header = fp.read(8192).decode("utf-8", "replace").replace("\r", "\n")
    prefix = r"^[ \t/*#@]*"
    label = "Plugin Name" if kind == "plugin" else "Theme Name"
    require(re.search(prefix + label + r":[ \t]*\S", header, re.I | re.M), "missing_name")
    found = re.findall(prefix + r"Version:[ \t]*([0-9.]+)[ \t]*(?:\*/)?[ \t]*$", header, re.I | re.M)
    require(len(found) == 1, "invalid_version")
    numeric(found[0])
    return found[0], version(path)


def tree_path(cfg, slug, kind):
    require(isinstance(slug, str) and kind in ("plugin", "theme"), "invalid_target")
    pattern = r"[\w-]+/[\w-]+\.php" if kind == "plugin" else r"[\w-]+"
    require(re.fullmatch(pattern, slug, re.ASCII), "invalid_target")
    name = slug.split("/")[0]
    require(name.lower() not in ("fixvibe", "sqlite-database-integration"), "protected_package")
    spec = {"kind": kind, "path": "wp-content/" + kind + "s/" + name}
    _, path = asset({"root": cfg["root"], "targets": {"package": spec}}, {"target": "package"})
    return path


class Recovery:
    def __init__(self, config_path, probe=health):
        self.config_path = Path(config_path).absolute()
        self.probe = probe
        cfg = self.config()
        self.state = Path(cfg["state"])
        self.state.mkdir(mode=0o700, parents=True, exist_ok=True)
        require(os.name == "nt" or not self.state.stat().st_mode & 0o077, "state_permissions")
        self.db = sqlite3.connect(self.state / "recovery.sqlite", isolation_level=None, timeout=1)
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA synchronous=FULL")
        self.db.execute("""CREATE TABLE IF NOT EXISTS operations (
          id TEXT PRIMARY KEY, snapshot TEXT UNIQUE, phase TEXT, deadline INTEGER,
          config TEXT, base TEXT, target TEXT)""")
        self.db.execute("CREATE TABLE IF NOT EXISTS nonces (nonce TEXT PRIMARY KEY, expires INTEGER)")
        # A separate DB gives cross-process exclusion while each phase is durably
        # committed before touching live files. Crashes release the mutex.
        self.lock = sqlite3.connect(self.state / "recovery.lock.sqlite", isolation_level=None, timeout=2)

    def close(self):
        self.lock.close()
        self.db.close()

    @contextmanager
    def exclusive(self):
        self.lock.execute("BEGIN IMMEDIATE")
        try:
            yield
        finally:
            self.lock.rollback()

    def config(self):
        require(not self.config_path.is_symlink(), "unsafe_config")
        cfg = json.loads(self.config_path.read_text(encoding="utf-8-sig"), object_pairs_hook=unique_pairs)
        root, state = Path(cfg["root"]), Path(cfg["state"])
        require(root.is_absolute() and root.is_dir() and root == root.resolve() and root != root.parent, "invalid_root")
        require(state.is_absolute() and state.resolve() == state and state != state.parent and
                not root.is_relative_to(state) and not state.is_relative_to(root) and
                not self.config_path.resolve().is_relative_to(root), "unsafe_state")
        require(not hasattr(self, "state") or self.state == state, "state_changed")
        require(re.fullmatch(r"FXV_V4_[A-Z0-9_]{1,60}", cfg["bearer_env"]), "invalid_credential_name")
        require(type(cfg["wordpress_owner"]) is int and cfg["wordpress_owner"] > 0 and
                uuid_ok(cfg["installation"]), "invalid_identity")
        host = cfg["site"].split("/")[0]
        require(re.fullmatch(r"[a-z0-9.-]+", host) and cfg["health"]["origin"] == "https://" + host,
                "invalid_health_origin")
        path = cfg["health"]["path"]
        require(path.startswith("/") and not path.startswith("//") and not re.search(r"[?#\s]", path)
                and cfg["health"]["marker"], "invalid_health_path")
        require(type(cfg["packages"]) is dict and 0 < len(cfg["packages"]) <= 64, "invalid_catalog")
        return cfg

    def check(self, cfg):
        info = dict(cfg["health"])
        nonce = secrets.token_hex(16)
        if info["path"].endswith("/wp-json/fixvibe/v1/recovery-health"):
            require(info["marker"] == "fixvibe-ready", "invalid_health_marker")
            value = fetch(info["origin"], info["path"] + "?fxv_probe=" + nonce,
                          headers={"Cache-Control": "no-store"})
            require(value == {"boot": "fixvibe-ready", "challenge": nonce}, "health_challenge_failed")
            return
        info["path"] += "?fxv_probe=" + nonce
        response = self.probe({"domain": cfg["site"].split("/")[0], "health": info})
        require(response.get("ok") is True, "health_failed")

    def inspect(self, slug):
        cfg = self.config()
        require(cfg.get("enabled") is True and slug in cfg["packages"], "not_authorized")
        item = cfg["packages"][slug]
        kind = item["kind"]
        path = tree_path(cfg, slug, kind)
        source = Path(item["source"])
        require(source.is_absolute() and source.resolve() == source and source.is_dir() and
                not source.is_relative_to(Path(cfg["root"])) and not Path(cfg["root"]).is_relative_to(source)
                and not self.state.is_relative_to(source) and not source.is_relative_to(self.state), "unsafe_source")
        require(path.parent.stat().st_dev == self.state.stat().st_dev, "same_filesystem_required")
        entry = slug.split("/")[1] if kind == "plugin" else "style.css"
        old, before = inspect_tree(path, kind, entry)
        new, after = inspect_tree(source, kind, entry)
        require(new == item["target_version"] and after == item["tree_sha256"] and numeric(new) > numeric(old),
                "catalog_mismatch")
        return {"site": cfg["site"], "owner": cfg["wordpress_owner"], "installation": cfg["installation"],
                "slug": slug, "kind": kind, "tool": "package_update", "before_tree_sha256": before,
                "before": {"version": old, "active": False, "installed": True},
                "expected": {"version": new, "active": False, "installed": True}, "tree_sha256": after}

    def row(self, request_id):
        row = self.db.execute("SELECT * FROM operations WHERE id=?", (request_id,)).fetchone()
        require(row, "approval_required")
        return row

    def record(self, row, phase, seconds=0):
        self.db.execute("UPDATE operations SET phase=?,deadline=? WHERE id=?",
                        (phase, int(time.time()) + seconds, row["id"]))

    def busy(self):
        return self.db.execute("SELECT * FROM operations WHERE phase IN (?,?,?,?) LIMIT 1", tuple(ACTIVE)).fetchone()

    def approve(self, request_id, slug, sha256):
        """Operator only. The preflight hash and exact request UUID must be fixed in advance."""
        require(uuid_ok(request_id) and isinstance(sha256, str) and HEX.fullmatch(sha256), "invalid_approval")
        with self.exclusive():
            cfg = self.config()
            require(not self.busy(), "reconciliation_required")
            require(not self.db.execute("SELECT 1 FROM operations WHERE id=?", (request_id,)).fetchone(), "request_id_reused")
            target = self.inspect(slug)
            require(self.config() == cfg, "policy_changed")
            target.update(request_id=request_id, sha256=sha256)
            base = {key: target[key] for key in BASE}
            item = cfg["packages"][slug]
            path = tree_path(cfg, slug, target["kind"])
            source = Path(item["source"])
            size = sum(p.stat().st_size for tree in (path, source) for _, p in files(tree))
            require(shutil.disk_usage(self.state).free > (size * 3 + 32 * 1024**2), "insufficient_space")
            self.check(cfg)
            ticket = str(uuid4())
            folder = self.state / ticket
            folder.mkdir(mode=0o700)
            try:
                # The tested restore is staged separately. Nothing writes into
                # the installation until the later, authenticated apply stage.
                copy(path, folder / "backup")
                copy(folder / "backup", folder / "restore")
                copy(source, folder / "candidate")
                require(version(folder / "candidate") == target["tree_sha256"] == version(source), "artifact_changed")
                require(version(folder / "restore") == version(folder / "backup") ==
                        base["before_tree_sha256"] == version(path), "snapshot_mismatch")
                lint(cfg, folder / "candidate", path)
                require(fingerprint(self.config()) == fingerprint(cfg), "policy_changed")
                target.update(snapshot_id=ticket, digest=fingerprint([ticket, target]))
                self.db.execute("INSERT INTO operations VALUES(?,?,?,?,?,?,?)",
                    (request_id, ticket, "approved", int(time.time()) + APPROVAL_SECONDS,
                     fingerprint(cfg), canonical(base), canonical(target)))
            except Exception:
                shutil.rmtree(folder)
                raise
            return {"status": "approved", "snapshot_id": ticket, "request_id": request_id,
                    "expires": self.row(request_id)["deadline"]}

    def resources(self, cfg, row):
        require(row["config"] == fingerprint(cfg), "policy_changed")
        target = json.loads(row["target"])
        folder = self.state / row["snapshot"]
        require(folder.resolve() == folder and folder.is_dir(), "missing_snapshot")
        return target, folder, tree_path(cfg, target["slug"], target["kind"])

    def restore_locked(self, cfg, row):
        try:
            target, folder, path = self.resources(cfg, row)
            old, new = target["before_tree_sha256"], target["tree_sha256"]
            actual = version(path)
            if actual == "new" and row["phase"] == "swapping" and (folder / "previous").is_dir():
                # If an independent writer won the last pre-rename race,
                # preserve that directory instead of installing stale bytes.
                previous = folder / "previous"
                if version(previous) != old:
                    previous.rename(path)
                    raise Refused("manual_recovery")
            require(actual in (old, new) or (actual == "new" and row["phase"] != "manual_recovery"),
                    "unexpected_live_tree")
            if actual != old:
                require(version(folder / "backup") == old, "backup_changed")
                require(version(folder / "restore") == old, "restore_changed")
                self.record(row, "restoring")
                if actual == new:
                    require(not (folder / "quarantine").exists(), "quarantine_exists")
                    path.rename(folder / "quarantine")
                require(not path.exists(), "target_changed")
                (folder / "restore").rename(path)
            # A previous restore may have completed on disk while the health
            # service was down. Confirm twice before clearing the operator hold.
            require(version(path) == old, "restore_mismatch")
            checks = 2 if row["phase"] == "manual_recovery" else 1
            for _ in range(checks):
                self.check(cfg)
                require(version(path) == old, "restore_mismatch")
            self.record(row, "restored")
            return {"status": "restored", "snapshot_id": row["snapshot"]}
        except Exception:
            self.record(row, "manual_recovery")
            raise Refused("manual_recovery")

    def restore(self, request_id):
        """Operator only. Never remove an unrelated edit, even on restore."""
        with self.exclusive():
            cfg = self.config()
            row = self.row(request_id)
            active = self.busy()
            require(not active or active["id"] == row["id"], "reconciliation_required")
            require(row["phase"] in ("applied", "verified", "manual_recovery"), "not_restorable")
            target, folder, path = self.resources(cfg, row)
            allowed = {target["tree_sha256"]}
            if row["phase"] == "manual_recovery":
                allowed.add(target["before_tree_sha256"])
            require(version(path) in allowed, "unexpected_live_tree")
            return self.restore_locked(cfg, row)

    def recover(self):
        # Called at boot and while idle. An interrupted swap and a missing
        # WordPress readback both trigger a host-side restore without PHP.
        with self.exclusive():
            row = self.busy()
            if not row:
                return {"status": "idle"}
            require(row["phase"] != "manual_recovery", "manual_recovery")
            if row["phase"] == "applied" and row["deadline"] > time.time():
                return {"status": "awaiting_readback"}
            return self.restore_locked(self.config(), row)

    def call(self, bearer, request):
        cfg = self.config()
        token = secret(cfg["bearer_env"])
        require(HEX.fullmatch(token) and hmac.compare_digest(bearer.encode(), ("Bearer " + token).encode()),
                "unauthorized")
        require(cfg.get("enabled") is True, "not_authorized")
        require(isinstance(request, dict) and set(request) == {"stage", "binding", "nonce"}, "bad_request")
        stage, bind, nonce = request["stage"], request["binding"], request["nonce"]
        require(isinstance(nonce, str) and re.fullmatch(r"[a-f0-9]{32}", nonce) and stage in STAGES, "bad_request")
        require(isinstance(bind, dict) and bind.get("site") == cfg["site"] and bind.get("tool") == "package_update",
                "not_authorized")
        with self.exclusive():
            require(fingerprint(cfg) == fingerprint(self.config()), "policy_changed")
            stamp = int(time.time())
            self.db.execute("DELETE FROM nonces WHERE expires<=?", (stamp,))
            require(self.db.execute("SELECT COUNT(*) FROM nonces").fetchone()[0] < 8192, "rate_limited")
            require(self.db.execute("INSERT OR IGNORE INTO nonces VALUES (?,?)",
                                    (nonce, stamp + 1800)).rowcount == 1, "nonce_reuse")
            result = {"verified": True, "healthy": True, "binding": fingerprint(bind), "nonce": nonce}
            active = self.busy()
            if stage == "available":
                require(set(bind) == {"tool", "site"}, "bad_request")
                require(not active or active["phase"] == "applied", "reconciliation_required")
                self.check(cfg)
                return {**result, "expires": int(time.time()) + 30}
            require(uuid_ok(bind.get("request_id")), "bad_request")
            row = self.row(bind["request_id"])
            require(not active or active["id"] == row["id"], "reconciliation_required")
            require(canonical(bind) == row["base" if stage == "prepared" else "target"], "binding_changed")
            phase = row["phase"]
            require(row["deadline"] > time.time() or
                    (phase == "verified" and stage == "readback"), "expired")
            target, folder, path = self.resources(cfg, row)
            old, new = target["before_tree_sha256"], target["tree_sha256"]
            if stage == "readback":
                require(phase in ("applied", "verified"), "not_applied")
                try:
                    require(version(path) == new and version(folder / "backup") == old, "readback_mismatch")
                    self.check(cfg)
                    require(version(path) == new and self.config() == cfg, "readback_mismatch")
                    if phase == "applied":
                        require(row["deadline"] > time.time(), "expired")
                        self.record(row, "verified")
                except Exception:
                    if phase == "applied":
                        self.restore_locked(cfg, row)
                    raise
                return {**result, "expires": int(time.time()) + 30}
            require(phase in ("approved", "prepared", "armed"), "approval_used")
            require(version(path) == old and version(folder / "candidate") == new and
                    version(folder / "restore") == old and version(folder / "backup") == old, "tree_changed")
            self.check(cfg)
            require(self.config() == cfg and row["deadline"] > time.time(), "expired")
            if stage == "prepared":
                require(phase != "armed", "already_armed")
                self.db.execute("UPDATE operations SET phase='prepared' WHERE id=?", (row["id"],))
                result.update(snapshot_id=row["snapshot"], digest=target["digest"], restore_tested=True,
                              owner_approved=True, space_ok=True, target_version=target["expected"]["version"],
                              tree_sha256=new)
            elif stage == "armed":
                require(phase == "prepared", "not_prepared")
                self.db.execute("UPDATE operations SET phase='armed' WHERE id=?", (row["id"],))
            else:
                require(phase == "armed", "not_armed")
                require(version(path) == old and version(folder / "candidate") == new, "tree_changed")
                self.record(row, "swapping")
                row = self.row(row["id"])
                try:
                    path.rename(folder / "previous")
                    require(version(folder / "previous") == old and not path.exists(), "tree_changed")
                    (folder / "candidate").rename(path)
                    require(version(path) == new, "install_mismatch")
                    self.check(cfg)
                    require(version(path) == new and self.config() == cfg, "install_mismatch")
                    self.record(row, "applied", READBACK_SECONDS)
                    row = self.row(row["id"])
                except Exception:
                    self.restore_locked(cfg, row)
                    raise
            return {**result, "expires": min(row["deadline"], int(time.time()) + 30)}


class Handler(BaseHTTPRequestHandler):
    # StreamRequestHandler sets this before parsing the request line or headers.
    timeout = 4

    def log_message(self, *args):
        pass

    def do_POST(self):
        try:
            require(self.path == "/v4/recovery" and self.headers.get_content_type() == "application/json"
                    and "Transfer-Encoding" not in self.headers and len(self.headers.get_all("Authorization", [])) == 1
                    and len(self.headers.get_all("Content-Length", [])) == 1, "bad_request")
            size = int(self.headers["Content-Length"])
            require(0 < size <= 4096, "bad_request")
            request = json.loads(self.rfile.read(size).decode("utf-8"), object_pairs_hook=unique_pairs)
            response = self.server.engine.call(self.headers["Authorization"], request)
            status = 200
        except Exception as error:
            code = classify(error)
            status = {"unauthorized": 401, "not_authorized": 403, "rate_limited": 429}.get(code, 400)
            response = {"verified": False, "error": code}
        body = canonical(response).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


class Server(HTTPServer):
    def service_actions(self):
        # No model-accessible approval, recovery or environment endpoints.
        if self.engine.busy():
            try:
                self.engine.recover()
            except Refused as exc:
                if str(exc) != "manual_recovery":
                    raise


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser()
    parser.add_argument("--config", required=True)
    parser.add_argument("command", choices=["serve", "inspect", "approve", "restore", "recover", "status"])
    parser.add_argument("--slug")
    parser.add_argument("--request")
    parser.add_argument("--sha256")
    parser.add_argument("--port", type=int, default=8791)
    args = parser.parse_args()
    engine = Recovery(args.config)
    try:
        if args.command == "serve":
            engine.recover()
            with Server(("127.0.0.1", args.port), Handler) as server:
                server.engine = engine
                server.serve_forever(poll_interval=1)
        elif args.command == "inspect":
            print(canonical(engine.inspect(args.slug)))
        elif args.command == "approve":
            print(canonical(engine.approve(args.request, args.slug, args.sha256)))
        elif args.command == "restore":
            print(canonical(engine.restore(args.request)))
        elif args.command == "recover":
            print(canonical(engine.recover()))
        else:
            row = engine.row(args.request)
            print(canonical({key: row[key] for key in ("id", "snapshot", "phase", "deadline")}))
    finally:
        engine.close()


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(canonical({"error": classify(exc)}))
        raise SystemExit(1)
