"""Managed settings and allowlisted SFTP file transactions. No arbitrary cron job creation or unrestricted SSH."""
import json
from pathlib import Path, PurePosixPath
import secrets
import re
import stat
from providers import sftp_open, digest, require, Refused, classify

PHP_RANGES={"memory_limit":(32,2048,"M"),"post_max_size":(1,256,"M"),
            "upload_max_filesize":(1,256,"M"),"max_input_vars":(100,20000,""),
            "max_execution_time":(5,300,"")}

def php_limits(data):
    require(0<len(data)<=4096,"invalid_php_limits")
    values={}
    for line in data.decode("ascii").split("\n"):
        if not line.strip() or line.lstrip().startswith(";"): continue
        match=re.fullmatch(r"[ \t]*([a-z_]+)[ \t]*=[ \t]*([1-9][0-9]{0,4})(M?)[ \t]*\r?",line)
        require(match and match[1] in PHP_RANGES and match[1] not in values,"invalid_php_setting")
        key=match[1]
        lower,upper,suffix=PHP_RANGES[key]
        require(lower<=int(match[2])<=upper and match[3]==suffix,"php_setting_range")
        values[key]=int(match[2])
    require(values and values.get("post_max_size",256)>=values.get("upload_max_filesize",1),"invalid_upload_limits")
    return values

def cron(data):
    require(0<len(data)<=32768 and data.endswith(b"\n") and b"\r" not in data and b"\x00" not in data,"invalid_cron")
    jobs=[]
    for line in data.decode("ascii").split("\n"):
        if not line.strip() or line.lstrip().startswith("#"):continue
        row=line.split(None,5)
        require(len(row)==6 and row[5].strip(),"invalid_cron")
        for field,(lo,hi) in zip(row[:5],[(0,59),(0,23),(1,31),(1,12),(0,7)]):
            require(field=="*" or (field.isdigit() and len(field)<=2 and lo<=int(field)<=hi),"invalid_schedule")
        require(row[0]!="*","minute_must_be_explicit")
        jobs.append((row[5]," ".join(row[:5])))
    require(0<len(jobs)<=50,"invalid_job_count")
    return jobs

def settings_change(kind,old,new):
    if kind=="php_limits":
        before,after=php_limits(old),php_limits(new)
        require(set(before)==set(after),"php_keys_changed")
        changed=sorted(k for k in before if before[k]!=after[k])
    elif kind=="cron":
        before,after=cron(old),cron(new)
        require([job[0] for job in before]==[job[0] for job in after],"cron_command_changed")
        changed=[i+1 for i,(a,b) in enumerate(zip(before,after)) if a[1]!=b[1]]
    else: raise Refused("unmanaged_setting")
    require(changed,"no_settings_change")
    return {"changed":changed,"verified":"file_only","reload_required":True}

def remote_path(site,target):
    cfg=site["sftp"]
    name=site["targets"][target]["path"]
    require(name in cfg.get("managed_files",[]) and ".." not in name
            and re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9_./-]{0,242}\.(css|txt)",name)
            and str(PurePosixPath(name))==name,"sftp_file_denied")
    return PurePosixPath(cfg["root"])/name

def remote_read(client,path):
    require(client.normalize(str(path))==str(path),"symlink_blocked")
    info=client.lstat(str(path))
    require(stat.S_ISREG(info.st_mode) and info.st_size<=2097152,"invalid_remote_file")
    with client.open(str(path),"rb") as f:raw=f.read(2097153)
    require(len(raw)==info.st_size,"remote_read_incomplete")
    return raw,stat.S_IMODE(info.st_mode)&0o644

def remote_version(site,target):
    path=remote_path(site,target)
    with sftp_open(site["sftp"]) as (client,root):
        return digest(remote_read(client,path)[0])

def remote_write(client,path,data,mode,expected):
    # Recheck source immediately before renaming. Never remove the destination as a fallback.
    tmp=str(path.parent/("fxv-stage-"+secrets.token_hex(16)+".txt"))
    created=False
    try:
        with client.open(tmp,"wx") as f:
            created=True
            f.write(data)
            f.flush()
        client.chmod(tmp,mode)
        require(digest(remote_read(client,tmp)[0])==digest(data),"remote_staging_failed")
        require(digest(remote_read(client,path)[0])==expected,"version_conflict")
        try:client.posix_rename(tmp,str(path))
        except Exception:
            # Lost acknowledgement is resolved by reading the actual destination, never by retrying the write.
            try:observed=digest(remote_read(client,path)[0])
            except Exception:raise Refused("remote_state_unknown")
            require(observed==digest(data),"remote_rename_not_confirmed")
        created=False
        require(digest(remote_read(client,path)[0])==digest(data),"remote_state_unknown")
    finally:
        if created:
            try:client.remove(tmp)
            except Exception:pass

