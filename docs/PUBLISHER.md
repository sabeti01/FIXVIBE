# Operating FIXVIBE 3.3.0

For hosted pairing with per-site permissions, see [FIXVIBE Connect](../chatgpt/README.md). Also see [the central service notes](CONNECT.md) and [the profile guide](PROFILES.fa.md). The following instructions cover independent deployments with management permissions. Choose the connection path first. A single WordPress installation can serve an MCP client directly. For several installations under one authenticated account, deploy the gateway once and pair each site separately. Both paths work without a running desktop relay. The release includes the software. Operators provide the infrastructure, identity layer and access to their own sites.

| Component | Where it runs | When to install it |
| --- | --- | --- |
| WordPress plugin | Each HTTPS WordPress installation | Always |
| MCP gateway | An authenticated server environment with private R2 storage | For managed pairing, multiple sites and gateway tools |
| Recovery service | A separate restricted process with access to registered assets | For approved host operations, including recovery during a WordPress outage |
| Visual checks | An isolated, network-restricted browser service | For the supported article rating check on a registered test page |

## Prepare a staging installation

Use an independent HTTPS installation with sanitized data. Disable real payments, email, votes and external form submissions. Back up files and data outside WordPress and test a restore to an isolated destination. Record the current versions and the scope of any existing keys.

Install **only** `FIXVIBE-3.3.0.zip` through the WordPress plugin uploader and activate it. The plugin declares WordPress 6.4 or newer and PHP 8.0 or newer. Test the actual PHP, database, cache and firewall combination you plan to use. Configure each installation individually.

Preserve the `Authorization` header and bypass caches for the plugin REST routes under `/wp-json/fixvibe/v1/`, including `mcp`, `pair` and `intent`. Apply equivalent rules for installations using `rest_route`. Exclude authorization headers, pairing codes, request bodies and response bodies from logs and analytics.

## Connect a direct MCP client

1. As a WordPress administrator, open FIXVIBE and create a separate read-only key for the client under **کلید برای سایر دستیارها**. Store the key immediately in the client's secret store. Keep keys out of chat, URLs, source files and command history.
2. Copy the MCP URL from the panel. Configure the client for HTTP JSON-RPC POST with a bearer token. A root installation might use `https://stage.example.org/wp-json/fixvibe/v1/mcp`. Preserve the installation path on subdirectory sites. The plugin rejects browser-origin requests.
3. Call `tools/list` and `site_info`. Verify the site identity, plugin version and key mode. Use the actual advertised tools for this key. For writes, use a separate review key and supply `site_id` and a stable `request_id` in the tool arguments.

The direct path needs no gateway account. Continue below only if you operate the gateway or its optional services.

## Build the gateway

From the repository root, use Node.js 22.14 or newer and the checked-in dependency lockfile.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run build
npm test
```

The build produces `dist/server/index.js`, the matching WordPress ZIP and `dist/manifest.json`. Check the hashes against the intended release. The server bundles the plugin it serves at `/plugin.zip`. Deploy the matching pair. Keep the source tree, service configuration and test fixtures outside the public web root.

Private discovery uses `workflow` (26 tools), `compact` (17), `content` (51), `design` (54), `operations` (50) or `full` (110). The [tool reference](TOOLS.md) lists the supported requests. Hosted FIXVIBE Connect has a separate permission model and uses the separate `dist/central/index.js` build.

## Establish the authentication boundary

**Keep the raw gateway origin inaccessible to the public.** The handler trusts the `oai-authenticated-user-id` header supplied by its hosting layer. It does not authenticate that identity independently. A caller who can supply this header directly can impersonate another account.

Use authenticated Sites hosting or a trusted identity proxy that authenticates every request, removes any caller-supplied copy of that header and inserts a stable, verified account identifier. Block access that bypasses this layer. Configure HTTPS, rate limits, body limits and outbound network restrictions. Allow only approved WordPress and independent service destinations. Block private network and metadata destinations outside the approved routes.

For a new Sites deployment, copy [the example configuration](hosting.example.json) to `.openai/hosting.json` in the deployment project. Supply the authorized project ID and retain the MCP capability. Preserve the existing project's validated configuration on upgrade. Keep environment-specific files outside version control.

| Binding | Operator action |
| --- | --- |
| `BUCKET` | Bind a private R2 bucket per environment. Limit access to the gateway and authorized backup operators. |
| `FXV_SECRET` | Store 32 random bytes encoded as standard Base64 in the service secret manager. Back up the secret separately from the encrypted bucket. |
| `FXV_PROFILE` | Start with `workflow`. Other discovery profiles are `compact`, `content`, `design`, `operations` and `full`. Tool visibility alone grants no permission. |
| `FXV_PAGINATE` | Set to `1` only for clients that follow tool list cursors. Each page contains up to 12 tools. |
| `FXV_AUDIT_READS` | Set to `1` to include additional successful reads in operation metadata. Gateway logging is asynchronous. Keep authoritative receipts at the target. |
| `FXV_SERVICES` | Leave unset or use `[]` until each independent service has its own authorization and deployment. |

Configure storage lifecycle rules for `pages/` after one day, `jobs/` after two days and `audit/` after 30 days. The application allows access to result pages for five minutes and batch jobs for one day. Preserve `wordpress/` until deliberate removal. Its encrypted connection records depend on the original secret and user identity.

Serve `GET /`, `GET /plugin.zip`, `POST /setup` and `POST /mcp` without caching. Preserve same-origin checks for the setup interface, including `Origin` and `X-Fixvibe` with value `setup`. Connect the authenticated MCP client to the gateway's `/mcp` route. A successful handshake or tool listing alone does not establish live WordPress access.

## Pair and prove access

1. In WordPress, set the trusted HTTPS gateway origin in FIXVIBE or via `FIXVIBE_GATEWAY`. Use a bare origin such as `https://gateway.example.org` without a path, port or trailing slash. This service will receive a site key.
2. Select **اتصال به ChatGPT**. Check the destination account, domain and installation path. A request begun in the gateway dashboard can complete automatically when the same origin and path match within ten minutes. Otherwise verify the displayed site before confirming.
3. The pairing ticket is single-use and expires after ten minutes. Pairing issues a 90-day review key. A repeat attempt can verify an existing connection after a 403 without extending its expiry. Start a fresh pairing from WordPress when renewal is required.
4. Read `connection_status` for the registry, then pass the exact returned `site` to `diagnose`, `site_info` and `connector_status`. Verify the live URL, version, mode and access level. Preserve path capitalization. Test a second account to confirm it cannot see the first account's sites.
5. Start with content access. Enable management only on the intended paired key. Review per-tool permissions, including broad REST and ability access. Keep direct creation of new drafts disabled unless specifically needed. Refresh the client's tool list after changing deployments or profiles.

