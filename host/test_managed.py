from unittest.mock import patch
from contextlib import contextmanager
import unittest
from pathlib import PurePosixPath
from test_host import HostTest as _Fixture
from providers import Refused,digest
import managed
import actions
from pathlib import Path
import tempfile

class ManagedTest(unittest.TestCase):
    setUp=_Fixture.setUp
    write=_Fixture.write
    call=_Fixture.call
    approve=_Fixture.approve

    def plans(self,target,content):
        path=self.base/"next.txt"
        path.write_bytes(content)
        self.site["artifacts"]={"plan":{"target":target,"sha256":digest(content),"source":str(path)}}
        self.write()

    def test_php_and_cron_rollback(self):
        for kind,name,old,new in (
             ("php_limits","local.ini",b"memory_limit = 128M\n",b"memory_limit = 256M\n"),
             ("cron","scheduled",b"20 3 * * * scheduled-job\n",b"25 2 * * * scheduled-job\n")):
            path=self.base/name
            path.write_bytes(old)
            self.site["targets"][kind]={"kind":kind,"directory":str(self.base),"path":name}
            self.plans(kind,new)
            with patch("providers.fetch",return_value=b"ready"):
                job=self.call("deploy",target=kind,artifact="plan",version=digest(old))
                self.assertEqual(self.engine.local(self.name,self.domain,job["request_id"],"inspect")["target_kind"],kind)
                applied=self.approve(job)
                self.assertEqual(applied["data"]["verified"],"file_only")
                self.assertEqual(path.read_bytes(),new)
                restored=self.approve(self.call("restore",target=kind,snapshot=job["request_id"],version=digest(new)))
                self.assertEqual(restored["status"],"completed")
                self.assertEqual(path.read_bytes(),old)

    def test_invalid_operation(self):
        with self.assertRaisesRegex(Refused,"cron_command_changed"):
            managed.settings_change("cron",b"20 * * * * first\n",b"30 * * * * another\n")
        with self.assertRaisesRegex(Refused,"invalid_php_setting"):
            managed.php_limits(b"unknown = 3\n")
        with self.assertRaisesRegex(Refused,"php_setting_range"):
            managed.php_limits(b"max_execution_time = 301\n")

    def test_sftp_and_lost_ack(self):
        path=self.base/"theme.css"
        path.write_bytes(b"old")
        class Remote:
            def normalize(self,p):return p
            def local(self,p):return path.parent/PurePosixPath(p).name
            def lstat(self,p):return self.local(p).lstat()
            def open(self,p,mode):return self.local(p).open("xb" if mode=="wx" else mode)
            def chmod(self,p,mode):pass
            def posix_rename(self,source,target):
                self.local(source).replace(self.local(target))
                raise TimeoutError()
            def remove(self,p):self.local(p).unlink()
        @contextmanager
        def fake(c):yield Remote(),PurePosixPath("/public")
        self.site["sftp"]={"root":"/public","managed_files":["theme.css"]}
        self.site["targets"]["sftp"]={"path":"theme.css","kind":"sftp_file"}
        self.plans("sftp",b"updated")
        with patch("managed.sftp_open",fake),patch("providers.fetch",return_value=b"ready"):
            v=self.call("status")["data"]["targets"]["sftp"]
            self.assertEqual(v,digest(b"old"))
            deployed=self.approve(self.call("deploy",target="sftp",version=v,artifact="plan"))
            self.assertEqual(deployed["status"],"completed")
            self.assertEqual(path.read_bytes(),b"updated")
            restored=self.approve(self.call("rollback",target="sftp",snapshot=deployed["request_id"],version=digest(b"updated")))
            self.assertEqual(restored["status"],"completed")
            self.assertEqual(path.read_bytes(),b"old")

    def test_dns_exact_target_and_rollback(self):
        record={"content":"1.1.1.1","name":"fixture.test","type":"A","id":"a"*32}
        calls=[]
        def fake(url,path,headers,**kw):
            if kw:
                self.assertEqual(kw["method"],"PATCH")
                self.assertEqual(list(kw["body"]),["content"])
                record.update(kw["body"])
                calls.append(record["content"])
                raise TimeoutError()
            return {"success":True,"result":record}
        self.site["cloudflare"]={"zone":"b"*32,"token_env":"FXV_TEST_BEARER"}
        self.site["targets"]["dns"]={"kind":"dns_record","record":"a"*32,"type":"A","addresses":["1.1.1.1","1.0.0.1"]}
        self.site["artifacts"]={"dnsplan":{"target":"dns","address":"1.0.0.1","sha256":digest(b"1.0.0.1")}}
        self.write()
        with patch("providers.fetch",side_effect=fake):
            version=self.call("status")["data"]["targets"]["dns"]
            deployed=self.approve(self.call("deploy",artifact="dnsplan",target="dns",version=version))
            self.assertEqual(deployed["data"]["verified"],"provider_only")
            restored=self.approve(self.call("rollback",target="dns",snapshot=deployed["request_id"],version=deployed["data"]["version"]))
            self.assertEqual(restored["status"],"completed")
            self.assertEqual(calls,["1.0.0.1","1.1.1.1"])
            record["name"]="another.test"
            with self.assertRaisesRegex(Refused,"record_mismatch"):
                self.call("deploy",artifact="dnsplan",target="dns",version=version)

del _Fixture
if __name__=="__main__":unittest.main()