def sftp_operation(site,op,p,folder,healthcheck,binding):
    path=remote_path(site,p["target"])
    with sftp_open(site["sftp"]) as (client,root):
        original,mode=remote_read(client,path)
        old=digest(original)
        require(p["version"]==old,"version_conflict")
        folder.mkdir(mode=0o700)
        (folder/"content").write_bytes(original)
        meta={"target":p["target"],"kind":"sftp_file","version":old,"binding":binding}
        (folder/"meta.json").write_text(json.dumps(meta))
        r={"snapshot":folder.name,"version":old}
        if op=="snapshot":return r
        require("health" in site,"health_required")
        if op=="deploy":
            item=site.get("artifacts",{}).get(p["artifact"])
            require(item and item["target"]==p["target"],"unknown_artifact")
            source=Path(item["source"])
            require(source.is_absolute() and source.resolve()==source and source.is_file() and source.stat().st_size<=2097152,"artifact_missing")
            data=source.read_bytes()
            require(digest(data)==item["sha256"],"artifact_changed")
        else:
            backup=folder.parent/p["snapshot"]
            original_meta=json.loads((backup/"meta.json").read_text())
            require(all(original_meta[k]==meta[k] for k in ("target","kind","binding")),"snapshot_mismatch")
            data=(backup/"content").read_bytes()
            require(digest(data)==original_meta["version"],"snapshot_mismatch")
        require(digest(data)!=old and len(data)<=2097152 and b"<?" not in data,"invalid_remote_content")
        data.decode("utf-8")
        remote_write(client,path,data,mode,old)
        try:healthcheck(site)
        except Exception:
            try:remote_write(client,path,original,mode,digest(data))
            except Exception:raise Refused("manual_recovery_required")
            try:healthcheck(site)
            except Exception:raise Refused("rolled_back_unhealthy")
            raise Refused("rolled_back")
        return {"version":digest(data),"previous":old,"snapshot":folder.name,"health":"verified"}

def address(spec,value):
    from ipaddress import ip_address
    require(value in spec["addresses"],"address_not_authorized")
    ip=ip_address(value)
    require(ip.is_global and not ip.is_multicast and str(ip)==value and
            {4:"A",6:"AAAA"}[ip.version]==spec["type"],"address_mismatch")
    return value

def cf_record(site,target,change=None):
    from providers import fetch,secret
    c=site["cloudflare"]
    spec=site["targets"][target]
    require(all(re.fullmatch("[a-f0-9]{32}",x) for x in (c["zone"],spec["record"])),"invalid_record")
    path="/client/v4/zones/"+c["zone"]+"/dns_records/"+spec["record"]
    opts={} if change is None else {"method":"PATCH","body":{"content":address(spec,change)}}
    reply=fetch("https://api.cloudflare.com",path,{"Authorization":"Bearer "+secret(c["token_env"])},**opts)
    r=reply.get("result") or {}
    require(reply.get("success") and r.get("id")==spec["record"] and r.get("name")==site["domain"]
            and r.get("type")==spec["type"],"record_mismatch")
    return address(spec,r.get("content"))

def dns_digest(site,target,content):
    return digest(json.dumps([site["domain"],site["cloudflare"]["zone"],site["targets"][target]["record"],content]).encode())

def dns_version(site,target):
    return dns_digest(site,target,cf_record(site,target))

def dns_operation(site,op,p,folder,binding):
    target=p["target"]
    spec=site["targets"][target]
    previous=cf_record(site,target)
    old=dns_digest(site,target,previous)
    require(old==p["version"],"version_conflict")
    folder.mkdir(mode=0o700)
    meta={"kind":"dns_record","binding":binding,"target":target,"version":old,"address":previous}
    (folder/"meta.json").write_text(json.dumps(meta))
    if op=="snapshot":return {"version":old,"snapshot":folder.name}
    if op=="deploy":
        item=site.get("artifacts",{}).get(p["artifact"])
        require(item and item["target"]==target,"unknown_artifact")
        approved=address(spec,item["address"])
        require(item["sha256"]==digest(approved.encode()),"address_hash_mismatch")
    else:
        saved=json.loads((folder.parent/p["snapshot"]/"meta.json").read_text())
        require(all(saved[k]==meta[k] for k in ("kind","binding","target")),"snapshot_mismatch")
        approved=address(spec,saved["address"])
        require(dns_digest(site,target,approved)==saved["version"],"snapshot_mismatch")
    require(previous!=approved,"no_dns_change")
    require(cf_record(site,target)==previous,"version_conflict")
    # PATCH only the content. Resolve timeout by reading, never blind retry.
    try:cf_record(site,target,approved)
    except Exception:pass
    try:observed=cf_record(site,target)
    except Exception:raise Refused("dns_state_unknown")
    require(observed==approved,"dns_change_unverified")
    return {"version":dns_digest(site,target,observed),"snapshot":folder.name,"previous":old,"verified":"provider_only"}