## Verify a change

Use a disposable draft on staging. Supply the exact `site` and a stable UUID as `request_id` for a gateway change. Inspect the proposal and approve it in WordPress. A pending ticket means the change is waiting for review. Read the target back after approval and compare the observed value with the intended result.

If a response is lost, check `approval_status` with the original ID and inspect the target before retrying. Reuse that ID for the same intent. For supported changes, use `approval_readback` to retrieve a fresh target. WordPress receipts last seven days and pending actions expire after 24 hours. Keep WP-Cron working. Test selective undo on a disposable file before relying on it. Maintain separate backups for other operations.

For staged fleet operations, select one to eight distinct registered sites. Start with one site and inspect its receipt before continuing. Only supported package updates, cache flushes and selected maintenance commands are eligible. Cancelling a batch stops future scheduling. Reject existing tickets individually at their destinations.

## Bind optional services

Obtain separate authorization for each owner, installation and service. Store the binding array in the gateway secret manager. The example below is disabled and contains no credentials.

```json
[
  {
    "owner": "<verified account identifier>",
    "site": "stage.example.org/news",
    "type": "host",
    "origin": "https://recovery.example.org",
    "token": "<independent service token>",
    "enabled": false
  }
]
```

Use the full trusted identity for `owner` and the exact installation identifier for `site`. The dashboard's short account code is for human comparison only. Configure a separate entry with `type` set to `qa` for visual checks. Give each service a distinct token and a bare HTTPS origin. Enable each binding only after checking the matching service configuration and authorization.

- **Recovery** — Follow the [host guide](../host/README.fa.md) to limit filesystem targets and provider permissions. The gateway calls `/v1/host`. Start with `host_status` and verify operator approval, backup integrity and an isolated restore. Database recovery targets a separate empty destination. Package installation requires a registered artifact. Monitoring and notifications require their own configuration.
- **Visual checks** — Follow the [QA guide](../qa/README.md) to isolate the browser and restrict network access. The gateway calls `/v1/check` with a registered page ID. The supplied check covers the article rating widget at widths of 390 and 1440 pixels. Collect and inspect private evidence for `before`, `after` and `rollback`. Offline tests alone cannot establish browser behavior.

## Upgrade, roll back and disconnect

Pause writes and resolve existing proposals before upgrading from 2.2.1 or 3.0. Older requests can lack the identifiers and scope required by 3.1. Save compatible plugin and gateway builds, service settings, storage backups and an independent site backup. Update the WordPress plugin in place. **Deactivation revokes keys and clears pending work and staged CSS.**

Preserve the bucket binding, identity mapping and original encryption secret during a compatible upgrade. For a new storage model or secret rotation, provision a separate environment, pair again, verify access and retire old permissions. There is no automatic secret migration. Repeat the staging checks on one authorized site before expanding the rollout.

If checks fail, pause writes, reconcile outstanding operations and restore compatible versions of both components and their configuration. Inspect changed site data separately. Software rollback leaves published content and file edits in place.

For complete offboarding, revoke the WordPress key, remove the gateway registration and disable any host and QA bindings. Revoke their credentials at the services, resolve pending jobs, and apply the agreed retention policy to backups, logs and evidence.
