# Security policy

FIXVIBE is beta software. Test with a staging site and disposable credentials. No independent audit has been completed.

Use [private vulnerability reporting](https://github.com/sabeti01/FIXVIBE/security/advisories/new) for security issues. Include the affected version, prerequisites, impact and a minimal reproduction using synthetic data. Never include a real token, customer record, WordPress password or database backup.

## Deployment checklist

- Keep TLS enabled. Exclude MCP and OAuth responses from shared caches. Keep request bodies and authorization headers out of logs.
- Create one short-lived key per client. Start read-only. Read keys expose site inventory. Review and direct keys can expose private content and theme source.
- Treat generated edits, imported content and JavaScript as untrusted. Check domain, file path, permissions and the exact proposed change before approving.
- Keep independent backups. Revoking a key prevents future use but does not roll back prior operations. Revoke exposed keys immediately and review WordPress activity.
- Publishers must verify the live OAuth flow, recipient domain, revocation and tenant isolation before distributing a configured build. Never distribute deployment secrets or a development listing URL.
