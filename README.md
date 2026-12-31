<div align="center">

# FIXVIBE

**[راهنمای نسخهٔ ۸ و WP-CLI](docs/v8.fa.md) · [گزارش آزمون](docs/v8-tests.fa.md) · [Hosted Connect dashboard](https://fixvibe-connect.fixam01.chatgpt.site/) · [Published releases](https://github.com/sabeti01/FIXVIBE/releases)**

**8.1.0-rc.1** adds a separately provisioned host service with four fixed WP-CLI reads and a reviewed cache flush. See the [host setup](host/README.fa.md). This branch is a staging candidate. Build the matching plugin and gateways from this revision. A site owner can opt into selected reversible changes on the first eligible request. The selection is specific to the site, user and assistant grant. It has no separate timer or edit count. Live authorization and recovery checks still apply. Code publication requires independent review.

[راهنمای امکانات درگاه عمومی](docs/connect-rc5.md) · [جدول نسخهٔ قبلی](docs/connect-tools-rc5.fa.md) · [دامنه و آزمون‌های نامزد ششم](docs/connect-rc6.fa.md)

This is a test release. Both gateway packages share the same version and WordPress ZIP. Private connections stay separate. Public access depends on site permissions, configured services and OAuth consent. Intermittent Cloudflare 403 responses can prevent sign-in or discovery. The Windows launcher is unsigned. Use a staging site and keep a recovery copy.

[Named text projects](docs/project-6.md) · [Recovery](docs/recovery-6.md) · [Test environment](docs/fixtures-6.md)

[6.0 staging guide and release criteria](docs/v6.md) · Start pairing from WordPress, explicitly authorize selected theme files and review the exact batch before publication. Requires a matching gateway. No remote PHP execution endpoint.

**FIXVIBE 8.1.0-rc.1 · Staging only** · [Administrator sessions](docs/v5-sessions.md) · [Setup](docs/quick-start.md) · [Coverage and limitations](docs/v4-coverage.md)

[Previous beta download](https://github.com/sabeti01/FIXVIBE/releases/tag/v5.0.0-beta.1) · [5.1 staging checks](docs/validation-51.md) · [Earlier 5.0 validation](docs/v5-validation.md)

[Private PHP drafts and one review per release](docs/php-drafts-51.md) · [Offline PHP review](docs/php-review.md) · [Tested upgrade procedure](docs/quick-start.md)

The RC3 public gateway uses bounded concurrency for authenticated site calls. Pairing and OAuth controls remain in effect. If a WordPress admin-only save hook raises a submitted draft from R1 to R2, the panel shows the higher risk before a fresh approval. The previous approval cannot be reused. Only a single approval or a temporary draft-only session is available for that review.

In the candidate, an administrator can opt in to plain post draft creation and scoped revision on a single authorized connection until revoked. No product time or count quota applies to this preference. Every change needs live authorization. Other tools keep their own rules. A new stop button pauses FIXVIBE writes and clears saved permissions and sessions.

For the optional temporary session on an HTTPS staging site, review the first eligible change in WordPress and select the tools you trust for this session. A verified change permits up to 20 more reversible changes in 15 minutes under the same authorization. All chats sharing it are covered. The administrator can stop the session immediately. Sensitive changes retain individual review.

The public profile retains the v4 wire protocol. Initial ChatGPT setup requires a compatible account, custom connector creation and OAuth. Run the WordPress preflight before pairing. See [network diagnostics](docs/v4-readiness.md), [optional recovery](host/README.fa.md) and [previous 4.5 results](docs/rc45.md).

نسخهٔ ۷ برای آزمون مستقل است. در نصب تازه مسیر اتصال با انتخاب ChatGPT یا Codex شروع می‌شود. پیش از استفاده از مجوز مستمر، نسخه و قرارداد هر دو سمت را بررسی کنید.

**Free, open-source WordPress MCP connector for AI assistants**

[Download the WordPress plugin · 3.3.0](https://github.com/sabeti01/FIXVIBE/releases/download/v3.3.0/FIXVIBE-3.3.0.zip) · [110 private gateway tools](docs/TOOLS.md) · [Deployment guide](docs/PUBLISHER.md) · [GPL-2.0-or-later](LICENSE)

**افزونهٔ رایگان و متن‌باز اتصال وردپرس به دستیارهای هوش مصنوعی**

[راهنمای کامل فارسی و مثال‌ها](docs/README.fa.md) · [دانلود مستقیم افزونه](https://github.com/sabeti01/FIXVIBE/releases/download/v3.3.0/FIXVIBE-3.3.0.zip) · [نصب درگاه خصوصی](README.fa.md)

</div>

FIXVIBE lets a compatible AI assistant work with your WordPress site through the **Model Context Protocol (MCP)**. Ask it to find a theme rule, prepare a post, update an Elementor heading or inspect a product. In review mode you can inspect the proposed change in WordPress, approve it and read the saved result back.

The beta onboarding panel supports Persian and English. Some advanced settings are in Persian. Your site can serve MCP directly. A private gateway adds multi-site workflows and a smaller tool list for everyday work. Neither connection needs a remote-control session on the site owner's computer.

## Connect your own WordPress site to ChatGPT

**[FIXVIBE Connect](https://fixvibe-connect.fixam01.chatgpt.site/) is the default gateway for new installations.** You do not need a separate server or a FIXVIBE subscription. Sign-in, authorization and access to a compatible ChatGPT plugin installation method are still required. There is no approved public directory listing yet.

1. Install [FIXVIBE-3.3.0.zip](https://github.com/sabeti01/FIXVIBE/releases/download/v3.3.0/FIXVIBE-3.3.0.zip) on your HTTPS WordPress site. Choose the least privileged site profile under **FIXVIBE** and select **اتصال به ChatGPT**. Existing keys retain their original scope. This starts the pairing process without entering the gateway URL or handling a WordPress token.
2. Sign in with the intended ChatGPT account and confirm the exact site. The button never sends a ticket until you start pairing. A previously saved private gateway stays in effect.
3. For the first chat connection, follow the [ChatGPT installation steps](chatgpt/README.md). If your account offers **Add custom MCP server**, use `https://fixvibe-connect.fixam01.chatgpt.site/api/mcp` and **OAuth**. Select the exact installations to authorize. You can restrict each selection to public reading for this grant. After adding or replacing a site, authorize it in the client again.
   If **Add ZIP file** is enabled in ChatGPT, you can also try importing the [ChatGPT package](https://github.com/sabeti01/FIXVIBE/releases/download/v3.3.0/FIXVIBE-ChatGPT-3.3.0.zip). This file is for ChatGPT only. Import availability and remote MCP access are separate permissions. This import has not been validated on another live ChatGPT account.
4. Ask “Which WordPress sites are connected? Check my site's title with site_info.” Verify the returned URL before proposing an edit.

| Shared connector · five tools visible before sign-in | Scope after authorization |
| --- | --- |
| `connection_status` and `site_info` | List authorized sites and verify live access to one site |
| `read_content` | Read published, unprotected posts and pages. Only individual items return plain-text content |
| `change_content` | Propose an edit or a new draft for WordPress review. No automatic publishing |
| `check_approval_status` | Check the outcome of an individual request |

After authentication, refresh the tool list. Use `capabilities` to check a specific site. Writable profiles also expose `approval_status` for looking up a proposal by its original request ID. The default `content` profile retains the original editorial scope. A `read` grant blocks changes. Pair again in WordPress and authorize again in ChatGPT to enable a different profile.

[Central profile guide in Persian](docs/PROFILES.fa.md) · [Connection and recovery](docs/CONNECT.md)

Each account has a separate site registry. The WordPress key lasts 90 days. The OAuth grant covers the approved connections for up to 30 days. Disconnect in the gateway and check revocation in WordPress. Keep confidential data, payment information and sensitive health records out of this service. [Privacy](https://fixvibe-connect.fixam01.chatgpt.site/privacy) · [Terms](https://fixvibe-connect.fixam01.chatgpt.site/terms) · [Support](https://fixvibe-connect.fixam01.chatgpt.site/support)

## What is free?

| Item | Cost and requirements |
| --- | --- |
| WordPress plugin, gateway, recovery and visual QA source | **Free under the GPL.** No FIXVIBE license key, paid feature tier or per-site fee. Install the plugin separately on each site you manage. |
| FIXVIBE Connect | Hosted service with per-site permissions at no FIXVIBE charge, subject to availability, usage limits and ChatGPT eligibility. Max 12 linked sites per account. |
| Direct MCP | Runs on your existing HTTPS WordPress host. No separate relay, FIXVIBE account or AI provider API key inside the plugin. |
| AI assistant | Bring an MCP client and model. Your provider's usage limits, subscription or API charges apply. |
| Private gateway and optional services | You operate the infrastructure, authenticated access, storage and backups. These may cost money. |
| WordPress extensions | Integrations use the compatible plugins already installed on the site. Third-party licenses remain separate. |

## A change you can inspect with a private management key

> Find the CSS that aligns the heading above the article rating stars. Center only the heading. Keep the stars, rating behavior and the rest of the stylesheet intact. Show me the change before applying it.

With management enabled on a paired key, the assistant can do this in four steps.

1. **Find the source.** Verify the site with `site_info`. Use `locate_source` and `read_slice` to find the relevant lines and their digest.
2. **Propose a small edit.** Send `selective_patch` with a unique match and a stable request ID. Open **تأیید تغییرات** in WordPress to inspect the exact replacement. A pending ticket means the change is waiting for review.
3. **Check the result.** After approval, `approval_readback` reads the saved target again. Compare the observed text with the proposed value and check the rendered layout separately.
4. **Undo just that edit.** Keep the change ID. For an eligible patch, `undo_patch` can reverse it within seven days under the same site, key and theme, preserving unrelated edits when the reverse match is unique. If it conflicts, reread the file.

## Advanced workflows with direct MCP and the private gateway

FIXVIBE Connect offers separate `editor`, `seo`, `design`, `shop` and `operations` profiles. Central `full` combines these profiles. WordPress checks site permissions and installed extensions. All changes require local review. Use a private deployment for file access, package administration, staged multi-site changes or independent host recovery. The table below describes the independent connections.

| Job | Examples | What you need |
| --- | --- | --- |
| Editorial work | Find content, draft posts and pages, update selected fields, inspect headings, links and missing image descriptions | Direct MCP or gateway with the relevant key |
| Site inspection | Check the active theme, versions and REST routes. Request just the inventory fields that changed | Basic site information is available directly. Detailed inventory needs management |
| Design and CSS | Search theme source, stage Additional CSS, preview it, manage CSS snippets and request a precise patch | Write-capable key and file permissions. Advanced tools need management |
| Themes and recovery | Clone an active stylesheet directory, edit a draft, check versions, switch themes, restore a supported file | Management and a compatible single-site filesystem. A theme copy excludes the database and parent theme |
| Page builders | Change a Gutenberg text fragment, edit an Elementor element by ID or restore its last saved layout | Management and compatible content or builder |
| Images | Search and upload media, inspect dimensions, create a WebP copy, attach a featured image, search Wikimedia Commons | Advanced tools need management and image support. Check licensing before importing |
| SEO and languages | Edit supported Yoast or Rank Math metadata, connect existing Polylang translations, manage local 301, 302, 307 and 308 redirects or a 410 Gone response | Management and the corresponding integrations |
| WooCommerce | Check stock and price, propose a product change, inspect a limited order summary or add an internal note | Management and WooCommerce |
| Administration | Inspect roles, request an eligible role change, update an installed package, review registered abilities and allowed REST extensions | Explicit permissions and compatible WordPress APIs |
| Reusable site context | Keep approved brand, language and design notes per site, save repeatable workflows | Management for site notes. Never store secrets or customer records |
| Agency maintenance | Check selected sites and stage supported plugin or theme updates, cache flushes and selected maintenance one site at a time | Private gateway, 1–8 explicit sites per batch and separate approvals |
| Independent recovery | Inspect registered host assets, request snapshots, stage an approved plugin package or restore a protected target | Separately deployed [recovery service](host/README.fa.md) with operator authorization |
| Visual checks | Compare a registered article rating component at 390 and 1440 pixels before, after or following rollback | Separately deployed [Playwright service](qa/README.md) with restricted test pages |

For precise content edits, get the source digest from `document_slice` with `input.kind` set to `text`. Use `text_edit` for a unique plain-text fragment or `link_edit` for a unique visible anchor and simple root-relative public paths. Use `media_summary` and `media_edit` for image alt text, title or caption. Verify the saved result after approval.

The [full tool reference](docs/TOOLS.md) lists the purpose and discovery profiles of every gateway tool. Available actions depend on the connection, administrator policy, WordPress capabilities and installed extensions. The command adapter maps selected requests to WordPress APIs. There is no arbitrary shell or automatic hosting access.

## Install on WordPress

Start on a staging copy with independent backups. The plugin declares WordPress 6.4+, PHP 8.0+, HTTPS and access to the REST API. Use a supported PHP version and an administrator account. Network-wide activation is untested.

1. Download **[FIXVIBE-3.3.0.zip](https://github.com/sabeti01/FIXVIBE/releases/download/v3.3.0/FIXVIBE-3.3.0.zip)** from [Releases](https://github.com/sabeti01/FIXVIBE/releases/tag/v3.3.0). This is the WordPress installer. GitHub's automatic source archives are for development.
2. Open **Plugins → Add New Plugin → Upload Plugin**, select the ZIP and activate FIXVIBE.
3. Choose a connection below. Start with read-only access and verify your exact domain before enabling writes.

**Upgrading an existing site?** Resolve pending tickets and back up first. Replace the plugin in place. Deactivation revokes keys and clears pending changes and staged CSS. Upgrade an older gateway alongside the plugin. For the previous OAuth gateway, use a separate deployment and pair again. See [migration guidance](docs/PUBLISHER.md).

### A. Connect Codex or a compatible HTTP MCP client directly

In FIXVIBE, select **کلید برای سایر دستیارها** and choose **فقط خواندن** (read only). Create a separate key per client. Store it privately when shown and copy the exact MCP URL. Use a client that supports HTTP POST and bearer authentication. A subdirectory or plain-permalink installation can have a different URL.

For Codex, put the key in the local environment variable the dashboard suggests. Here is an example using `FIXVIBE_TOKEN`.

```sh
codex mcp add fixvibe --url "https://example.com/wp-json/fixvibe/v1/mcp" --bearer-token-env-var FIXVIBE_TOKEN
```

Restart the client if needed. Run `tools/list` and `site_info` and confirm the site, active theme and key mode. For proposed edits, issue a review key (**نوشتن با تأیید من**). Direct content mode can change publication state immediately. Never paste secrets into chat. Other clients, including compatible Claude configurations, must support the endpoint's authentication and transport.

### B. Run your own private gateway for management

Use this route for advanced management or several independent installations. The operator first configures a trusted HTTPS gateway, private storage, authenticated identity and the client integration. Installing the plugin alone does not provision a public ChatGPT app.

1. Save your trusted gateway origin under **تنظیم درگاه خصوصی FIXVIBE**. Open **اتصال به ChatGPT** and check the destination account and domain before confirming.
2. The single-use pairing ticket lasts ten minutes. Pairing issues a 90-day review key. Enable site management separately in WordPress only when needed.
3. Run `connection_status` to list registered sites. Then call `site_info` or `diagnose` with the exact site ID for a live check. Repeat for each site.

The [operator guide](docs/PUBLISHER.md) covers deployment and service isolation. [راهنمای استقرار فارسی](README.fa.md) covers configuration and migration.

## Private gateway discovery

The private gateway advertises 26 tools in `workflow` by default, 17 in `compact`, 51 in `content`, 54 in `design`, 50 in `operations` and 110 in `full`. These profiles control discovery. The WordPress key and optional service permissions determine which requests can run. For reproducible local measurements, run `npm run benchmark` after building. The benchmark uses simulated WordPress responses and excludes real hosting and model latency.

## If something goes wrong

| Symptom | Next check |
| --- | --- |
| 401 or 403 | Check HTTPS, key scope, expiry and forwarded authorization. Direct calls reject browser Origin headers. Restart an expired pairing in WordPress and verify live access before replacing a working connection. |
| 404 or 405 | Use the exact URL from the panel. Submit JSON-RPC by POST. Opening the endpoint in a browser sends GET. |
| A tool is missing | Refresh discovery, inspect the gateway profile, check the key's management scope and confirm the extension is present. |
| A write timed out | Look up `approval_status` with the original request ID and reread the target before retrying. Reuse that ID only for the identical change. |
| A change is waiting | Review the ticket in WordPress within 24 hours. File changes and managed operations have approval requirements even when quick drafts are enabled. |

## Build and contribute

Use Node.js 22.14 or newer. From a clean checkout run the following commands.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run build
npm test
npm run reference
npm run benchmark
npm run release
```

The build produces the WordPress ZIP, the private gateway and the separate public service under `dist/`. Packaging verifies the benchmarked gateway digest and writes six ZIPs with `SHA256SUMS.txt`. See the [WordPress fixtures](php-tests/README.md), [host tests](host/README.fa.md) and [visual checks](qa/README.md) for additional requirements.

[Report a bug](https://github.com/sabeti01/FIXVIBE/issues) using synthetic data. Report sensitive issues privately as described in [SECURITY.md](SECURITY.md). Review [technical limits and retention](fixvibe/readme.txt) before enabling write access.

Built by **FIXAM**. Independent of WordPress, OpenAI and Anthropic. Distributed under [GPL-2.0-or-later](LICENSE). The Vazirmatn font uses the [SIL Open Font License](fixvibe/font-license.txt).
