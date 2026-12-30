"""Create new PHP projects outside WordPress. No deployment or network calls."""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
from zipfile import ZipFile, ZIP_DEFLATED, ZipInfo

from review_php import check_path


def slug(value):
    if not re.fullmatch(r'[a-z][a-z0-9-]{1,60}', value) or re.fullmatch(r'con|aux|nul|prn|com\d|lpt\d', value):
        raise ValueError('invalid project slug')
    if value in {'fixvibe', 'wp-admin', 'wp-content', 'wp-includes', 'mu-plugins', 'wp-config'}:
        raise ValueError('reserved project slug')
    return value


def private(path):
    path = Path(path).absolute()
    for part in (path, *path.parents):
        check_path(part)
        if part.name.lower() in ('wp-content', 'public_html', 'htdocs', 'wwwroot') or (part / 'wp-config.php').exists():
            raise ValueError('use a private directory outside the web root')
    return path


def identity(root, template):
    stat = root.stat()
    if not stat.st_ino or not root.is_dir():
        raise ValueError('stable folder identity required')
    return {'version': 1, 'name': slug(root.name), 'kind': 'child' if template else 'plugin',
            'template': template, 'parent': str(root.parent.resolve(strict=True)),
            'device': stat.st_dev, 'directory': stat.st_ino}


def owner_file(root):
    # Sibling metadata belongs to the local operator. The editable project
    # and every review archive deliberately exclude this directory.
    return root.parent / '.fixvibe-studio' / (slug(root.name) + '.json')


def register_owner(root, template, origin='created'):
    record = owner_file(root)
    record.parent.mkdir(mode=0o700, exist_ok=True)
    private(record.parent)
    with os.fdopen(os.open(record, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600),
                   'w', encoding='utf-8') as out:
        json.dump(dict(identity(root, template), origin=origin), out, sort_keys=True)


def assert_owner(root, template):
    record = owner_file(root)
    if not record.is_file():
        raise ValueError('create or import an owned project before review')
    private(record.parent)
    check_path(record)
    if record.stat().st_nlink != 1 or record.stat().st_size > 8192:
        raise ValueError('invalid project record')
    stored = json.loads(record.read_text(encoding='utf-8'))
    if (not isinstance(stored, dict) or stored.pop('origin', None) not in ('created', 'imported')
            or stored != identity(root, template)):
        raise ValueError('project folder or type changed')


def new_project(parent, name):
    project = private(parent) / slug(name)
    if owner_file(project).exists():
        raise FileExistsError('already registered in this workspace')
    project.mkdir(mode=0o700, exist_ok=False)
    return project


def create(parent, name, template=None):
    if template:
        slug(template)
        if template == name:
            raise ValueError('child and parent must differ')
    project = new_project(parent, name)
    (project / 'inc').mkdir(mode=0o700)
    content = "<?php\n"
    if template:
        (project / 'style.css').write_text(
            "/*\nTheme Name: " + name + "\nTemplate: " + template + "\nVersion: 0.1.0\n*/\n",
            encoding='utf-8')
        main = 'functions.php'
    else:
        main = name + '.php'
        content += "/*\nPlugin Name: " + name + "\nVersion: 0.1.0\n*/\n"
    content += "defined('ABSPATH') || exit;\nrequire_once __DIR__ . '/inc/features.php';\n"
    (project / main).write_text(content, encoding='utf-8')
    (project / 'inc/features.php').write_text("<?php\ndefined('ABSPATH') || exit;\n", encoding='utf-8')
    register_owner(project, template)
    return project


