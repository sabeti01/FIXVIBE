# FIXVIBE 8.1.0-rc.1 operator guide

Start with [the host setup and compatibility guide](v8.fa.md), [the owner workflow](v7.fa.md) and [the v6 compatibility checklist](v6.md). Validate the gateway on isolated storage before pairing. Confirm the contract digest on both ends. Test the effective capability report, then revoke and repeat. PHP text projects retain their own review. Legacy authorizations cannot acquire them. Private PHP text drafts retain [separate scope, review and recovery](php-drafts-51.md).

## Release status

This guide covers a staging candidate. Verify the deployed gateway version, digest and actual rollout settings independently before testing. A staging origin must use a separate registered issuer, client and audience, isolated accounts and storage, and a matching test plugin build. The standard ZIP pins the public origin. Never route a test identity into production. See the [client matrix](client-compatibility.md), [publisher dossier](client-submission.md) and [private gateway](PUBLISHER.md).

## Throughput and recovery

The RC2 central gateway removes the proposal and read counters previously enforced at 12 and 90 requests per minute. Historical `quota` fields in the frozen `public_v4` registry remain for contract compatibility. They do not determine admission in this build. WordPress approval rules, token validity, pairing and OAuth abuse controls, hosting limits and rollback storage still apply. Updating only the WordPress ZIP leaves the deployed gateway unchanged.

Each running Worker isolate checks concurrent work before dispatch. MCP and verified WordPress callbacks have separate capacity so pending requests can complete their authorization checks.

| Scope | Concurrent requests in one isolate |
|---|---|
| MCP or callback processing | 128 per lane |
| Authenticated account | 8 per lane |
| Installation | 4 per lane |
| Public v4 catalog and fleet requests | 2 per account for each category, within the MCP limits |

These are local controls. Multiple isolates can accept more work in aggregate. Monitor load at the hosting boundary, including the origin, storage errors, callback failures and database contention. Keep provider protections in place. Cross-isolate duplicate handling depends on encrypted conditional intent creation in shared storage and WordPress's own mutation lock and receipts. Capacity is released on completion or error.

- A busy tool call returns an MCP tool error with `gateway_busy`, `dispatched: false`, and `retry_after_ms`. A busy catalog returns JSON-RPC error `-32002`. Both can use HTTP 200. Inspect the protocol response and honor the delay. Reduce concurrency before resuming.
- A busy grant callback returns HTTP 503. WordPress must fail closed if live validation is unavailable. Reconcile the original receipt before any further action. A lost response or `unknown` outcome must never trigger automatic write replay or a replacement request ID.
- After building, run `node --test tests/public-pressure.test.mjs tests/v4-grant.test.mjs` locally. The first suite exercises 125 sequential proposals, callbacks and reads through the compiled Worker with a synthetic WordPress peer. The second covers lost storage replies, conflicting intents and live authorization. Use a disposable WordPress fixture for independent readback and rollback. Never run load tests against public or customer installations.

## Public review controls

- Keep FXV_V4_PILOT explicitly set to the authorized installation list, or the literal none. Keep the existing secret and storage bindings. With FXV_PUBLIC_V4_WRITES=1 and FXV_REVIEW_ROLLOUT=review, other verified v4 installations may propose only individually authorized changes after OAuth. Direct execution remains unavailable to those installations. Existing read grants stay read-only.
- Deploy after changing the environment. Confirm review_rollout on /health, OAuth discovery and the anonymous challenge, then verify the actual site and granted modes. Health reports configuration only.
- To return to pilot-only mode, retain the explicit pilot list, remove FXV_REVIEW_ROLLOUT and redeploy. To suspend all public v4 mutations set FXV_PUBLIC_V4_WRITES=0 and redeploy. Check a pending proposal against the new policy in an isolated test. Confirm read access and revocation. Never remove both rollout settings while the master switch is enabled because older configurations interpret this as an unrestricted installation gate.

## Architecture and data boundaries

