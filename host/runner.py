"""Local-only listener for a dedicated FIXVIBE origin behind an authenticated TLS reverse proxy."""
import argparse
import hmac
import json
import os
from pathlib import Path
import re
import sqlite3
import time
import wpcli
from http.server import BaseHTTPRequestHandler, HTTPServer
from uuid import UUID

from actions import asset_version, database, restore_or_deploy
from providers import classify, cloudflare, digest, health, inventory, Refused, require, secret

READS={"status","health","history","inventory"} | wpcli.READS
FIELDS={
    "snapshot":{"target","version"},
    "restore":{"target","version","snapshot"},
    "rollback":{"target","version","snapshot"},
    "deploy":{"target","version","artifact"},
    "db_snapshot":set(),
    "db_restore":{"snapshot","version"},
    "cache_purge":set(),
    wpcli.FLUSH:set()
}
def canonical(value):
    return json.dumps(value,sort_keys=True,separators=(",",":"),allow_nan=False)

def monitor_key(account,name,site):
    return digest(canonical([account,name,site]).encode())

def valid_uuid(value):
    try:return str(UUID(value))==value
    except Exception:return False

def identifier(value):
    return isinstance(value,str) and bool(re.fullmatch(r"[a-zA-Z0-9_-]{1,64}",value))

def validate(r):
    require(isinstance(r,dict) and set(r)<={"site","operation","request_id","params"},"bad_request")
    require(isinstance(r.get("site"),str) and len(r["site"])<=255,"invalid_site")
    op=r.get("operation")
    require(isinstance(op,str) and (op in READS or op in FIELDS),"unsupported_operation")
    p=r.get("params",{})
    require(isinstance(p,dict) and set(p)==FIELDS.get(op,set()),"invalid_params")
    if op in FIELDS:
        require(valid_uuid(r.get("request_id")),"request_id_required")
    for k,v in p.items():
        require(isinstance(v,str),"invalid_params")
        if k=="version":require(v=="new" or re.fullmatch(r"[0-9a-f]{64}",v),"invalid_version")
        elif k=="snapshot":require(valid_uuid(v),"invalid_snapshot")
        else:require(identifier(v),"invalid_identifier")

