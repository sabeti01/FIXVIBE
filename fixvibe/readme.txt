=== FIXVIBE ===
Version: 4.0.0-alpha.1
Requires at least: 6.4
Requires PHP: 8.0
License: GPL-2.0-or-later
License URI: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html

Experimental public v4 profile. Requires a matching central service version and a new OAuth grant. Existing keys do not gain permissions. Local review requires an authenticated WordPress administrator. Only draft creation is eligible for a time-limited direct opt-in. Package changes remain unavailable without an independent recovery adapter. Test on a disposable site before deployment. See docs/V4.fa.md in the source package.

Direct, stateless HTTP MCP endpoint for a single HTTPS WordPress installation.
Install on each site individually. Open FIXVIBE in wp-admin as an administrator.
The optional Connect button defaults to https://fixvibe-connect.fixam01.chatgpt.site and sends a one-time ticket only when you initiate a connection. Confirm your WordPress site and your own account. The hosted gateway receives a limited key valid for 90 days. It can read public posts/pages and propose edits for administrator approval. Revoke in the dashboard. See https://fixvibe-connect.fixam01.chatgpt.site/privacy and https://fixvibe-connect.fixam01.chatgpt.site/terms before connecting. Do not send sensitive or patient information. Use in ChatGPT also requires an eligible MCP installation or an approved listing. No FIXVIBE hosting fee for this path.
Existing private gateway settings remain in force. Set FIXVIBE_GATEWAY or the dashboard to a trusted HTTPS origin for independent management. Save an empty origin to disable new cloud connections. Direct MCP is independent.
Start with a read-only key. Use a separate key per client. Keep bearer tokens private.
Use the MCP URL in the admin screen and Authorization: Bearer <key> from a desktop client without an Origin header.
Clients supporting fixed request headers can use X-Fixvibe-Key. Never send keys in chat. FIXVIBE is free and open source. Hosting, AI services and private gateway infrastructure are separate. Pairing expires in ten minutes. Paired review keys expire after 90 days. Revoke old keys in WordPress. POST JSON-RPC only. Direct mode has no hosted relay, OAuth flow or built-in model.
Support depends on WordPress REST, HTTPS, PHP and host configuration. Network activation is untested.

Read keys expose public content, technical inventory, ability metadata and user counts.
Review and direct keys can also read private content and theme source, potentially including sensitive code.
Review mode queues writes for up to 24 hours. Inspect all arguments before approval.
Direct mode allows publishing and deletion, including content containing scripts where permitted by the key owner's capabilities.
Cloud management is opt-in per paired key. Update in place and enable it in the keys tab. Existing paired keys remain content-only until enabled. New drafts may be created directly after separate opt-in. Other management writes require local approval. Theme file writes, CSS publication, skill saving and ability execution always require approval.
Only approve trusted code. Back up the website independently. Protect database backups and exclude REST routes from caching.
The file editor requires direct filesystem access and edit_themes. It targets either the active stylesheet or a draft created by this key.
Read limit 2 MiB per file. Search returns up to 100 matches in files under 1 MiB. Approval payload limit 2,000,000 bytes including base64.
Legacy draft tools stage Additional CSS. clone_theme copies one stylesheet tree up to 512 MiB and 20,000 files. Parents and database content are not cloned. publish_theme activates the copy. restore_theme reactivates the unchanged original. The copy is a separate installed theme, not a private storage location. No symlinks. Use staging first.
The CLI tool maps six basic and ten management read commands to native APIs. It does not invoke a shell.
Selected core REST routes plus administrator-selected plugin namespaces. Enable only trusted APIs.
Online searches send queries to Wikimedia Commons. Check image attribution before use. Elementor support requires an active compatible Elementor plugin. The last layout backup is stored as protected post meta. Managed snippets are CSS only. Package operations depend on the host filesystem and WordPress update access.
Abilities require the host WordPress Abilities API and applicable permissions.

Supply request_id and site_id for every write, inside direct MCP arguments or at params level. Use the same ID only on a retry of the same intent. The site ID must match the hostname and optional installation subpath. Older gateways that omit these fields can still read but cannot submit changes. Receipts expire after seven days. An uncertain or in-progress outcome must be reconciled in WordPress before a new operation. If processing is interrupted, the global mutation lock fails closed. Inspect the active request and verify no worker remains before clearing fxv_mutation_lock through authorized maintenance. Never retry a write with a different ID just because its response timed out.
Selective edits require a unique nonempty text anchor, its digest and a unique reverse match. The patch can merge unrelated changes still preserving that anchor. Undo is valid for seven days with the same site, key and theme. Verify visual behavior separately. Theme PHP syntax checks require the tokenizer extension and core editor permission. Optional FIXVIBE_PLUGIN_ALLOWLIST contains comma-separated plugin directory names. Plugin editing is disabled by default and restricted to non-PHP text. Never include a plugin containing sensitive credentials.
Additional tools depend on WooCommerce, Yoast, Rank Math, Polylang and image editor availability. Redirects use local temporary 302 paths without query strings. Only independent notes are stored in the site memory. Do not store credentials or personal data in notes.
Data stored in site options: hashed credentials, last 100 activity records, pending requests and results until scheduled cleanup, short-lived receipts, restore records, notes, redirects, saved workflows, staged CSS and last five theme file backups. Scheduling depends on WP-Cron.
Deactivation revokes keys and clears pending jobs and staged CSS. Uninstallation clears remaining plugin data on this site.
Published edits, uploaded media and theme file changes remain in place.
Vazirmatn Arabic subset via Fontsource, SIL OFL. See font-license.txt.
