# FIXVIBE — WordPress MCP Server & AI Content Management Plugin

[راهنمای فارسی](docs/README.fa.md) · [Download the WordPress ZIP](https://github.com/sabeti01/FIXVIBE/releases/download/v2.1.0-beta.1/FIXVIBE-WordPress-2.1.0-beta.1.zip) · [Publisher guide](docs/PUBLISHER.md) · [Security](SECURITY.md)

FIXVIBE is a self-hosted **WordPress MCP plugin** by FIXAM. It gives compatible AI assistants a way to inspect WordPress content, prepare posts and pages, search the media library and propose changes for an administrator to approve. The dashboard is in Persian with right-to-left layout.

> **2.1.0-beta.1** · Direct MCP is available for testing over HTTPS. The public ChatGPT connector is not live. The WordPress ZIP has its ChatGPT button disabled until a publisher supplies a deployed gateway and a valid ChatGPT listing. Installing this ZIP alone will not connect a ChatGPT Plus account.

## Choose a connection

| Client | Setup | Status |
| --- | --- | --- |
| Codex or a compatible HTTP MCP client | WordPress endpoint and a bearer key | Direct protocol tested locally |
| Claude web | Custom connector with a fixed request header where available | Live account test pending |
| ChatGPT in Chrome | Public plugin, OAuth and a WordPress administrator account | Gateway beta tested locally with simulated sites. Public review and live connection pending |

Direct mode runs on the existing WordPress host. It requires no separate FIXVIBE subscription or OpenAI API key. Your AI provider's plan, site permissions and hosting limits still apply. The optional publisher gateway runs on Cloudflare Workers and KV and can incur usage fees.

## Install the WordPress plugin

Use a staging site first. You need WordPress 6.4 or newer, PHP 8.0 or newer, HTTPS, WordPress REST API access and permission to install plugins. Use a currently supported PHP release. Multisite network activation has not been tested.

1. Download the **FIXVIBE-WordPress** asset from [Releases](https://github.com/sabeti01/FIXVIBE/releases). GitHub's automatic source archive also contains the gateway and developer files.
2. In WordPress, open **Plugins → Add New Plugin → Upload Plugin**, select the ZIP and activate FIXVIBE.
3. Open **FIXVIBE → کلید برای سایر دستیارها**. Name the client, select **فقط خواندن** (read only), choose an expiry and create the key.
4. Save the key in a password manager immediately. Copy the exact MCP URL displayed by WordPress. It may use a query string when pretty permalinks are off.
5. Connect a compatible client. Ask it to run `site_info` and check that the returned domain and active theme match your site.

### Connect Codex to WordPress

Store the key in a local environment variable named `FIXVIBE_TOKEN` on a trusted device. Replace the sample endpoint with the URL shown in the dashboard.

```sh
codex mcp add fixvibe --url "https://example.com/wp-json/fixvibe/v1/mcp" --bearer-token-env-var FIXVIBE_TOKEN
```

Restart the client after setting the variable. Use a separate server name and environment variable per site. The WordPress dashboard also generates a site-specific command.

### Connect Claude web

In [Claude Connectors](https://claude.ai/settings/connectors), add a custom connector and enter the MCP URL. If the interface offers fixed request headers, select **No sign in** for OAuth and set **X-Fixvibe-Key** to the raw key. Authentication is still required. Never paste the key into a conversation. See [Claude’s connector instructions](https://support.claude.com/en/articles/11176164-use-connectors-to-extend-claude-s-capabilities).

## What can the assistant do?

The direct server defines up to 25 tools. The key mode, WordPress capabilities and installed APIs determine which tools work.

| Workflow | Tools |
| --- | --- |
| Inspect the site and content | `site_info`, `content_types`, `get_page_html`, `audit_page`, `rest_api` |
| Manage media | `search_images`, `upload_media` |
| Inspect or request registered WordPress abilities | `discover_abilities`, `get_ability_info`, `run_ability` |
| Review and reuse workflows | `check_approval_status`, `load_skill`, `save_skill` |
| Inspect the active theme | `list_files`, `read_file`, `search_files`, `get_file_outline` |
| Propose CSS or JavaScript changes | `write_file`, `edit_file`, `delete_file` |
| Stage Additional CSS | `create_draft_theme`, `get_preview_url`, `publish_draft_theme`, `delete_draft_theme` |
| Run six read-only WordPress queries | `run_wp_cli` |

The audit examines saved content. It does not measure live Core Web Vitals. Theme drafts cover Additional CSS only. The command tool uses native WordPress APIs and does not provide shell access. [Technical limits and data retention](fixvibe/readme.txt).

### Example editorial workflow

> Check the connected site's domain. Find the published page titled “Services” and report headings and missing image alt attributes. Do not edit the page.

> Prepare a new draft explaining our services. Submit it for review, give me the ticket and wait for approval.

For the second request, create a **review** key. Open **FIXVIBE → تأیید تغییرات** and inspect the exact arguments before approving. Ask the assistant to check the ticket and reread the saved draft. A pending ticket does not mean WordPress has changed.

## ChatGPT OAuth gateway for publishers

The optional gateway exposes seven scoped tools for connection status, site information, reading content, proposing post or page changes, checking approvals, inspecting a page and searching images. It does not expose theme file editing. The intended browser flow transfers a short-lived pairing ticket automatically. ChatGPT may still require sign-in, installation and consent.

```mermaid
flowchart LR
  A[WordPress admin] -->|Start pairing| B[FIXVIBE gateway]
  B -->|Open listing| C[ChatGPT]
  C -->|OAuth with PKCE| B
  B -->|HTTPS MCP| D[WordPress plugin]
  D -->|Review requested changes| A
```

Developers can run the gateway tests with Node.js 24.

```sh
npm ci
npm test
```

Tests use Miniflare and simulated WordPress origins. A rejected replay produces an expected invalid_grant message. See the [deployment checklist](docs/PUBLISHER.md) and [OpenAI review requirements](https://developers.openai.com/plugins/deploy/app-review). This project is independent of OpenAI, Anthropic and WordPress.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| 401 or 403 | Key expiry, HTTPS, the authorization header, security plugins and key permissions. Direct MCP rejects browser Origin headers. |
| 404 or 405 | Use the dashboard URL. MCP calls use POST. Opening the endpoint in a browser sends GET. |
| Changes still pending | Check the WordPress approval queue and the 24-hour review window. |
| ChatGPT button disabled | The standalone beta has no configured public gateway. A new key cannot enable it. |

Report reproducible bugs in [Issues](https://github.com/sabeti01/FIXVIBE/issues) without credentials, private URLs or customer content. Follow [SECURITY.md](SECURITY.md) for sensitive reports.

## License

FIXVIBE is distributed under [GPL-2.0-or-later](LICENSE). The bundled Vazirmatn font uses the [SIL Open Font License](fixvibe/font-license.txt).
