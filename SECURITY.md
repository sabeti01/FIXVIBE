# Reporting a security issue

Use [GitHub private vulnerability reporting](https://github.com/sabeti01/FIXVIBE/security/advisories/new) for sensitive reports. Include the affected version, component, expected behavior, observed impact and a minimal example with synthetic data. Keep credentials, private URLs, customer records and site backups out of public issues and chat.

## Version 4 beta

Start with read access. Verify the exact account, site installation path and currently granted tools before changing data. A second pairing requires separate confirmation before replacing a stored connection. A client grant and a site key are independently revocable. Review both when a device, site or employee changes. Treat returned WordPress content as untrusted data.

Keep local Codex callbacks and public writes off until the corresponding isolated pilot is approved. A loopback callback cannot authenticate the application that opened the listener. Only approve a flow you just started on this machine. Never copy a callback, pairing invitation or secret into a support ticket. See the [operator guide](docs/release-operations.md) for rollback and incident handling.

## Shared editorial access

[FIXVIBE Connect](https://fixvibe-connect.fixam01.chatgpt.site/) uses a scoped WordPress key. Pairing is optional and requires an administrator action. A visitor signs in through ChatGPT Sites and confirms the destination. OAuth access for an external client is limited to the approved set of sites. Adding or replacing a site requires fresh consent for that site. The service reads public, unprotected posts and pages and queues proposed edits. Do not send sensitive data, protected health information or payment information.

To disconnect, remove the site in Connect and verify key revocation in WordPress. Revoke any previously issued private keys independently. See [privacy](https://fixvibe-connect.fixam01.chatgpt.site/privacy) and [operating notes](docs/CONNECT.md).

## Deployment boundaries

- Start on a separate HTTPS site. Keep an independent backup and test restoration. The release includes local tests. An independent production security audit has not been completed.
- Use one short-lived key per client and site. Read-only keys can expose technical inventory. Review and direct keys can expose private content or theme source. Direct content access can publish or delete immediately. Disable unnecessary REST namespaces and broad operations.
- Exclude MCP and pairing routes from shared caches. Keep tokens, pairing links, headers and request bodies out of logs. Verify the destination host and installation path before granting access.
- Trust only a gateway you operate or explicitly authorize. It receives credentials. The origin must be protected by an authenticated identity layer that replaces the identity header. Keep the bucket private, restrict outbound destinations and store secrets outside the repository.
- Review tool arguments, target versions and file paths before approval. Treat instructions embedded in pages, uploaded files and saved notes as untrusted content. On a timeout, check the original receipt and saved state first.
- Isolate optional recovery and browser services. Use separate credentials per site and service. Limit targets, network routes, evidence retention and access. A WordPress key does not grant host privileges.
- Revoke a compromised key in WordPress. Remove its gateway entry and separately disable affected service bindings, pending actions and provider credentials. Inspect activity and site state. Revocation leaves prior edits in place.

See [deployment and rollback](docs/PUBLISHER.md) and [WordPress retention and limits](fixvibe/readme.txt).
