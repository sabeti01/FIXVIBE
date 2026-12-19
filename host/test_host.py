import json
import os
from pathlib import Path
import tempfile
import unittest
import uuid
import zipfile
import secrets
import subprocess
import http.client
from threading import Thread
from unittest.mock import patch
import actions
import providers
import runner
from providers import digest,Refused

def rid():return str(uuid.uuid4())

class HostTest(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base=Path(temp.name).resolve()
        self.root=self.base/"site"
        self.root.mkdir()
        self.path=self.root/"mode.txt"
        self.path.write_bytes(b"up")
        self.config_path=self.base/"settings.json"
        self.domain="fixture.test"
        self.name="agency"
        self.site={"root":str(self.root),"domain":self.domain,
                   "targets":{"mode":{"kind":"file","path":"mode.txt"}},
                   "allow":sorted(runner.READS|runner.FIELDS.keys()),
                   "health":{"origin":"https://fixture.test","path":"/","marker":"ready"}}
        self.cfg={"state":str(self.base/"private"),"owners":{self.name:{"bearer_env":"FXV_TEST_BEARER","sites":{self.domain:self.site}},
                  "other":{"bearer_env":"FXV_TEST_SECOND","sites":{}}}}
        self.write()
        self.env=patch.dict(os.environ,FXV_TEST_BEARER=secrets.token_urlsafe(32),FXV_TEST_SECOND=secrets.token_urlsafe(32))
        self.env.start()
        self.addCleanup(self.env.stop)
        self.bearer="Bearer "+os.environ["FXV_TEST_BEARER"]
        self.engine=runner.Runner(self.config_path)
        self.addCleanup(self.engine.db.close)

    def write(self):
        self.config_path.write_text(json.dumps(self.cfg))

    def call(self,op,request_id=None,**params):
        return self.engine.call(self.bearer,{"site":self.domain,"operation":op,"params":params,"request_id":request_id or rid()})

    def approve(self,r):
        return self.engine.local(self.name,self.domain,r["request_id"],"approve")

    def snapshot(self):
        return self.approve(self.call("snapshot",target="mode",version=digest(b"up")))["data"]["snapshot"]

    def test_api(self):
        # Start an ephemeral loopback listener, never an externally reachable production endpoint.
        from http.server import HTTPServer
        with HTTPServer(("127.0.0.1",0),runner.Handler) as server:
            server.runner=self.engine
            for bearer,path,code in [(self.bearer,"/v1/host",200),("Bearer invalid","/v1/host",401),(self.bearer,"/approve",400)]:
                conn=http.client.HTTPConnection(*server.server_address,timeout=4)
                conn.request("POST",path,headers={"Authorization":bearer,"Content-Type":"application/json"},
                             body=json.dumps({"site":self.domain,"operation":"status"}))
                server.handle_request()
                response=conn.getresponse()
                self.assertEqual(response.status,code)
                self.assertNotIn(self.bearer,response.read().decode())
                conn.close()

    def test_scopes_and_idempotency(self):
        with self.assertRaises(Refused):
            self.engine.call("Bearer "+os.environ["FXV_TEST_SECOND"],{"site":self.domain,"operation":"status"})
        with self.assertRaises(Refused):
            self.call("snapshot",target="../secret",version="new")
        with self.assertRaises(Refused):
            self.call("deploy",path="any",command="unknown")
        q=self.call("snapshot",target="mode",version=digest(b"up"))
        self.assertEqual(q["status"],"pending_approval")
        first=self.approve(q)
        self.assertEqual(first,self.approve(q))
        self.assertEqual(first,self.call("snapshot",q["request_id"],target="mode",version=digest(b"up")))
        with self.assertRaisesRegex(Refused,"request_id_reused"):
            self.call("snapshot",q["request_id"],target="mode",version=digest(b"different"))
        old=self.bearer
        os.environ["FXV_TEST_BEARER"]=secrets.token_urlsafe(32)
        with self.assertRaises(Refused):self.call("history")
        self.assertNotIn(old,str(first))

    def test_policy_and_conflict(self):
        q=self.call("snapshot",target="mode",version=digest(b"up"))
        self.site["enabled"]=False
        self.write()
        with self.assertRaisesRegex(Refused,"not_authorized"):self.approve(q)
        self.site.pop("enabled")
        self.write()
        self.path.write_bytes(b"changed")
        self.assertEqual(self.approve(q)["error"],"version_conflict")

    def test_expired_request_and_wrong_target(self):
        q=self.call("snapshot",target="mode",version=digest(b"up"))
        detail=self.engine.local(self.name,self.domain,q["request_id"],"inspect")
        self.assertEqual(detail["relative_path"],"mode.txt")
        with patch("runner.time.time",return_value=detail["expires"]+1):
            with self.assertRaisesRegex(Refused,"expired"):self.approve(q)
            self.assertEqual(self.call("snapshot",q["request_id"],target="mode",version=digest(b"up"))["status"],"expired")
        self.assertEqual(self.approve(q)["status"],"expired")
        snapshot=self.snapshot()
        self.site["targets"]["other"]={"kind":"file","path":"other.txt"}
        self.write()
        attempt=self.call("restore",snapshot=snapshot,target="other",version="new")
        self.assertEqual(self.approve(attempt)["error"],"snapshot_mismatch")
        self.assertFalse((self.root/"other.txt").exists())

    def test_rollback_on_health_failure(self):
        incoming=self.base/"asset.txt"
        incoming.write_bytes(b"down")
        self.site["artifacts"]={"asset":{"target":"mode","source":str(incoming),"sha256":digest(b"down")}}
        self.write()
        q=self.call("deploy",target="mode",artifact="asset",version=digest(b"up"))
        with patch("providers.fetch",side_effect=lambda *a,**kw:b"ready" if self.path.read_bytes()==b"up" else b"offline"):
            self.assertEqual(self.approve(q)["error"],"rolled_back")
        self.assertEqual(self.path.read_bytes(),b"up")
        self.assertEqual(self.approve(q)["error"],"rolled_back")

    def test_plugin_archive(self):
        invalid=self.base/"package.zip"
        with zipfile.ZipFile(invalid,"w") as z:z.writestr("demo/../ignored","invalid")
        with self.assertRaisesRegex(Refused,"invalid_zip_path"):
            actions.unpack(invalid,self.base/"stage",{"entry":"demo.php"},Path("demo"))
        with zipfile.ZipFile(invalid,"w") as z:z.writestr("demo/demo.php","<?php /* Plugin Name: demo */")
        actions.unpack(invalid,self.base/"tested",{"entry":"demo.php"},Path("demo"))
        self.assertTrue((self.base/"tested/demo.php").is_file())

    def test_providers(self):
        cfg={"origin":"https://provider.test","user":"demo","token_env":"FXV_TEST_BEARER"}
        self.site.update({"directadmin":cfg,"cpanel":{**cfg,"php_inventory":True},
                          "github":{**cfg,"repo":"test/fixture"},"cloudflare":{**cfg,"zone":"c"*32,"purge_urls":["https://fixture.test/"]}})
        for option,line in [("cron","* * * * * private-command"),("error_log","Warning secret\nFatal error\nTimeout"),("php_config","memory_limit = 512M\nsensitive=private")]:
            p=self.base/option
            p.write_text(line)
            self.site[option]=str(p)
        self.write()
        def fake(url,path,headers=None,body=None,raw=False):
            if path=="/CMD_API_SHOW_DOMAINS":return b"list%5B%5D=fixture.test"
            if path.endswith("list_domains"):return {"status":1,"data":{"main_domain":"fixture.test"}}
            if path.endswith("php_get_vhost_versions"):return {"status":1,"data":[{"vhost":"fixture.test","version":"php83"}]}
            if path.startswith("/repos"):return {"full_name":"test/fixture","default_branch":"main","archived":False}
            if "/dns_records" in path:return {"success":True,"result":[{"type":"A"}]}
            if "/purge_cache" in path:
                self.assertEqual(body["files"],["https://fixture.test/"])
                return {"success":True}
            if path.startswith("/client"):return {"success":True,"result":{"name":"fixture.test","status":"active"}}
            raise AssertionError("unexpected path")
        with patch("providers.fetch",side_effect=fake),patch("providers.cert",return_value={"days_left":12}):
            info=self.call("inventory")["data"]
            self.assertTrue(all(i["ok"] for i in info.values()))
            self.assertEqual(info["cpanel"]["php"],"php83")
            self.assertEqual(info["cloudflare"]["record_types"],["A"])
            self.assertEqual(info["cron"]["entries"],1)
            self.assertEqual(info["php_config"]["limits"]["memory_limit"],"512M")
            self.assertEqual(info["error_log"]["fatals"],1)
            self.assertNotIn("private",str(info))
            self.assertNotIn("secret",str(info))
            self.assertEqual(self.approve(self.call("cache_purge"))["data"]["purged_urls"],1)
        with patch("providers.fetch",side_effect=TimeoutError()),patch("providers.cert",side_effect=TimeoutError()):
            self.assertEqual(self.call("inventory")["data"]["directadmin"]["error"],"timeout")

    @unittest.skipUnless(os.environ.get("FXV_TEST_WORDPRESS"),"Provide a clean local WordPress + SQLite fixture")
    def test_wordpress_outage(self):
        with subprocess.Popen(["node",str(Path(__file__).with_name("outage.mjs")),str(self.path)],text=True,
                              stdin=subprocess.PIPE,stdout=subprocess.PIPE) as wp:
            self.assertEqual(wp.stdout.readline().strip(),"READY")
            def probe(*args,**kwargs):
                wp.stdin.write("probe\n")
                wp.stdin.flush()
                state=wp.stdout.readline().strip()
                if state=="OK":return b"ready"
                self.assertEqual(state,"DOWN")
                return b"outage"
            with patch("providers.fetch",side_effect=probe):
                self.assertTrue(self.call("health")["ok"])
                snapshot=self.snapshot()
                self.path.write_bytes(b"down")
                with self.assertRaisesRegex(Refused,"health_marker_missing"):self.call("health")
                q=self.call("restore",snapshot=snapshot,target="mode",version=digest(b"down"))
                self.assertEqual(self.approve(q)["status"],"completed")
                self.assertTrue(self.call("health")["ok"])
            wp.stdin.close()
            self.assertEqual(wp.wait(timeout=10),0)

if __name__=="__main__":unittest.main()
