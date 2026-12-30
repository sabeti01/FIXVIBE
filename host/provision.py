"""Create a new, private site binding. This local command never deploys anything."""
import argparse
import json
import os
from pathlib import Path
import re
import secrets

from providers import require
from studio import private
import wpcli

LABEL = r'[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?'
DOMAIN = rf'{LABEL}(?:\.{LABEL})*\.[a-z]{{2,63}}'
PIN = '9fa301a5a49818abc77f5a0c70656978487cefc53150c1abc3ac2562d733a161'


def write_new(path, text):
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL
    with os.fdopen(os.open(path, flags, 0o600), 'w', encoding='utf-8', newline='\n') as out:
        out.write(text + '\n')


def prepare(folder, *, site, origin, owner_id, root, php, phar, dedicated_cache=False,
            confirm_owner=False):
    require(confirm_owner is True, 'operator_confirmation_required')
    require(type(owner_id) is int and owner_id > 0, 'invalid_owner')
    require(len(site) <= 255 and re.fullmatch(DOMAIN + r'(?:/[a-zA-Z0-9_-][a-zA-Z0-9._-]*)*', site),
            'invalid_site')
    require(len(origin) <= 261 and re.fullmatch('https://' + DOMAIN, origin)
            and origin != 'https://' + site.split('/')[0], 'invalid_provider_origin')
    dest = Path(folder).absolute()
    private(dest.parent)
    require(not dest.exists() and dest.name not in ('.','..') and dest.resolve() == dest,
            'use_new_private_directory')
    allowed = sorted(wpcli.READS | ({wpcli.FLUSH} if dedicated_cache is True else set()))
    entry = {'root': str(root), 'domain': site.split('/')[0], 'allow': allowed,
             'wp_cli': {'enabled': True, 'php': str(php), 'phar': str(phar), 'sha256': PIN,
                        'exclusive_cache': dedicated_cache is True}}
    # Verify both the runtime and the actual WordPress home before creating credentials.
    wpcli.run(entry, site, 'wp_core')
    variable = 'FXV_HOST_' + secrets.token_hex(12).upper()
    token = secrets.token_urlsafe(48)
    record = {'state': str(dest/'state'), 'owners': {
        'operator': {'bearer_env': variable, 'sites': {site: entry}}}}
    binding = {'site': site, 'owner': owner_id, 'origin': origin, 'token': token,
               'tools': ['host_' + op for op in allowed]}
    dest.mkdir(mode=0o700, exist_ok=False)
    (dest/'state').mkdir(mode=0o700)
    write_new(dest/'operator.env', variable + '=' + token)
    write_new(dest/'client.json', json.dumps(binding, sort_keys=True))
    write_new(dest/'settings.json', json.dumps(record, sort_keys=True, indent=2))
    return {'site': site, 'owner': owner_id, 'tools': binding['tools'], 'status': 'prepared_offline'}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder')
    for key in ('site','origin','root','php','phar'):
        parser.add_argument('--' + key, required=True)
    parser.add_argument('--owner-id', type=int, required=True)
    parser.add_argument('--dedicated-cache', action='store_true')
    parser.add_argument('--confirm-owner', required=True, action='store_true')
    print(json.dumps(prepare(**vars(parser.parse_args()))))
