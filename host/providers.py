"""Independent, fixed-purpose host APIs. No model-specified destination, key or remote command."""
import base64
import hashlib
import http.client
import json
import os
import re
import socket
import ssl
import stat
import time
from contextlib import contextmanager
from pathlib import Path, PurePosixPath
from urllib.parse import parse_qs, urlsplit

class Refused(Exception):
    """Only public constant error codes may cross the API boundary."""

def require(flag, code):
    if not flag:
        raise Refused(code)

def secret(name):
    value = os.environ.get(name, "")
    require(value and not any(c in value for c in "\r\n"), "secret_unavailable")
    return value

def digest(data):
    return hashlib.sha256(data).hexdigest()

def origin(url):
    u = urlsplit(url)
    require(u.scheme == "https" and u.hostname and not (u.username or u.password or u.query or u.fragment)
            and u.path in ("", "/"), "invalid_origin")
    return u.hostname, u.port or 443

def fetch(url, path, headers=None, body=None, raw=False,method=None):
    """Never forward provider credentials to redirected locations. Enforce server certificate validation."""
    host, port = origin(url)
    require(path.startswith("/") and not path.startswith("//") and not any(c in path for c in "\r\n"), "invalid_path")
    conn = http.client.HTTPSConnection(host, port, timeout=6, context=ssl.create_default_context())
    try:
        conn.request(method or ("GET" if body is None else "POST"), path,
                     body=json.dumps(body).encode() if body is not None else None,
                     headers={"Accept":"application/json","Content-Type":"application/json", **(headers or {})})
        result = conn.getresponse()
        if result.status in (401,403):
            raise Refused("authorization_denied")
        if result.status == 429:
            raise Refused("rate_limited")
        require(200 <= result.status < 300, "http_" + str(result.status))
        data = result.read(1024 * 1024 + 1)
        require(len(data) <= 1024 * 1024, "provider_response_too_large")
        return data if raw else json.loads(data)
    finally:
        conn.close()

def classify(error):
    if isinstance(error, Refused):
        return str(error)
    if isinstance(error, socket.gaierror):
        return "dns_error"
    if isinstance(error, ssl.SSLError):
        return "tls_error"
    if isinstance(error, TimeoutError):
        return "timeout"
    if isinstance(error, OSError):
        return "transport_or_storage_error"
    return "unexpected_response"

def health(site):
    c = site["health"]
    hostname, _ = origin(c["origin"])
    require(hostname == site["domain"], "health_domain_mismatch")
    marker = c["marker"].encode()
    require(bool(marker), "missing_health_marker")
    page = fetch(c["origin"],c["path"],raw=True)
    require(marker in page,"health_marker_missing")
    return {"ok":True}

