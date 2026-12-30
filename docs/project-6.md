# Named PHP text projects

The optional offline studio handles two additional project types, child themes and custom plugins. A local owner creates a project or explicitly imports a private source copy with `studio.py import-owned`. The workspace parent and its sibling `.fixvibe-studio` registry must be writable only by that account. The registry identifies the project directory and parent theme. It does not authenticate a remote person. An unregistered directory, changed project type or swapped folder cannot be packaged through the normal workflow. An unchanged reviewed source produces the same ZIP bytes in the same environment. No studio command uploads or activates the package. See [the owner workflow](v6.md) for examples.

The table below covers WordPress text drafts. The offline studio does not add plugin access to an existing OAuth grant.

Use full reviewed access in WordPress only when needed. In the assistant's OAuth form enable request tracking, the three PHP draft tools and the two project tools. The basic connection never adds project tools. The owner reviews the exact names separately in WordPress. A project belongs to a single installation, user, key, permission epoch and OAuth grant. A project is text in a non-autoloaded WordPress option. Its contents are sensitive, including copies in database backups.

| Operation | Private reviewed workspace | Central project | Effect and check |
|---|---|---|---|
| Read | draft_read | php_draft_slice | Approved file text, UTF-8 byte pages and current hash. T60 and T61 |
| Unique replacement | draft_edit | php_project_batch edit | A single exact match and file hash. T61 |
| Replace text | draft_write | php_project_batch write | File hash and project revision. T61 |
| Create | draft_write with new | write with new at an approved fxv-*.php name | Existing directory only. T61 |
| Rename | draft_batch rename | rename from approved removal to approved creation | Both names required. T61 |
| Delete | draft_delete | delete with file hash | Explicit removal permission. No index.php or functions.php removal in the central project. T61 |
| Batch | draft_batch | php_project_batch | Each request has one ID and one commit. No live writes. T61 and php-overlay.php |
| Diff | WordPress panel | WordPress panel | Full before and after, bounded line comparison and syntax check. Review locally |
| Interactive preview | Isolated host required | Isolated host required | Unavailable by default. Local test fixtures do not certify customer code |
| Publish | Local admin review | Local admin review | Exact digest, inactive clone, fresh health probes. T60 and T61 |
| Restore | Local admin | Local admin | Verifies the active clone and recovery point. T61 and recovery-6.md |

Both paths require an HTTPS site and an authorized WordPress administrator with theme editing, installation, switching and deletion capabilities. The project requires the current public contract, matching OAuth scopes and a valid site grant. Legacy v5 and earlier v6 contracts cannot authorize the two new tools. Do not select files containing secrets. Automatic checks cannot detect every secret.

A single project may change 32 files, up to 2 MiB per file and 8 MiB total, subject to transport and storage capacity. A batch accepts 32 operations. Large changes need smaller unique patches. The API does not provide unlimited storage. There is no separate commercial counter or edit timer. The site grant and OAuth must stay valid. A lost response must be reconciled by operation_status with original_id set to the request ID before a retry. Revoking the grant can remove drafts. Preserve an owner-controlled source copy. Successful project publication ends that project because the active theme has changed.

The new workflow covers named files of the active theme. A general plugin editor, isolated preview service, independent hosting recovery and unlimited live PHP execution are outside this candidate.

## Update verification

The Update URI belongs to the public gateway. Discovery is off until a trusted operator provisions FIXVIBE_UPDATE_PUBLIC_KEY with a verified base64 Ed25519 public key independently of the feed. Production uses the stable channel. Only test installations may set FIXVIBE_UPDATE_CHANNEL to rc. The gateway must serve the signed manifest and ZIP directly on the same origin. The operator must test key rotation and reconciliation of newer content before opening the feed. No signing key or trusted production feed ships here. See [WordPress update discovery](https://developer.wordpress.org/reference/hooks/update_plugins_hostname/), [pre-download checks](https://developer.wordpress.org/reference/hooks/upgrader_pre_download/) and [PHP verification](https://www.php.net/manual/en/function.sodium-crypto-sign-verify-detached.php).