class Runner:
    def __init__(self,path):
        self.path=Path(path)
        self.root=Path(self.config()["state"])
        require(self.root.is_absolute() and self.root.resolve()==self.root,"invalid_state")
        self.root.mkdir(parents=True,exist_ok=True,mode=0o700)
        require(os.name=="nt" or not self.root.stat().st_mode&0o077,"state_permissions")
        self.db=sqlite3.connect(self.root/"jobs.sqlite",timeout=8)
        self.db.row_factory=sqlite3.Row
        self.db.execute("""CREATE TABLE IF NOT EXISTS jobs(
          account TEXT, site TEXT, id TEXT, op TEXT, params TEXT, revision TEXT,
          state TEXT, created INTEGER, detail TEXT, PRIMARY KEY(account,site,id))""")
        self.db.execute("""CREATE TABLE IF NOT EXISTS monitor(
          key TEXT PRIMARY KEY,lease TEXT,until INTEGER,checked INTEGER,reading TEXT)""")
        self.db.commit()

    def config(self):
        return json.loads(self.path.read_text(encoding="utf-8-sig"))

    def identify(self,bearer):
        identities=[]
        for account,profile in self.config()["owners"].items():
            if not profile.get("enabled",True):continue
            value=os.environ.get(profile["bearer_env"],"")
            if len(value)>=32 and hmac.compare_digest(bearer.encode(),("Bearer "+value).encode()):
                identities.append(account)
        require(len(identities)==1,"unauthorized")
        return identities[0]

    def context(self,account,name,op):
        cfg=self.config()
        owner=cfg["owners"].get(account)
        require(owner and owner.get("enabled",True),"unauthorized")
        site=owner["sites"].get(name)
        require(site and site.get("enabled",True) and op in site["allow"],"not_authorized")
        require(cfg["state"]==str(self.root) and identifier(account),"invalid_settings")
        if "root" in site:
            webroot=Path(site["root"]).resolve()
            require(not self.root.is_relative_to(webroot) and not webroot.is_relative_to(self.root),"unsafe_state")
        group=digest(canonical([account,name]).encode())
        directory=self.root/group
        directory.mkdir(mode=0o700,exist_ok=True)
        return site,directory

    @staticmethod
    def receipt(row):
        state=row["state"]
        data=json.loads(row["detail"])
        return {"ok":state in ("pending_approval","completed"),"status":state,"site":row["site"],
                "operation":row["op"],"request_id":row["id"],**data}

    def row(self,account,site,request_id):
        return self.db.execute("SELECT * FROM jobs WHERE account=? AND site=? AND id=?",
                               (account,site,request_id)).fetchone()

    def call(self,bearer,request):
        account=self.identify(bearer)
        validate(request)
        name,op=request["site"],request["operation"]
        site,folder=self.context(account,name,op)
        p=request.get("params",{})
        if op in READS:
            if op=="history":
                rows=self.db.execute("SELECT * FROM jobs WHERE account=? AND site=? ORDER BY created DESC, rowid DESC LIMIT 10",(account,name)).fetchall()
                data=[self.receipt(r) for r in rows]
            elif op in wpcli.READS:data=wpcli.run(site,name,op)
            elif op=="inventory":data=inventory(site)
            elif op=="health":data=health(site)
            else:
                objects={}
                for target in list(site.get("targets",{}))[:20]:
                    try:objects[target]=asset_version(site,{"target":target})
                    except Exception as e:objects[target]={"error":classify(e)}
                backups=self.db.execute("SELECT id,params FROM jobs WHERE account=? AND site=? AND state='completed' AND op IN ('snapshot','restore','deploy','rollback') ORDER BY created DESC LIMIT 32",(account,name)).fetchall()
                snapshots={}
                for entry in backups:
                    target=json.loads(entry["params"])["target"]
                    if target in objects and target not in snapshots and (folder/entry["id"]/"meta.json").is_file():snapshots[target]=entry["id"]
                data={"runner_connected":True,"targets":objects,"operations":sorted(site["allow"]),
                      "last_snapshots":snapshots,"recovery_configured":bool(snapshots and "restore" in site["allow"] and "health" in site),
                      "providers_configured":[k for k in ("directadmin","cpanel","sftp","cloudflare","github","db") if k in site]}
                if "wp_cli" in site:
                    data["wp_cli"]={"configured":site["wp_cli"].get("enabled") is True,
                        "allowed":sorted(set(site["allow"]) & (wpcli.READS | {wpcli.FLUSH}))}
                config=site.get("monitor",{})
                data["monitor"]={"enabled":False}
                if config.get("enabled") is True and "health" in site["allow"]:
                    row=self.db.execute("SELECT checked,reading FROM monitor WHERE key=?",
                                        (monitor_key(account,name,site),)).fetchone()
                    data["monitor"]={"enabled":True,"stale":True}
                    if row and row["checked"]:
                        sample=json.loads(row["reading"])
                        data["monitor"].update(sample)
                        data["monitor"]["stale"]=time.time()>row["checked"]+2*config.get("interval_seconds",300)
            return {"ok":True,"site":name,"operation":op,"status":"completed","data":data}
        rid=request["request_id"]
        revision=digest(canonical(site).encode())
        with self.db:
            row=self.row(account,name,rid)
            if row:
                require(row["op"]==op and row["params"]==canonical(p),"request_id_reused")
                if row["state"]=="pending_approval" and row["created"]+1800<=time.time():
                    self.db.execute("UPDATE jobs SET state='expired' WHERE account=? AND site=? AND id=?",(account,name,rid))
                    row=self.row(account,name,rid)
                return self.receipt(row)
            if "target" in p:
                require(asset_version(site,p)==p["version"],"version_conflict")
                if op=="deploy":
                    require(site["targets"][p["target"]]["kind"]!="theme","theme_recovery_only")
                    item=site.get("artifacts",{}).get(p["artifact"])
                    require(item and item["target"]==p["target"],"unknown_artifact")
            if op.startswith("db_"):require("db" in site,"db_disabled")
            if op=="cache_purge":require("cloudflare" in site,"cache_disabled")
            if op==wpcli.FLUSH:wpcli.preflight(site,op)
            if "snapshot" in p:require((folder/p["snapshot"]/"meta.json").is_file(),"missing_snapshot")
            pending=self.db.execute("SELECT count(*) FROM jobs WHERE account=? AND site=? AND state='pending_approval' AND created>?",(account,name,int(time.time())-1800)).fetchone()[0]
            require(pending<20,"queue_full")
            self.db.execute("INSERT INTO jobs VALUES(?,?,?,?,?,?,?,?,?)",(account,name,rid,op,canonical(p),revision,"pending_approval",int(time.time()),"{}"))
        return self.receipt(self.row(account,name,rid))

    def local(self,account,name,rid,decision):
        """Only available to a trusted server operator. No approval HTTP route exists."""
        self.db.execute("BEGIN IMMEDIATE")
        try:
            row=self.row(account,name,rid)
            require(row is not None,"unknown_request")
            name,op,p=row["site"],row["op"],json.loads(row["params"])
            if decision=="inspect":
                require(row["state"]=="pending_approval","not_pending")
                site,directory=self.context(account,name,op)
                require(row["revision"]==digest(canonical(site).encode()),"policy_changed")
                view={"site":name,"owner":account,"request_id":rid,"operation":op,"params":p,
                        "config_sha256":row["revision"],"expires":row["created"]+1800}
                if "target" in p:
                    target=site["targets"][p["target"]]
                    view["target_kind"]=target["kind"]
                    if "path" in target:view["relative_path"]=target["path"]
                    if target["kind"]=="dns_record":
                        view["record"]={"name":site["domain"],"type":target["type"],"id":target["record"]}
                        if op=="deploy":view["record"]["destination"]=site["artifacts"][p["artifact"]]["address"]
                        if op in ("restore","rollback"):
                            view["record"]["destination"]=json.loads((directory / p["snapshot"] / "meta.json").read_text())["address"]
                if "artifact" in p:view["artifact_sha256"]=site["artifacts"][p["artifact"]]["sha256"]
                if op=="cache_purge":view["purge_count"]=len(site["cloudflare"]["purge_urls"])
                if op==wpcli.FLUSH:
                    wpcli.preflight(site,op)
                    view["effect"]="Flush only this installation's dedicated object cache"
                if op.startswith("db_"):view["separate_schema"]=site["db"]["recovery"]
                return view
            if row["state"]!="pending_approval":return self.receipt(row)
            require(decision in ("approve","reject"),"invalid_decision")
            state="rejected"
            detail={}
            if decision=="approve":
                require(time.time()<row["created"]+1800,"expired")
                site,base=self.context(account,name,op)
                require(row["revision"]==digest(canonical(site).encode()),"policy_changed")
                running=self.db.execute("SELECT 1 FROM jobs WHERE state='running' LIMIT 1").fetchone()
                require(not running,"operator_reconciliation_required")
                state="running"
            self.db.execute("UPDATE jobs SET state=? WHERE account=? AND site=? AND id=?",(state,account,name,rid))
            self.db.commit()
        finally:
            if self.db.in_transaction:self.db.rollback()
        if decision=="approve":
            try:
                if op in ("db_snapshot","db_restore"):result=database(site,op,p,base/rid)
                elif op=="cache_purge":result=cloudflare(site["cloudflare"],site,True)
                elif op==wpcli.FLUSH:result=wpcli.run(site,name,op)
                else:result=restore_or_deploy(site,op,p,base/rid)
                detail={"data":result}
                state="completed"
            except Exception as exc:
                detail={"error":classify(exc)}
                state="failed"
            with self.db:self.db.execute("UPDATE jobs SET state=?,detail=? WHERE account=? AND site=? AND id=?",
                                         (state,canonical(detail),account,name,rid))
        return self.receipt(self.row(account,name,rid))

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def do_POST(self):
        try:
            require(self.path=="/v1/host","bad_request")
            require(self.headers.get_content_type()=="application/json","bad_request")
            size=int(self.headers.get("Content-Length","0"))
            require(0<size<=8192 and "Transfer-Encoding" not in self.headers,"bad_request")
            self.connection.settimeout(4)
            r=self.server.runner.call(self.headers.get("Authorization",""),json.loads(self.rfile.read(size)))
            status=200
        except Exception as exc:
            code=classify(exc)
            r={"ok":False,"status":"error","error":code}
            status={"unauthorized":401,"not_authorized":403,"version_conflict":409,"request_id_reused":409}.get(code,400)
        body=canonical(r).encode()
        self.send_response(status)
        self.send_header("Content-Type","application/json")
        self.send_header("Cache-Control","no-store")
        self.send_header("Content-Length",str(len(body)))
        self.end_headers()
        self.wfile.write(body)

if __name__=="__main__":
    os.umask(0o077)
    parser=argparse.ArgumentParser()
    parser.add_argument("--config",required=True)
    parser.add_argument("command",choices=["serve","inspect","approve","reject"])
    parser.add_argument("--owner")
    parser.add_argument("--site")
    parser.add_argument("--request")
    parser.add_argument("--port",default=8790,type=int)
    args=parser.parse_args()
    try:
        engine=Runner(args.config)
        if args.command=="serve":
            server=HTTPServer(("127.0.0.1",args.port),Handler)
            server.runner=engine
            server.serve_forever()
        else:
            print(canonical(engine.local(args.owner,args.site,args.request,args.command)))
    except Exception as error:
        print(canonical({"error":classify(error)}))
        raise SystemExit(1)
