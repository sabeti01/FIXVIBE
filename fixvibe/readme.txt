=== FIXVIBE ===
Tags: ai, mcp, wordpress, editor, automation
Requires at least: 6.4
Tested up to: 7.2
Requires PHP: 8.0
Stable tag: 6.0.0-rc.5
License: GPL-2.0-or-later
License URI: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html

Connect a WordPress site to an eligible AI client. Choose what it can read and review supported changes in WordPress.

== Description ==

Release candidate for isolated staging. A compatible gateway supporting the public v4 profile is required for public management. Existing permissions are preserved. No public listing or universal account availability is implied.

Administrators may separately opt into plain post draft creation and scoped revision until revoked. This selection survives WordPress logout and has no usage quota or idle deadline. Every request needs valid site access, a live OAuth grant, and rollback capacity. Stop all changes in the FIXVIBE panel to pause writes and clear saved selections, temporary sessions and editor trust. Resuming does not recreate them.

On single-site HTTPS installations, the approving administrator can select eligible tools when reviewing the first change. A verified change opens a session for up to 15 minutes and 20 further reversible changes. All conversations sharing the same authorization are covered. End the session in FIXVIBE or log out of the approving WordPress session. High-risk changes still require individual review.

= External services =

Choosing the hosted connection contacts [FIXVIBE Connect](https://fixvibe-connect.fixam01.chatgpt.site/) for service checks and pairing. A health check sends a server request. Pairing shares your site address, a temporary code, a scoped credential and capability data with the gateway. Once authorized, requested site data and operation results pass through the gateway to the connected client. WordPress may check current authorization with the gateway before applying a change. The service keeps account and site registrations, encrypted credentials, consent and operation metadata. Paired keys last up to 90 days. Revoke the grant in Connect and revoke the key in WordPress when disconnecting. A private gateway has its own operator and data policy.
[Privacy](https://fixvibe-connect.fixam01.chatgpt.site/privacy) | [Terms](https://fixvibe-connect.fixam01.chatgpt.site/terms)

If you connect ChatGPT or Codex, OpenAI processes prompts and responses under the terms for your account. [OpenAI privacy](https://openai.com/policies/privacy-policy/) | [Terms](https://openai.com/policies/terms-of-use/). The optional image search sends queries and download requests to Wikimedia Commons. [Wikimedia privacy](https://foundation.wikimedia.org/wiki/Policy:Privacy_policy) | [Terms](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use). Check each image license. Optional self-hosted services require separate setup. Avoid sending credentials, health records and private customer data.

== Installation ==

1. Back up your staging installation and check HTTPS and REST access.
2. Upload the WordPress ZIP under Plugins, activate it, and open FIXVIBE as an administrator.
3. Choose site access. Start with read-only. For supported v4 management, review the offered tools and explicitly authorize them.
4. Choose ChatGPT or Codex. Sign in, verify the site and review the client's permissions. Installation or workspace approval may be required.
5. In your client run connection_status with verify=true, then confirm the live site identity before editing. A saved key alone does not establish a working connection.

== Frequently Asked Questions ==

= How do I use my own gateway or another MCP client? =

Existing private gateway settings remain in force. Set FIXVIBE_GATEWAY or the dashboard to a trusted HTTPS origin for independent management. Save an empty origin to disable new cloud connections. Direct MCP is independent.
Start with a read-only key. Use a separate key per client. Keep bearer tokens private.
Use the MCP URL in the admin screen and Authorization: Bearer <key> from a desktop client without an Origin header.
Clients supporting fixed request headers can use X-Fixvibe-Key. Never send keys in chat. FIXVIBE is free and open source. Hosting, AI services and private gateway infrastructure are separate. Pairing expires in ten minutes. Paired review keys expire after 90 days. Revoke old keys in WordPress. POST JSON-RPC only. Direct mode has no hosted relay, OAuth flow or built-in model.
Support depends on WordPress REST, HTTPS, PHP and host configuration. Network activation is untested.

Direct MCP read keys expose public content, technical inventory, ability metadata and user counts.
Review and direct keys can also read private content and theme source, potentially including sensitive code.
Review mode queues writes for up to 24 hours. Inspect all arguments before approval.
Direct MCP mode allows publishing and deletion, including content containing scripts where permitted by the key owner's capabilities.
Private gateway management is opt-in per paired key. Update in place and enable it in the keys tab. Existing paired keys remain content-only until enabled. New drafts may be created directly after separate opt-in. Other management writes require local approval. Theme file writes, CSS publication, skill saving and ability execution always require approval.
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

== Changelog ==

= 5.1.0-rc.1 =

* Private PHP text drafts for existing theme files. One administrator review per release. Staging only.

= 5.0.0-rc.3 =

* Add connection diagnostics and client setup guidance. Review permissions before pairing.

= 4.0.0-beta.3 =

* Added bilingual onboarding, permission selection, protected handoff to compatible gateways and existing connection checks.
* Added scoped live verification and an optional Codex OAuth client flow.

== Upgrade Notice ==

= 5.1.0-rc.1 =

No automatic grants. Publication switches to a copy of the active theme. Test on a disposable copy first.

= 5.0.0-rc.3 =

Opt-in administrative sessions. Test on a copy and retain a backup.

= 4.0.0-beta.3 =

Test on an isolated copy. Update in place to preserve keys. Deactivation revokes access. Back up the database and plugin before upgrading.
