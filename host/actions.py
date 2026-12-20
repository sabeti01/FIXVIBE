"""Fixed target operations. Operate on a dedicated volume mounted alongside, never inside, the webroot."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import tempfile
import zipfile
from providers import digest, health, require, Refused, cloudflare
from managed import remote_version,sftp_operation,settings_change,dns_version,dns_operation

MAX_BYTES=128*1024*1024
MAX_FILES=8000

def safe_name(name):
    return bool(isinstance(name,str) and re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_./-]{0,255}",name)
                and all(part not in ("",".","..") for part in name.split("/")))

def asset(site,params):
    target=params.get("target")
    require(target in site["targets"],"unknown_target")
    spec=site["targets"][target]
    managed=spec["kind"] in ("php_limits","cron")
    root=Path(spec["directory"] if managed else site["root"])
    require(root.is_absolute() and root.is_dir() and root.resolve()==root and root.parent!=root,"bad_root")
    require(safe_name(spec["path"]) and spec["kind"] in ("file","plugin","theme","php_limits","cron")
            and Path(spec["path"]).name.lower() not in ("wp-config.php","wp-config-sample.php"),"bad_target")
    path=root/spec["path"]
    require(path.parent.is_dir() and path.resolve()==path and path.is_relative_to(root),"unsafe_path")
    if spec["kind"]=="plugin":
        require(re.fullmatch(r"wp-content/plugins/[A-Za-z0-9_-]+",spec["path"]),"bad_plugin")
    if spec["kind"]=="theme":
        require(re.fullmatch(r"wp-content/themes/[A-Za-z0-9_-]+",spec["path"]),"bad_theme")
    if managed:
        require(path.is_file() and path.parent==root and path.stat().st_nlink==1 and path.stat().st_size<=32768,"managed_file_required")
        require(not root.is_relative_to(Path(site["root"]).resolve()),"public_settings_directory")
        require(path.suffix==".ini" if spec["kind"]=="php_limits" else path.suffix in ("",".cron"),"invalid_settings_file")
    if path.exists():
        require(path.is_dir() if spec["kind"] in ("plugin","theme") else path.is_file(),"wrong_target_kind")
    return spec,path

def files(path):
    if not path.exists():
        return []
    require(not path.is_symlink(),"symlink_denied")
    if path.is_file():
        require(path.stat().st_size<=MAX_BYTES and path.stat().st_nlink==1,"unsupported_file")
        return [("",path)]
    entries=[]
    total=0
    for p in path.rglob("*"):
        require(not p.is_symlink(),"symlink_denied")
        if p.is_dir():continue
        require(p.is_file() and p.stat().st_nlink==1,"unsupported_file")
        total+=p.stat().st_size
        require(total<=MAX_BYTES and len(entries)<MAX_FILES,"target_too_large")
        entries.append((p.relative_to(path).as_posix(),p))
    return sorted(entries)

def version(path):
    if not path.exists():return "new"
    rows=files(path)
    if path.is_file():return digest(path.read_bytes())
    return digest(json.dumps([(name,digest(p.read_bytes())) for name,p in rows],separators=(",",":")).encode())

def copy(source,target):
    files(source)
    if source.is_file():shutil.copy2(source,target)
    else:shutil.copytree(source,target,symlinks=True)

def unpack(src,folder,spec,path):
    require(src.is_file() and not src.is_symlink() and src.stat().st_size<=MAX_BYTES,"invalid_package")
    seen=set()
    with zipfile.ZipFile(src) as z:
        require(0<len(z.infolist())<=MAX_FILES and sum(x.file_size for x in z.infolist())<=MAX_BYTES,"package_too_large")
        folder.mkdir(mode=0o755)
        for ent in z.infolist():
            name=ent.filename.rstrip("/")
            ftype=stat.S_IFMT(ent.external_attr>>16)
            require(safe_name(name) and ftype in (0,stat.S_IFDIR,stat.S_IFREG) and not ent.flag_bits&1,"invalid_zip_path")
            require(name.split("/")[0]==path.name and name.lower() not in seen,"unexpected_zip_root")
            seen.add(name.lower())
            if ent.is_dir():continue
            require("/" in name and not name.lower().endswith((".phar",".phtml",".ini",".htaccess",".env")),"unsafe_package_entry")
            out=folder/name.split("/",1)[1]
            out.parent.mkdir(exist_ok=True,parents=True,mode=0o755)
            with out.open("xb") as fp:fp.write(z.read(ent))
            out.chmod(0o644)
        main=spec["entry"]
        require(safe_name(main) and main.endswith(".php") and (folder/main).is_file()
                and b"Plugin Name:" in (folder/main).read_bytes()[:8192],"missing_plugin_header")
    for directory in [folder,*[d for d in folder.rglob("*") if d.is_dir()]]:
        directory.chmod(0o755)

def checked_process(args,**kw):
    try:
        result=subprocess.run(args,timeout=90,check=False,stderr=subprocess.DEVNULL,
                              env={"PATH":os.defpath,"LANG":"C"},**kw)
    except subprocess.TimeoutExpired:
        raise Refused("process_timeout")
    require(result.returncode==0,"process_failed")
    return result.stdout

def lint(site,new,path):
    rows=files(new)
    for name,p in rows:
        if (name or path.name).lower().endswith(".php"):
            php=site.get("php_lint")
            require(php and Path(php).is_absolute(),"php_lint_required")
            checked_process([php,"-n","-l",str(p)],stdout=subprocess.DEVNULL,stdin=subprocess.DEVNULL)

def metadata(folder):
    require(folder.is_dir() and folder.resolve()==folder and not (folder/"meta.json").is_symlink()
            and (folder/"meta.json").is_file(),"missing_snapshot")
    return json.loads((folder/"meta.json").read_text())

def asset_version(site,p):
    spec=site.get("targets",{}).get(p["target"])
    require(spec,"unknown_target")
    if spec["kind"]=="sftp_file":return remote_version(site,p["target"])
    if spec["kind"]=="dns_record":return dns_version(site,p["target"])
    return version(asset(site,p)[1])

def save_snapshot(folder,path,target,old,binding):
    require(old!="new","target_absent")
    folder.mkdir(mode=0o700)
    copy(path,folder/"content")
    require(version(folder/"content")==old and version(path)==old,"source_changed")
    (folder/"meta.json").write_text(json.dumps({"target":target,"kind":"files","version":old,"binding":binding}))

def restore_or_deploy(site,op,params,folder,healthcheck=health):
    target=site["targets"][params["target"]]
    stamp=[site["domain"],site.get("root"),target]
    if target["kind"]=="dns_record":
        stamp.append(site["cloudflare"]["zone"])
        return dns_operation(site,op,params,folder,digest(json.dumps(stamp,sort_keys=True).encode()))
    if target["kind"]=="sftp_file":
        stamp.extend(site["sftp"].get(k) for k in ("host","port","user","root"))
    binding=digest(json.dumps(stamp,sort_keys=True).encode())
    if target["kind"]=="sftp_file":return sftp_operation(site,op,params,folder,healthcheck,binding)
    spec,path=asset(site,params)
    if spec["kind"]=="theme":
        require(op in ("snapshot","rollback","restore"),"theme_recovery_only")
    old=version(path)
    require(old==params.get("version"),"version_conflict")
    if op=="snapshot":
        if spec["kind"]=="theme":require((path/"style.css").is_file(),"missing_theme_stylesheet")
        save_snapshot(folder,path,params["target"],old,binding)
        return {"snapshot":folder.name,"version":old}
    require("health" in site,"health_required")
    require(folder.parent.stat().st_dev==path.parent.stat().st_dev,"same_filesystem_required")
    if old!="new":save_snapshot(folder,path,params["target"],old,binding)
    else:folder.mkdir(mode=0o700)
    with tempfile.TemporaryDirectory(dir=folder.parent) as temp:
        stage=Path(temp)/"stage"
        previous=Path(temp)/"previous"
        if op=="deploy":
            item=site.get("artifacts",{}).get(params.get("artifact"))
            require(item and item["target"]==params["target"],"unknown_artifact")
            src=Path(item["source"])
            require(src.is_absolute() and src.resolve()==src and src.is_file() and src.stat().st_size<=MAX_BYTES,"artifact_missing")
            frozen=Path(temp)/"incoming"
            shutil.copyfile(src,frozen)
            require(digest(frozen.read_bytes())==item["sha256"],"artifact_changed")
            if spec["kind"]=="plugin":unpack(frozen,stage,spec,path)
            else:
                frozen.rename(stage)
                stage.chmod((stat.S_IMODE(path.stat().st_mode)&0o755) if old!="new" else 0o644)
        else:
            backup=folder.parent/params["snapshot"]
            meta=metadata(backup)
            require(meta["kind"]=="files" and meta["target"]==params["target"] and meta.get("binding")==binding and
                    version(backup/"content")==meta["version"],"snapshot_mismatch")
            copy(backup/"content",stage)
            # Verify the exact data being installed, even if a snapshot changed
            # between its first integrity check and the private staging copy.
            require(version(stage)==meta["version"]==version(backup/"content"),"snapshot_mismatch")
            if spec["kind"]=="theme":require((stage/"style.css").is_file(),"missing_theme_stylesheet")
        result={}
        if spec["kind"] in ("php_limits","cron"):
            require(stage.stat().st_size<=32768,"configuration_too_large")
            require(os.name=="nt" or (path.stat().st_uid==stage.stat().st_uid and path.stat().st_gid==stage.stat().st_gid),"owner_would_change")
            result=settings_change(spec["kind"],path.read_bytes(),stage.read_bytes())
        lint(site,stage,path)
        new=version(stage)
        require(new!="new" and version(path)==old,"version_conflict")
        if old!="new":path.rename(previous)
        try:
            stage.rename(path)
            require(version(path)==new,"verification_failed")
            healthcheck(site)
            require(version(path)==new,"manual_recovery_required")
        except Exception:
            if path.exists():
                require(version(path)==new,"manual_recovery_required")
                path.rename(Path(temp)/"failed")
            if old!="new":previous.rename(path)
            require(version(path)==old,"manual_recovery_required")
            try:healthcheck(site)
            except Exception:raise Refused("rolled_back_unhealthy")
            raise Refused("rolled_back")
    return {"version":new,"previous":old,"snapshot":folder.name if old!="new" else None,"health":"verified",**result}

def database(site,operation,params,folder):
    """Fixed binaries, operator-only defaults file. Recovery only to a separate empty staging schema."""
    db=site["db"]
    defaults=Path(db["defaults_file"])
    require(defaults.is_absolute() and defaults.is_file() and not defaults.is_symlink()
            and not defaults.stat().st_mode&0o077,"private_mysql_config_required")
    require(all(Path(db[k]).is_absolute() for k in ("mysql","mysqldump")),"invalid_client")
    require(all(re.fullmatch(r"[A-Za-z0-9_]{1,64}",db[k]) for k in ("source","recovery")) and
            db["source"]!=db["recovery"],"separate_schema_required")
    opt="--defaults-file="+str(defaults)
    if operation=="db_snapshot":
        folder.mkdir(mode=0o700)
        dest=folder/"database.sql"
        with dest.open("xb") as out:
            checked_process([db["mysqldump"],opt,"--single-transaction","--quick","--no-tablespaces",
                             "--skip-triggers","--skip-add-drop-table",db["source"]],stdin=subprocess.DEVNULL,stdout=out)
        with dest.open("rb") as f:sha=hashlib.file_digest(f,"sha256").hexdigest()
        require(dest.stat().st_size>0,"empty_dump")
        (folder/"meta.json").write_text(json.dumps({"kind":"db","version":sha,"source":db["source"]}))
        return {"snapshot":folder.name,"version":sha}
    backup=folder.parent/params["snapshot"]
    meta=metadata(backup)
    require(meta["kind"]=="db" and meta["version"]==params["version"] and meta["source"]==db["source"],"snapshot_mismatch")
    args=[db["mysql"],opt,"--batch","--skip-column-names","--binary-mode",db["recovery"]]
    require(not checked_process(args,input=b"SHOW TABLES;",stdout=subprocess.PIPE).strip(),"recovery_schema_not_empty")
    with (backup/"database.sql").open("rb") as f:
        require(hashlib.file_digest(f,"sha256").hexdigest()==meta["version"],"snapshot_mismatch")
        f.seek(0)
        checked_process(args,stdin=f,stdout=subprocess.DEVNULL)
    require(checked_process(args,input=b"SHOW TABLES;",stdout=subprocess.PIPE).strip(),"restore_unverified")
    return {"recovered":"separate_schema","version":meta["version"]}