* The WordPress administrator initiates pairing. For a compatible central service the browser POSTs a 10-minute single-use intent to /handoff. The server validates the origin against the installation and the form fields, then returns a no-store page. The tab holds the pending intent during sign-in. Only an authenticated user confirming the site can redeem it. Legacy gateways retain the old short-lived fragment flow. Never log the body of this request or OAuth requests. Never send analytics from the pairing page.
* WordPress keeps a digest of a random site key and a grant ceiling. The central Worker stores site registrations and OAuth state in a private bucket. Its hosting boundary must authenticate the user, remove client-provided identity headers and insert the verified identity. Keep raw worker access private. The public OAuth /api/mcp path enforces the grant. An authenticated native /mcp session alone cannot delegate a public v4 grant.
* WordPress policy, profile revision, installation ID and path, effective OAuth scope, capabilities, plugin availability, server gates and approval determine actual execution. Check status again after changes. Direct low-risk draft creation requires separate timed opt-in. Do not bind a new client by silently reusing another account's authorization.
* Connection verification is an authenticated read. It never approves work. The server retries one short 502/503/504 response to the read-only status check after randomized delay. A failed private preflight returns not_submitted. A lost intent response needs a receipt lookup with the same request ID. Never restart a mutation under a new ID to work around an unknown outcome.
* A second private pairing for the same installation checks the saved grant before making a new key. Replacement requires separate consent, valid for five minutes and bound to the account, invitation and stored registry version. Select Keep to leave the existing key unchanged. If a replacement did succeed, check the old key in WordPress and revoke it there. The gateway cannot prove an unused key has been erased from the site.
* WordPress enforces the review policy on every write. Eligible changes may use an explicit [temporary session or saved draft permission](v5-sessions.md) for the same grant. Some sensitive operations also require reauthentication. Use targeted changes, record the before/after state and inspect the rendered result. Preserve independent backups for unsupported rollback paths. Package changes remain gated on a separately authorized recovery adapter. A host test cannot certify a customer backup.

## Reproducible verification

