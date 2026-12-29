"""Create new PHP projects outside WordPress. No deployment or network calls."""
import argparse
from hashlib import sha256
from pathlib import Path
import re
import subprocess
from zipfile import ZipFile, ZIP_DEFLATED

from review_php import check_path


def slug(value):
    if not re.fullmatch(r'[a-z][a-z0-9-]{1,60}', value) or re.fullmatch(r'con|aux|nul|prn|com\d|lpt\d', value):
        raise ValueError('invalid project slug')
    return value


def private(path):
    path = Path(path).absolute()
    for part in (path, *path.parents):
        check_path(part)
        if part.name.lower() in ('wp-content', 'public_html', 'htdocs', 'wwwroot') or (part / 'wp-config.php').exists():
            raise ValueError('use a private directory outside the web root')
    return path


def create(parent, name, template=None):
    project = private(parent) / slug(name)
    if template:
        slug(template)
        if template == name:
            raise ValueError('child and parent must differ')
    project.mkdir(mode=0o700, exist_ok=False)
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
    return project


def bundle(folder, php, output):
    root = private(folder)
    name = slug(root.name)
    target = Path(output).absolute()
    private(target.parent)
    if target.suffix != '.zip' or target.is_relative_to(root):
        raise ValueError('use a separate review ZIP')
    files = {}
    seen = set()
    for path in sorted(root.rglob('*')):
        check_path(path)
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
    if child and not re.search(rb'^Template: [a-z][a-z0-9-]{1,60}\r?$', files['style.css'], re.M):
        raise ValueError('missing parent theme')
    with ZipFile(target, 'x', compression=ZIP_DEFLATED) as archive:
        for rel, data in files.items():
            archive.writestr(name + '/' + rel, data)
    return sha256(target.read_bytes()).hexdigest()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    start = commands.add_parser('create')
    start.add_argument('parent')
    start.add_argument('name')
    start.add_argument('--child-of')
    review = commands.add_parser('bundle')
    review.add_argument('project')
    review.add_argument('php')
    review.add_argument('output')
    args = parser.parse_args()
    if args.command == 'create':
        print(create(args.parent, args.name, args.child_of))
    else:
        print(bundle(args.project, args.php, args.output))

