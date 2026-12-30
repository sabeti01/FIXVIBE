"""Fixed WP-CLI operations for a dedicated site account. No command parser."""
import json
import os
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory, TemporaryFile

from providers import digest, require, Refused

READS = frozenset({'wp_core', 'wp_plugins', 'wp_themes', 'wp_counts'})
FLUSH = 'wp_cache_flush'
# These argument vectors are local program constants. The request supplies
# only the operation name. Never pass model input as a program or argument.
_LIST = ('list', '--fields=name,status,version', '--skip-update-check', '--format=json')
_COMMANDS = {
    'wp_core': ('core', 'version'),
    'wp_plugins': ('plugin', *_LIST),
    'wp_themes': ('theme', *_LIST),
    'wp_counts': ('post', 'list', '--post_type=post', '--post_status=publish', '--format=count'),
    FLUSH: ('cache', 'flush', '--quiet'),
}
MAX_OUTPUT = 262144


def _path(raw, folder=False):
    require(isinstance(raw, str) and raw, 'wp_cli_path_required')
    p = Path(raw)
    require(p.is_absolute() and p.resolve(strict=True) == p and not p.is_symlink(),
            'wp_cli_untrusted_path')
    require(p.is_dir() if folder else p.is_file(), 'wp_cli_unavailable')
    return p


def preflight(site, operation):
    require(operation in _COMMANDS, 'unsupported_operation')
    cfg = site.get('wp_cli')
    require(isinstance(cfg, dict) and cfg.get('enabled') is True, 'wp_cli_disabled')
    require(set(cfg) <= {'enabled', 'php', 'phar', 'sha256', 'exclusive_cache'}, 'wp_cli_bad_config')
    require(os.name == 'nt' or os.geteuid() != 0, 'wp_cli_unprivileged_account_required')
    root = _path(site.get('root'), True)
    php, phar = _path(cfg.get('php')), _path(cfg.get('phar'))
    for binary in (php, phar):
        require(not binary.is_relative_to(root) and binary.stat().st_nlink == 1, 'wp_cli_untrusted_path')
    require(re.fullmatch(r'php(?:[0-9]+(?:\.[0-9]+)?)?(?:\.exe)?', php.name, re.I)
            and phar.suffix.lower() == '.phar' and os.access(php, os.X_OK), 'wp_cli_invalid_runtime')
    require(0 < phar.stat().st_size <= 32*1024*1024 and cfg.get('sha256') == digest(phar.read_bytes()),
            'wp_cli_integrity')
    for rel in ('wp-config.php', 'wp-includes/version.php', 'wp-load.php'):
        _path(str(root / rel))
    if operation == FLUSH:
        require(cfg.get('exclusive_cache') is True, 'wp_cli_exclusive_cache_required')
    return root, php, phar


def _invoke(runtime, command):
    root, php, phar = runtime
    with TemporaryDirectory(prefix='fxv-wp-') as tmp, TemporaryFile() as output:
        config = Path(tmp)/'cli.yml'
        config.write_text('{}\n', encoding='utf-8')
        # Never pass runner tokens or operator environment variables to WP.
        env = {key: val for key, val in os.environ.items() if key.upper() in {'WINDIR','SYSTEMROOT'}}
        env.update(HOME=tmp, USERPROFILE=tmp, TEMP=tmp, TMP=tmp, TMPDIR=tmp,
                   WP_CLI_CONFIG_PATH=str(config), WP_CLI_CACHE_DIR=tmp, WP_CLI_DISABLE_AUTO_CHECK_UPDATE='1',
                   PATH=str(php.parent)+os.pathsep+os.defpath)
        argv = [str(php), str(phar), '--path='+str(root), '--skip-packages',
                '--skip-plugins', '--skip-themes', '--no-color', *command]
        try:
            completed = subprocess.run(argv, shell=False, stdin=subprocess.DEVNULL, stdout=output,
                                       stderr=subprocess.DEVNULL, env=env, cwd=tmp, timeout=6,
                                       creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        except subprocess.TimeoutExpired:
            raise Refused('wp_cli_timeout') from None
        require(completed.returncode == 0, 'wp_cli_command_failed')
        output.seek(0)
        data = output.read(MAX_OUTPUT+1)
        require(len(data) <= MAX_OUTPUT, 'wp_cli_output_too_large')
        try:
            return data.decode('utf-8').strip()
        except UnicodeDecodeError:
            raise Refused('wp_cli_invalid_output') from None


def _project(op, raw):
    if op == FLUSH:
        require(not raw, 'wp_cli_unexpected_output')
        return {'object_cache_flushed': True}
    if op == 'wp_core':
        require(re.fullmatch(r'\d{1,3}\.\d{1,3}(?:\.\d{1,3})?(?:[-.][A-Za-z0-9.-]{1,40})?', raw),
                'wp_cli_invalid_version')
        return {'version': raw}
    if op == 'wp_counts':
        require(re.fullmatch(r'[0-9]{1,12}', raw), 'wp_cli_invalid_count')
        return {'published_posts': int(raw)}
    try:
        rows = json.loads(raw)
    except ValueError:
        raise Refused('wp_cli_invalid_output') from None
    require(isinstance(rows, list), 'wp_cli_invalid_output')
    items = []
    for row in rows[:60]:
        require(isinstance(row, dict) and set(row) == {'name','status','version'}, 'wp_cli_invalid_row')
        require(all(isinstance(value, str) and re.fullmatch(r'[A-Za-z0-9_. +:-]{0,112}', value)
                    for value in row.values()), 'wp_cli_invalid_row')
        require(row['name'] and row['status'] in {'active','active-network','inactive','must-use',
                'dropin','parent','enabled','disabled'}, 'wp_cli_invalid_row')
        items.append({key: row[key] for key in ('name','status','version')})
    return {'items': items, 'total': len(rows), 'truncated': len(rows)>len(items)}


def run(site, name, operation):
    runtime = preflight(site, operation)
    require(isinstance(name, str) and re.fullmatch(r'[a-z0-9.-]+(?:/[a-zA-Z0-9._-]+)*', name)
            and site.get('domain') == name.partition('/')[0], 'wp_cli_site_mismatch')
    home = _invoke(runtime, ('option','get','home'))
    require(home in ('https://'+name, 'https://'+name+'/'), 'wp_cli_site_mismatch')
    return _project(operation, _invoke(runtime, _COMMANDS[operation]))
