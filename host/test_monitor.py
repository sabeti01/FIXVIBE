from unittest.mock import patch
from test_host import HostTest as _Fixture
import json
import os
import unittest
from monitor import run_once

class MonitorTest(unittest.TestCase):
    setUp=_Fixture.setUp
    write=_Fixture.write
    call=_Fixture.call
    now=1800000000

    def turn_on(self):
        self.site["monitor"]={"enabled":True,"tls":True,"notice":{"enabled":False,"origin":"https://alerts.example.test",
                                "path":"/events","alias":"sample","token_env":"FXV_NOTICE_SAMPLE"}}
        self.write()

    def sample(self):
        return self.call("status")["data"]["monitor"]

    def test_inactive_and_dedup(self):
        with patch("monitor.fetch") as send,patch("monitor.health") as health,patch("monitor.cert",return_value={"days_left":40}):
            run_once(self.engine,self.now)
            self.assertFalse(self.sample()["enabled"])
            health.assert_not_called()
            self.turn_on()
            self.assertTrue(self.sample()["stale"])
            self.assertEqual(run_once(self.engine,self.now)["healthy"],1)
            self.assertEqual(run_once(self.engine,self.now+10)["skipped"],1)
            health.assert_called_once()
            self.assertEqual(self.sample()["tls_days"],40)
            with patch("runner.time.time",return_value=self.now+601):self.assertTrue(self.sample()["stale"])
            self.site["monitor"]["enabled"]=False
            self.write()
            run_once(self.engine,self.now+650)
            self.assertEqual(self.sample(),{"enabled":False})
            send.assert_not_called()

    def test_health_only_and_target_restricted(self):
        self.turn_on()
        self.site["health"]["origin"]="https://wrong.test"
        self.write()
        with patch("monitor.health") as health,patch("monitor.cert") as tls,patch("monitor.fetch") as send:
            self.assertEqual(run_once(self.engine,self.now)["configuration_error"],1)
            self.site["health"]["origin"]="https://fixture.test"
            self.site["allow"].remove("health")
            self.write()
            self.assertEqual(run_once(self.engine,self.now)["configuration_error"],1)
            self.assertFalse(self.sample()["enabled"])
            health.assert_not_called()
            tls.assert_not_called()
            send.assert_not_called()

    def test_threshold_recovery_and_redaction(self):
        self.turn_on()
        self.site["monitor"]["notice"]["enabled"]=True
        self.write()
        with patch("monitor.fetch") as send,patch("monitor.health",side_effect=TimeoutError("secret text")):
            run_once(self.engine,self.now)
            self.assertFalse(self.sample()["incident"])
            run_once(self.engine,self.now+300)
            self.assertTrue(self.sample()["incident"])
            self.assertEqual(self.sample()["delivery"],"disabled")
            self.assertNotIn("secret",json.dumps(self.sample()))
            send.assert_not_called()

    def test_owner_opt_in_and_mock_only(self):
        self.turn_on()
        owner=self.cfg["owners"][self.name]
        owner["notices_enabled"]=True
        owner["notice_origins"]=["https://alerts.example.test"]
        self.site["monitor"]["notice"]["enabled"]=True
        self.write()
        with patch.dict(os.environ,FXV_NOTICE_SAMPLE="test-notice-only"),patch("monitor.fetch") as send, \
                patch("monitor.health",side_effect=[TimeoutError(),TimeoutError(),TimeoutError(),None]), \
                patch("monitor.cert",return_value={"days_left":40}):
            for i in range(4):run_once(self.engine,self.now+i*300)
            self.assertEqual(send.call_count,2)
            events=[c.kwargs["body"] for c in send.call_args_list]
            self.assertEqual([v["event"] for v in events],["incident","recovered"])
            self.assertNotIn("fixture.test",json.dumps(events))
            self.assertNotIn("test-notice-only",json.dumps(events))
            self.assertFalse(self.sample()["incident"])

    def test_unapproved_notice_destination(self):
        self.turn_on()
        self.cfg["owners"][self.name]["notices_enabled"]=True
        self.site["monitor"]["notice"]["enabled"]=True
        self.write()
        with patch("monitor.fetch") as send,patch("monitor.health"),patch("monitor.cert",return_value={"days_left":4}):
            self.assertEqual(run_once(self.engine,self.now)["warning"],1)
            self.assertEqual(self.sample()["delivery_error"],"notice_origin_denied")
            send.assert_not_called()
del _Fixture
if __name__=="__main__":unittest.main()