def cert(site):
    host,port = origin(site["health"]["origin"])
    require(host==site["domain"], "health_domain_mismatch")
    with socket.create_connection((host,port),timeout=6) as sock:
        with ssl.create_default_context().wrap_socket(sock,server_hostname=host) as tls:
            return {"tls":tls.version(),"days_left":int((ssl.cert_time_to_seconds(tls.getpeercert()["notAfter"])-time.time())//86400)}

def directadmin(c,site):
    token = base64.b64encode((c["user"]+":"+secret(c["token_env"])).encode()).decode()
    headers = {"Authorization":"Basic "+token}
    rows = parse_qs(fetch(c["origin"],"/CMD_API_SHOW_DOMAINS",headers,raw=True).decode())
    domains = rows.get("list[]",[])+rows.get("list",[])
    require(site["domain"] in domains,"domain_not_authorized")
    result={"domain_verified":True}
    if c.get("database_inventory"):
        databases=fetch(c["origin"],"/api/db-show/databases",headers)
        require(isinstance(databases,list),"unsupported_api")
        result["configured_db_present"]=any(d.get("database")==site.get("db",{}).get("source") for d in databases)
    return result

def cpanel(c,site):
    headers = {"Authorization":"cpanel "+c["user"]+":"+secret(c["token_env"])}
    def uapi(path):
        result=fetch(c["origin"],"/execute/"+path,headers)
        require(result.get("status")==1,"cpanel_error")
        return result["data"]
    info=uapi("DomainInfo/list_domains")
    domains=[info["main_domain"]]
    for key in ("addon_domains","parked_domains","sub_domains"):
        domains+=info.get(key) or []
    require(site["domain"] in domains,"domain_not_authorized")
    result={"domain_verified":True}
    if c.get("php_inventory"):
        result["php"]=next((v.get("version") for v in uapi("LangPHP/php_get_vhost_versions")
                            if v.get("vhost")==site["domain"]),None)
    return result

def cloudflare(c,site,purge=False):
    require(bool(re.fullmatch("[a-f0-9]{32}",c["zone"])),"zone_invalid")
    api="https://api.cloudflare.com"
    base="/client/v4/zones/"+c["zone"]
    headers={"Authorization":"Bearer "+secret(c["token_env"])}
    value=fetch(api,base,headers)
    require(value["success"] and (site["domain"]==value["result"]["name"] or
            site["domain"].endswith("."+value["result"]["name"])),"wrong_zone")
    if purge:
        urls=c["purge_urls"]
        require(0<len(urls)<=20 and all(urlsplit(u).scheme=="https" and urlsplit(u).netloc==site["domain"] for u in urls),
                "purge_scope")
        r=fetch(api,base+"/purge_cache",headers,{"files":urls})
        require(r["success"],"purge_rejected")
        return {"purged_urls":len(urls)}
    data=fetch(api,base+"/dns_records?name="+site["domain"],headers)
    require(data["success"],"dns_unavailable")
    return {"status":value["result"]["status"],"record_types":sorted(set(d["type"] for d in data["result"]))}

def github(c,site):
    repo=c["repo"]
    require(re.fullmatch(r"[\w.-]+/[\w.-]+",repo) and ".." not in repo,"repo_invalid")
    v=fetch("https://api.github.com","/repos/"+repo,
        {"Authorization":"Bearer "+secret(c["token_env"]),"User-Agent":"FIXVIBE-Host"})
    require(v["full_name"].lower()==repo.lower(),"wrong_repository")
    return {"default_branch":v["default_branch"],"archived":v["archived"]}

@contextmanager
def sftp_open(c):
    """SFTP is the sole SSH subsystem used. Reject unknown or changed host keys."""
    try:
        import paramiko
    except ImportError:
        raise Refused("sftp_dependency_missing")
    path=PurePosixPath(c["root"])
    require(path.is_absolute() and ".." not in path.parts and str(path)!="/","bad_sftp_root")
    with paramiko.SSHClient() as client:
        client.load_host_keys(c["known_hosts"])
        client.set_missing_host_key_policy(paramiko.RejectPolicy())
        client.connect(c["host"],port=c.get("port",22),username=c["user"],key_filename=c["private_key"],
                       allow_agent=False,look_for_keys=False,timeout=6,auth_timeout=6,banner_timeout=6)
        with client.open_sftp() as sftp:
            sftp.get_channel().settimeout(6)
            require(sftp.normalize(str(path))==str(path) and stat.S_ISDIR(sftp.lstat(str(path)).st_mode),"root_mismatch")
            yield sftp,path

def remote(c,site):
    with sftp_open(c) as (sftp,path):
        rows={}
        for name in c.get("files",[])[:20]:
            require(re.fullmatch(r"[a-zA-Z0-9/_\-.]+",name) and not name.startswith("/") and ".." not in name,"invalid_file")
            target=str(path/name)
            require(sftp.normalize(target)==target,"symlink_blocked")
            attr=sftp.lstat(target)
            require(stat.S_ISREG(attr.st_mode),"not_file")
            rows[name]={"size":attr.st_size,"modified":attr.st_mtime}
        return {"verified":True,"files":rows}

def inventory(site):
    results={}
    for name,handler in (("directadmin",directadmin),("cpanel",cpanel),("sftp",remote),
                         ("cloudflare",cloudflare),("github",github)):
        if name in site:
            try:results[name]={"ok":True,**handler(site[name],site)}
            except Exception as e:results[name]={"ok":False,"error":classify(e)}
    if "health" in site:
        try:results["certificate"]={"ok":True,**cert(site)}
        except Exception as e:results["certificate"]={"ok":False,"error":classify(e)}
    for label in ("cron","php_config","error_log"):
        if label in site:
            try:
                p=Path(site[label])
                require(p.is_absolute() and not p.is_symlink() and p.is_file(),"source_not_file")
                with p.open("rb") as f:
                    if label=="error_log":
                        f.seek(max(0,p.stat().st_size-65536))
                    data=f.read(65536)
                if label=="error_log":
                    results[label]={"ok":True,"sample_bytes":len(data),"fatals":data.count(b"Fatal error"),
                                    "warnings":data.count(b"Warning"),"timeouts":data.lower().count(b"timed out")}
                elif label=="cron":
                    results[label]={"ok":True,"entries":sum(bool(x.strip()) and not x.strip().startswith(b"#") for x in data.splitlines())}
                else:
                    results[label]={"ok":True,"limits":dict(re.findall(r"^(memory_limit|upload_max_filesize|max_execution_time)\s*=\s*([0-9KMG]+)\s*$",data.decode(errors="replace"),re.M))}
            except Exception as e:results[label]={"ok":False,"error":classify(e)}
    return results
