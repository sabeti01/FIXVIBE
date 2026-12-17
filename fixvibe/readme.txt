=== FIXVIBE ===
Version: 2.1.0-beta.1
Requires at least: 6.4
Requires PHP: 8.0
License: GPL-2.0-or-later
License URI: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html

Direct, stateless HTTP MCP endpoint for a single HTTPS WordPress installation.
Install on each site individually. Open FIXVIBE in wp-admin as an administrator.
Start with a read-only key. Use a separate key per client. Keep bearer tokens private.
Use the MCP URL in the admin screen and Authorization: Bearer <key> from a desktop client without an Origin header.
Claude web: use No sign in plus a fixed X-Fixvibe-Key request header containing the raw key. Never send keys in chat. Public ChatGPT pairing requires the separately deployed and approved gateway. Beta only. Pairing expires after ten minutes. The ChatGPT button is disabled in this standalone beta. POST JSON-RPC only. Direct mode has no hosted relay, OAuth flow or built-in model.
Support depends on WordPress REST, HTTPS, PHP and host configuration. Network activation is untested.

Read keys expose public content, technical inventory, ability metadata and user counts.
Review and direct keys can also read private content and theme source, potentially including sensitive code.
Review mode queues writes for up to 24 hours. Inspect all arguments before approval.
Direct mode allows publishing and deletion, including content containing scripts where permitted by the key owner's capabilities.
Theme CSS/JS writes, CSS publication, skill saving and ability execution always require approval.
Only approve trusted code. Back up the website independently. Protect database backups and exclude REST routes from caching.
The file editor requires direct filesystem access and edit_themes. It only targets the current stylesheet directory.
Read limit 2 MiB per file. Search returns up to 100 matches in files under 1 MiB. Approval payload limit 2,000,000 bytes including base64.
Draft theme tools stage Additional CSS only. One draft per site. Appearance depends on theme support.
The CLI tool maps six read-only commands to native APIs. It does not invoke a shell.
Core content REST routes and compatible public custom post types only. No general plugin REST passthrough.
Images come from the site library. No hosted image search, PHP execution, full theme cloning, remote browser or central fleet dashboard.
Abilities require the host WordPress Abilities API and applicable permissions.

Data stored in site options: hashed credentials, last 100 activity records, pending requests and results until scheduled cleanup, saved workflows, staged CSS and last five theme file backups. Scheduling depends on WP-Cron.
Deactivation revokes keys and clears pending jobs and staged CSS. Uninstallation clears remaining plugin data on this site.
Published edits, uploaded media and theme file changes remain in place.
Vazirmatn Arabic subset via Fontsource, SIL OFL. See font-license.txt.