Use Node 22.14 or newer, Python 3, a clean disposable WordPress tree with the SQLite Database Integration plugin, and official plugin fixtures. Run from the source ZIP root. Use no customer files or live credentials. Install the lockfile dependencies for the root and qa. The isolated Codex test needs a compatible installed CLI.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm ci --prefix qa --ignore-scripts --no-audit --no-fund
npm run build
npm run reference
node --test --test-concurrency=2 tests/*.test.mjs
node --test qa/test/*.test.mjs
python -m unittest discover -s host
npm run central
npm run integration
npm run elementor
npm run test:v4
npm run test:v4:migration
npm run test:v4:plugins
npm run test:v4:recovery
npm run test:v4:browser
node tests/client-browser.mjs
npm run test:client
npm run benchmark
npm run benchmark:public
npm run release
npm run verify:release
```

Set WP_FIXTURE and FXV_TEST_WORDPRESS to the clean WordPress root, ELEMENTOR_FIXTURE to the Elementor plugin directory, WP_PACKAGES to the directory containing official plugin ZIPs and checksum JSON fixtures, WP_ALPHA_ZIP to the archived alpha.1 ZIP, WP_PREVIOUS_ZIP to the original 3.3.0 ZIP, FXV_CENTRAL_BASELINE to the corresponding 3.3.0 central/index.js, and FXV_TEST_PYTHON to the Python executable. Set FXV_FLEET_R2 and FXV_FLEET_WP to 1 before running unit tests. Run central again with FXV_TEST_PHP=8.1 and V4_ONLY=1. Use BROWSERS=chromium,firefox,webkit with installed Playwright engines and CHROME pointing to Chrome. FXV_PANEL_CAPTURE must be an existing output directory. Review every skipped suite. Benchmarks rewrite local reports. Timings vary with load. Verify the WordPress ZIP and both Worker hashes across clean builds; timing reports are not byte-reproducible.

For the combined CLI and WordPress integration, run `node tests/central-wordpress.mjs` with `FXV_TEST_CODEX_WP=1`, `V4_ONLY=1`, a clean WP_FIXTURE and the CLI available on PATH. The test creates a temporary local Codex home. It verifies site identity and reads the active theme inventory with a two-tool grant. Unset the test flag before the default run. No model invocation, customer session or real hosted login is needed.

## Deployment and rollback gates

1. Compare build hashes to the approved source. Preserve existing site keys, encrypted account records, snapshots and configuration. Store the dedicated 32-byte random Base64 FXV_SECRET only in a secret manager with independent recovery. Bind private BUCKET storage. An operator must validate identity injection, encryption, quotas, key rotation and signed release provenance before traffic. Disable direct provider routes and cache bypasses that could expose authenticated results.
2. Deploy only the central build for a shared service. The standalone private gateway uses a separate permission model. Preserve issuer and audience checks. Apply TLS, request limits, authenticated endpoint isolation and no-store behavior. Deny non-approved network destinations at the infrastructure boundary. Do not rely on URL syntax validation alone. Independently validate outbound policy and data residency before a public pilot.
3. Keep FXV_PUBLIC_V4_WRITES off and FXV_CODEX_LOOPBACK off initially. Pilot local Codex only after identity and callback review. The latter switch permits a native client using a dynamic loopback redirect. It does not prove which app is listening. Test explicit consent, consent cancellation, callback success, refresh, reauthorization, grant removal and failed calls after removal. Keep FXV_LISTING_URL unset until verified official publication. Use FXV_DOMAIN_CHALLENGE only for the publisher's verification process.
4. Run anonymous readiness on at least two permitted networks. Check login and /handoff with fresh independent test accounts on the real deployment. Verify that the proxy forwards POST, Origin and content type. Exercise a second device, a restricted workspace, an unsupported plan and a deliberately disconnected test site. Record status and timings without secrets. Do not use anonymous discovery as proof of authentication.
5. Before enabling writes, set FXV_V4_PILOT to an explicit list of test installation UUIDs. An omitted pilot list with FXV_PUBLIC_V4_WRITES=1 enables the general write gate. Validate an isolated approved change, conflict, interrupted response, grant revocation and rollback with an external backup. Stop at any scope, integrity or tenant mismatch. Expand only after operator sign-off. Monitor authentication failures, error classes, timeouts and percentile latency with redacted aggregate counts.
6. To stop rollout, turn off both switches, revoke affected sessions and preserve audit records. Restore the last compatible gateway build and verified data snapshot under change control. Do not revert revocation records or resurrect revoked grants. For WordPress, replace the plugin in place using the saved package. Restore the matching database backup only in an isolated rehearsal or with explicit incident approval. Check installation identity and schema, review scopes again and confirm public content and admin access. Never silently move a private key to the central service.

## Budget and infrastructure assumptions

Current deployment uses Sites. Its actual pricing, quotas and availability commitments must be confirmed by the operator. Example planning model for a separately managed Worker with R2 Standard: one paid account, 1 million requests, 10 million CPU-ms, 5 GB storage, 0.5 million class A and 3 million class B operations per month. At the [Workers schedule](https://developers.cloudflare.com/workers/platform/pricing/) and [R2 schedule](https://developers.cloudflare.com/r2/pricing/) these assumptions fit the $5/month Workers minimum and R2 included usage if otherwise unused. An additional 1 million class A operations above allowance costs $4.50, 1 million class B costs $0.36. This is an illustration, not a quote or a measured capacity plan. Domain registration, verified login, separate backup storage, monitoring, support, external QA and provider costs are additional. A raw Worker without trusted identity injection is not a supported replacement for Sites.

## Distribution gates

WordPress.org requires human review. See the [directory guidelines](https://developer.wordpress.org/plugins/wordpress-org/detailed-plugin-guidelines/). Review external service opt-in, all remote code and package operations, source availability, the bundled fonts, privacy policy and uninstall behavior. The general-purpose private file editor, package installation and hosting features require explicit policy review, potentially a separate reduced distribution. Confirm the contributor account and slug. Run Plugin Check, WordPress coding standards, readme validation, translations and accessibility review. Prepare real UI screenshots using synthetic data. Submit only after authorization. Do not upload the gateway, client packages or this source bundle as a WordPress plugin.

Use the [OpenAI submission steps](https://developers.openai.com/plugins/deploy/submission) and the companion review dossier. A domain, named operator, public policies, publisher identity verification, distribution review and working independent reviewer tenant are external prerequisites. No application has been submitted by this build.

## Isolated HTTPS verification

After building the plugin and gateway, set WP_FIXTURE to the clean WordPress tree with the SQLite integration, WP_PREVIOUS_ZIP to the previous distribution, and FXV_TEST_TLS=1. Run `node tests/central-wordpress.mjs` with OpenSSL on PATH. The test creates a short-lived certificate for its fixture, checks it through a loopback-only HTTPS client, and leaves system trust unchanged. It covers pairing, OAuth, draft creation, local approval, role changes, readback, rollback and revocation. The WordPress runtime is isolated in PHP WASM. The gateway and issuer run locally. This test does not cover an external ChatGPT account or a public TLS certificate.
