# FIXVIBE v4: release hardening candidate

**Base:** release/v4.0.0-beta.3 (`ef863865c2e2a648f04fb40924fad519a86927df`). This is a separately reviewable candidate, not an installed public release. The v4 beta remains limited to a controlled pilot.

## FV-01 — Explicit fail-closed write rollout

The former `writesEnabled` function treated an omitted `FXV_V4_PILOT` as unrestricted when `FXV_PUBLIC_V4_WRITES=1`. This candidate requires both that exact switch and a nonempty comma-separated list comprised entirely of canonical lower-case installation UUIDs. Missing, empty, malformed, wildcard and non-string values all return false. A valid list only permits a member, never a site URL or suffix. This removes an accidental unrestricted rollout path; it does not replace the per-site WordPress policy, OAuth consent, administrator review, scope validation or the live grant check before execution. Legacy profiles are not changed.

All relevant paths share the same gate: discovery, consent rendering and POST, operation context, live WordPress grant verification, fleet checks, capability/readback projections. An existing grant or already queued operation does not authorize an effect when its installation has been removed. The owner panel now shows whether the installation is eligible for pilot writes or restricted to reads, independently of saved grants; the allowlist is not displayed or returned. The non-live read-only capability count excludes fleet progress like the discovery path.

### Operator migration (do not deploy without approval)

1. Record the intended pilot installation IDs from the existing owner dashboard, and keep an independently verified backup and rollback digest. Do not copy client IDs or credentials into source or logs.
2. Turn public v4 writes off before replacing the Worker. Provide the exact `FXV_V4_PILOT` UUID list as a deployment binding; leaving it undefined disables all public v4 writes in the candidate. Confirm correctly scoped grants individually before re-enabling the switch.
3. Run the authenticated read-only check on an allowed test installation and an unrelated test installation. Confirm that read-only connections remain usable; no write tools on the unrelated installation. Test separately that removing the entire list blocks both fresh and pending writes.
4. Exercise one reviewed synthetic update, readback and rollback. Verify that every retry uses its original request ID, a rejected or revoked grant does not execute, and the independent backup is restorable. Do not perform this on client data.
5. Keep rollback controlled. Restoring the previous Worker while leaving the write switch on and the list missing would restore the former unrestricted gate. Keep writes off throughout rollback and only re-enable after verification.

## Other independent QA findings

- **FV-02 — Fresh hosted ChatGPT account:** prior public discovery and one existing account's read/rejection evidence are not a full end-to-end pass. Run two separately authorized synthetic installations and independent real accounts with the exact deployed version; capture install, consent, scope, approved write, receipt, rollback, disconnect and two-network readiness. No production authorization is implied.
- **FV-03 — Official listing:** publisher identity, review and platform eligibility remain external. The package and launchers can prepare a supported connection but cannot force installation or replace the user's consent.
- **FV-04 — Database compatibility:** independent QA reproduced a WooCommerce initialization diagnostic under SQLite, while scoped product price and variation tests passed. A production-like MySQL/MariaDB fixture, HPOS, safe synthetic checkout and package recovery still need real verification. Do not suppress SQL warnings or pretend a SQLite run proves this gate.
- **FV-05 — Codex compatibility:** the real CLI reached DCR, consent, PKCE and token exchange in the isolated QA run; app-server `thread/start` failed before MCP calls because its sandbox required a user-owned socket directory (0700). The fixture now reports a bounded, redacted diagnostic in addition to the code, so environment failures do not look like product failures. Do not disable sandboxing for the test. Repeat in supported Linux, Windows and macOS environments before claiming compatibility.
- **FV-06 — UX:** owner dashboard now displays the actual gateway write gate, but full visual QA and a real supported Chrome launcher install are still required. Test new and existing accounts, permission labels, mobile layout, accessibility, refresh and revocation separately; no browser test is claimed from a missing Chromium binary or a denied browser download.
- **FV-07 — Operational readiness:** complete multi-process MySQL concurrency, quota/retention, request latency on real infrastructure, independent recovery after WordPress fails, version migration and stale-grant validation. No broader rollout without verified acceptance. Keep the 3.3 stable line and the 4 beta evidence separate.

## Reproduction

Run `npm ci --ignore-scripts --no-audit --no-fund` (use a writable `--cache` if needed), `npm run build`, then `node --test tests/v4-rollout.test.mjs tests/v4-grant.test.mjs tests/v4-grant-routing.test.mjs tests/central-ui.test.mjs`. The complete local regression includes `FXV_FLEET_R2=1 FXV_FLEET_WP=1 node --test --test-concurrency=2 tests/*.test.mjs` with `WP_FIXTURE` set to a clean disposable installation. The existing fixtures now opt in using explicit synthetic installation IDs. `WP_FIXTURE` is also required for `FXV_TEST_TLS=1 V4_ONLY=1 node tests/central-wordpress.mjs`. Follow [release-operations](release-operations.md) for all fixture versions, independent database/browser/host gates and release checks. No external model or customer account is necessary for the local tests.
