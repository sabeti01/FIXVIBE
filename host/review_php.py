"""Offline PHP review bundle. No network access, execution, installation or approval."""
import argparse
import difflib
import hashlib
import io
import json
from pathlib import Path
import re
import subprocess
import sys
from urllib.parse import urlsplit
from zipfile import ZipFile, ZipInfo


def digest(data):
    return hashlib.sha256(data).hexdigest()


def check_path(path):
    if path.is_symlink() or getattr(path, "is_junction", lambda: False)() or (
            getattr(path.lstat(), "st_file_attributes", 0) & 0x400):
        raise ValueError("linked entry")


def inventory(root, files=None):
    root = Path(root).absolute()
    entries = {}
    seen = set()
    for part in (root, *root.parents):
        check_path(part)
    if not root.is_dir():
        raise ValueError("missing directory")
    if files is not None:
        if not files:
            raise ValueError("select at least one PHP file")
        paths = []
        for name in files:
            if not re.fullmatch(r"(?:[\w-][\w.-]*/)*[\w-][\w.-]*\.php", name):
                raise ValueError("expected a relative PHP path")
            path = root
            for component in name.split("/"):
                if component.endswith(".") or re.fullmatch(
                        r"(?i)(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\..*)?", component):
                    raise ValueError("ambiguous path")
                path /= component
                check_path(path)
            if not path.is_file():
                raise ValueError("expected an existing file")
            paths.append(path)
    else:
        paths = sorted(root.rglob("*"))
    for path in paths:
        check_path(path)
        name = path.relative_to(root).as_posix()
        if path.is_dir():
            continue
        if not path.is_file() or path.stat().st_nlink != 1:
            raise ValueError("non-regular file")
        if not re.fullmatch(r"(?:[\w-][\w.-]*/)*[\w-][\w.-]*\.php", name) or name.casefold() in seen:
            raise ValueError("use a dedicated PHP-only review tree")
        seen.add(name.casefold())
        entries[name] = path.read_bytes()
    return entries


def prepare(source, destination, files):
    """Create two private copies, never write back into the source project."""
    root = Path(destination).absolute()
    for part in root.parents:
        check_path(part)
    if root.resolve().is_relative_to(Path(source).resolve()):
        raise ValueError("use a workspace outside the source tree")
    selected = inventory(source, files)
    root.mkdir(mode=0o700, exist_ok=False)
    for tree in ("base", "proposed"):
        for name, data in selected.items():
            path = root / tree / name
            path.parent.mkdir(parents=True, exist_ok=True)
            with path.open("xb") as out:
                out.write(data)


def bundle(site, version, base, proposed, php, files=None):
    url = urlsplit(site)
    if (url.scheme != "https" or not url.hostname or url.username is not None
            or url.query or url.fragment or not re.fullmatch(r"https://[A-Za-z0-9.-]+(?::[0-9]+)?(?:/[\w-]+)*/?", site)
            or not re.fullmatch(r"[a-zA-Z0-9._+-]+", version)):
        raise ValueError("exact HTTPS target and baseline version required")
    before, after = inventory(base, files), inventory(proposed)
    if not before or before.keys() != after.keys() or before == after:
        raise ValueError("expected edits to existing PHP files")
    report = {"site": site, "baseline": version, "format": 1, "files": {},
              "approval": "external review required", "checks": ["php -n -l"]}
    entries = {}
    preview = []
    for name in sorted(before):
        old, new = before[name], after[name]
        report["files"][name] = {"before": digest(old), "after": digest(new)}
        if old == new:
            continue
        proc = subprocess.run([str(php), "-n", "-l"], input=new, capture_output=True, timeout=30)
        if proc.returncode:
            raise ValueError("PHP syntax failure in " + name)
        entries["proposed/" + name] = new
        entries["rollback/" + name] = old
        for line in difflib.unified_diff(old.decode("utf-8").splitlines(True),
                                         new.decode("utf-8").splitlines(True), "a/" + name, "b/" + name):
            preview.append(line if line.endswith("\n") else line + "\n\\ No newline at end of file\n")
    entries["manifest.json"] = json.dumps(report, sort_keys=True, indent=2).encode()
    entries["preview.diff"] = "".join(preview).encode()
    out = io.BytesIO()
    with ZipFile(out, "w") as archive:
        for name, value in sorted(entries.items()):
            info = ZipInfo(name)
            info.create_system = 3
            info.external_attr = 0o100600 << 16
            archive.writestr(info, value)
    return out.getvalue()


def verify(data, expected, *args):
    if digest(data) != expected or bundle(*args) != data:
        raise ValueError("review digest, baseline, target or proposal changed")


if __name__ == "__main__":
    if sys.argv[1:2] == ["prepare"]:
        parser = argparse.ArgumentParser(description=prepare.__doc__)
        parser.add_argument("source")
        parser.add_argument("destination")
        parser.add_argument("files", nargs="+")
        opts = parser.parse_args(sys.argv[2:])
        prepare(opts.source, opts.destination, opts.files)
        print("Edit only the proposed copy. No deployment performed.")
        raise SystemExit(0)
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("site", "version", "base", "proposed", "php", "archive"):
        parser.add_argument(key)
    parser.add_argument("--verify", help="expected SHA-256 from the independent review record")
    parser.add_argument("--file", dest="files", action="append",
                        help="include only this relative PHP path in both trees (repeatable)")
    opts = parser.parse_args()
    inputs = (opts.site, opts.version, opts.base, opts.proposed, opts.php, opts.files)
    path = Path(opts.archive)
    if opts.verify:
        verify(path.read_bytes(), opts.verify, *inputs)
        print("Review content matches. No deployment performed.")
    else:
        data = bundle(*inputs)
        with path.open("xb") as file:
            file.write(data)
        print(digest(data))
