"""Opt-in fixed HTTPS probes only. The timer never approves jobs or changes WordPress settings."""
import argparse
import json
import os
import re
import time
from uuid import uuid4

from providers import cert, classify, digest, fetch, health, origin, require, secret
from runner import Runner, canonical, monitor_key

def options(site):
    value=site.get("monitor",{})
    require(value.get("enabled") is True and "health" in site["allow"],"monitor_disabled")
    path=site["health"]["path"]
    require(re.fullmatch(r"/[a-zA-Z0-9._/-]*",path) and ".." not in path and "//" not in path,
            "health_path_not_allowed")
    require(origin(site["health"]["origin"])[0]==site["domain"],"health_domain_mismatch")
    for field,low,high in [("failure_count",1,10),("interval_seconds",300,86400),("tls_warning_days",1,90)]:
        if field in value:
            require(type(value[field]) is int and low<=value[field]<=high,"monitor_setting_invalid")
    if value.get("tls") is True:
        require("inventory" in site["allow"],"tls_check_not_allowed")
    return value

def notices(owner,site):
    return owner.get("notices_enabled") is True and site.get("monitor",{}).get("notice",{}).get("enabled") is True

def record(engine,account,name,site,now):
    settings=options(site)
    # Scope includes identity, origin, marker, policy and destinations. Old samples never cross scope.
    key=monitor_key(account,name,site)
    interval=settings.get("interval_seconds",300)
    lease=uuid4().hex
    with engine.db:
        engine.db.execute("INSERT OR IGNORE INTO monitor(key,lease,until,checked,reading) VALUES(?,'',0,0,'{}')",(key,))
        cur=engine.db.execute("UPDATE monitor SET lease=?,until=? WHERE key=? AND until<=? AND checked<=?",
                              (lease,now+120,key,now,now-interval))
        if cur.rowcount!=1:return "skipped"
        old=json.loads(engine.db.execute("SELECT reading FROM monitor WHERE key=?",(key,)).fetchone()["reading"])
    started=time.monotonic()
    value={"checked":now,"health":"healthy","error":None}
    try:
        # Body and certificate subject never enter storage or notification payloads.
        health(site)
        if settings.get("tls") is True:
            days=cert(site)["days_left"]
            value["tls_days"]=days
            if days<settings.get("tls_warning_days",14):
                value.update(health="warning",error="certificate_expiring")
    except Exception as exc:
        value.update(health="failed",error=classify(exc))
    value["latency_ms"]=round((time.monotonic()-started)*1000)
    value["failures"]=old.get("failures",0)+1 if value["health"]=="failed" else 0
    active=bool(old.get("incident"))
    if value["health"]=="healthy":active=False
    elif value["health"]=="warning" or value["failures"]>=settings.get("failure_count",2):active=True
    value["incident"]=active
    event=None
    if active!=bool(old.get("incident")):
        event="incident" if active else "recovered"
    # Stop on owner/site/policy changes between reading, execution and reporting.
    latest,_=engine.context(account,name,"health")
    require(monitor_key(account,name,latest)==key,"monitor_changed")
    owner=engine.config()["owners"][account]
    value["delivery"]="disabled" if not notices(owner,latest) else "none"
    send=event and notices(owner,latest)
    if send:value["delivery"]="pending"
    with engine.db:
        saved=engine.db.execute("UPDATE monitor SET checked=?,reading=?,until=0 WHERE key=? AND lease=?",
                                (now,canonical(value),key,lease))
        require(saved.rowcount==1,"monitor_lease_lost")
    if send:
        # Persist event before sending. An ambiguous timeout never retries automatically.
        try:
            latest,_=engine.context(account,name,"health")
            owner=engine.config()["owners"][account]
            require(monitor_key(account,name,latest)==key and notices(owner,latest),"notice_revoked")
            cfg=settings["notice"]
            alert_origin=origin(cfg["origin"])
            require(alert_origin[1]==443 and cfg["origin"] in owner.get("notice_origins",[]),"notice_origin_denied")
            require(re.fullmatch(r"/[a-zA-Z0-9_-]+(?:/[a-zA-Z0-9_-]+)*",cfg["path"]),"notice_path_invalid")
            require(re.fullmatch(r"[a-zA-Z0-9_-]{1,48}",cfg["alias"]),"notice_alias_invalid")
            require(cfg["token_env"]!=owner["bearer_env"] and cfg["token_env"].startswith("FXV_NOTICE_"),
                    "notice_token_invalid")
            token=secret(cfg["token_env"])
            body={"id":digest((key+lease).encode()),"alias":cfg["alias"],"event":event,
                  "time":now,"reason":value["error"]}
            fetch(cfg["origin"],cfg["path"],headers={"Authorization":"Bearer "+token},body=body,raw=True)
            value["delivery"]="accepted"
        except Exception as exc:
            value["delivery"]="unconfirmed"
            value["delivery_error"]=classify(exc)
        with engine.db:
            engine.db.execute("UPDATE monitor SET reading=? WHERE key=? AND lease=?",(canonical(value),key,lease))
    return value["health"]

def run_once(engine,now=None):
    counters={name:0 for name in ("healthy","failed","warning","skipped","configuration_error")}
    for account,owner in engine.config()["owners"].items():
        if not owner.get("enabled",True):continue
        for name,site in owner["sites"].items():
            if not site.get("enabled",True) or site.get("monitor",{}).get("enabled") is not True:continue
            try:
                current,_=engine.context(account,name,"health")
                result=record(engine,account,name,current,int(time.time()) if now is None else now)
                counters[result]+=1
            except Exception:
                counters["configuration_error"]+=1
    return counters

if __name__=="__main__":
    os.umask(0o077)
    parser=argparse.ArgumentParser()
    parser.add_argument("--config",required=True)
    args=parser.parse_args()
    try:
        engine=Runner(args.config)
        try:report=run_once(engine)
        finally:engine.db.close()
        print(canonical(report))
        raise SystemExit(1 if report["configuration_error"] else 0)
    except Exception as error:
        print(canonical({"error":classify(error)}))
        raise SystemExit(1)