def inspect_project(root, php):
    name = slug(root.name)
    files = {}
    seen = set()
    for path in sorted(root.rglob('*')):
        check_path(path)
        if path.name.lower() in {'wp-config.php','wp-admin','wp-includes','wp-content','fixvibe.php','mu-plugins'}:
            raise ValueError('reserved path')
        if path.is_dir():
            continue
        rel = path.relative_to(root).as_posix()
        if (not path.is_file() or path.stat().st_nlink != 1 or rel.lower() in seen
                or not re.fullmatch(r'(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-]+\.(php|css)', rel)):
            raise ValueError('invalid file')
        seen.add(rel.lower())
        data = path.read_bytes()
        data.decode('utf-8')
        if rel.endswith('.php'):
            # Lint exactly the bytes to be archived. Never run the PHP project.
            lint = subprocess.run([str(php), '-n', '-l'], input=data, capture_output=True, timeout=15)
            if lint.returncode:
                raise ValueError('PHP lint failed for ' + rel)
        elif b'<?' in data:
            raise ValueError('invalid stylesheet')
        files[rel] = data
    child = 'style.css' in files and 'functions.php' in files
    plugin = name + '.php' in files
    if child == plugin:
        raise ValueError('expected one project entry point')
    if child:
        parents = re.findall(rb'^[ \t/*#@]*Template:[ \t]*([a-z][a-z0-9-]{1,60})[ \t]*\r?$', files['style.css'][:8192], re.M | re.I)
        if len(parents) != 1 or not re.search(rb'^[ \t/*#@]*Theme Name:[ \t]*\S', files['style.css'][:8192], re.M | re.I):
            raise ValueError('invalid child theme headers')
        template = slug(parents[0].decode('ascii'))
        if template == name:
            raise ValueError('parent and child must differ')
    else:
        if not re.search(rb'^[ \t/*#@]*Plugin Name:[ \t]*\S', files[name+'.php'][:8192], re.M | re.I):
            raise ValueError('missing plugin header')
        template = None
    return template, files


def import_owned(folder, parent, php, *, confirmed=False):
    if confirmed is not True:
        raise ValueError('explicit owner confirmation is required')
    origin = private(folder)
    dest = private(parent)
    if dest.resolve().is_relative_to(origin.resolve()):
        raise ValueError('separate workspace required')
    template, files = inspect_project(origin, php)
    if shutil.disk_usage(dest).free < sum(map(len, files.values())):
        raise ValueError('insufficient workspace capacity')
    project = new_project(dest, origin.name)
    # Only the bytes that passed validation are copied. Source files are
    # never modified, moved, executed or linked to the new workspace.
    for rel, data in files.items():
        target = project / rel
        target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        private(target.parent)
        with target.open('xb') as out:
            out.write(data)
    register_owner(project, template, 'imported')
    return project


def bundle(folder, php, output):
    root = private(folder)
    name = slug(root.name)
    target = Path(output).absolute()
    private(target.parent)
    if target.suffix != '.zip' or target.parent.resolve().is_relative_to(root.resolve()):
        raise ValueError('use a separate review ZIP')
    if not owner_file(root).is_file():
        raise ValueError('unregistered project')
    template, files = inspect_project(root, php)
    assert_owner(root, template)
    with ZipFile(target, 'x', compression=ZIP_DEFLATED) as archive:
        for rel, data in files.items():
            entry = ZipInfo(name + '/' + rel)
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, data, compress_type=ZIP_DEFLATED)
    return sha256(target.read_bytes()).hexdigest()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    start = commands.add_parser('create')
    start.add_argument('parent')
    start.add_argument('name')
    start.add_argument('--child-of')
    owned = commands.add_parser('import-owned', help='copy a private project that you own, outside WordPress')
    owned.add_argument('source')
    owned.add_argument('parent')
    owned.add_argument('php')
    owned.add_argument('--confirm-owner', required=True, action='store_true')
    review = commands.add_parser('bundle')
    review.add_argument('project')
    review.add_argument('php')
    review.add_argument('output')
    args = parser.parse_args()
    if args.command == 'create':
        print(create(args.parent, args.name, args.child_of))
    elif args.command == 'import-owned':
        print(import_owned(args.source, args.parent, args.php, confirmed=args.confirm_owner))
    else:
        print(bundle(args.project, args.php, args.output))

