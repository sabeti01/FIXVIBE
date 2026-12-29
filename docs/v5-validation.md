# FIXVIBE 5.0.0-rc.3 validation

**Release candidate. Stable distribution remains blocked.** The protocol remains public_v4. The hosted gateway and one authorized WordPress installation were exercised with two existing grants. The Chrome package is for local installation. The Windows launcher targets x64.

## Changes and operating limits

- A public request for a simple post draft may encounter extra save callbacks only in wp-admin. An RC2 trial ended with plan_changed before any write. The isolated regression test reproduced the denial. RC3 displays an R1 to R2 warning before consent. For a submit request only, a new signed decision is bound to the original and updated plans. Every other field must match. Committed previews, stale decisions, and unauthorized access still fail closed. Only a single approval or explicitly selected temporary draft tools are available on this elevated review.
- Incoming authenticated site work uses bounded in-flight concurrency. There is no 12-proposals-per-minute bucket. Capacity and admission are per Worker instance, with separate resources for live grant callbacks. Cross-instance correctness relies on the existing persistent request records and site locks. Pairing and OAuth retain rate controls. See [overload handling](quick-start.md).
- A separately opted-in rule for eligible plain post drafts has no product lifetime or total change count. Live OAuth, the original connection, the WordPress role and current permissions remain mandatory. Temporary sessions have their own time and count boundaries. [Stop, revoke or review](v5-sessions.md).
- Compatible private gateway reads can combine lookup and readback. The existing two-call path remains available to older installations.
- [PHP review](php-review.md) is offline. No general remote code execution capability is provided.

## Evidence

| Area | Status | Tested behavior and limits |
|---|---|---|
| Local suites | PASS | 86 Node tests, 6 QA tests and 37 Python tests. The editor fixture used a disposable WordPress install. |
| Installation | PASS | WordPress with SQLite on root and /shop. Upgrade from pinned 4.0.0-beta.4 and 5.0.0-beta.1 ZIPs, revert and upgrade again without automatic permissions. |
| Risk change | PASS | Independent REST and admin requests in one disposable installation. New R2 signature, stale decision rejection, no persistent rule on escalation, unrelated plan changes rejected and single-use execution. |
| Draft rules | PASS | Independent readback at 1, 20, 21, 100 and 1,000. Role change, scope, stale version, revoked permissions and emergency stop checks. Bulk tests used synthetic grant callbacks. |
| Time | PASS | Another WordPress request after 989 real seconds in the same fixture. Controlled OAuth tests at 900, 960, 86400 and 2591999 seconds with consent expiry at 2592000 seconds. |
| Isolation and recovery | PASS | PHP 8.1 and 8.3 coverage, per-plugin fixtures, encrypted operation records, replay, grant revocation and rollback. Offline PHP package checks and isolated editor rollback. |
| Public gateway | PASS | Anonymous hosted discovery and OAuth metadata. Local synthetic Worker test with 125 consecutive proposals, 125 live-grant checks and 125 reads. No bulk test on a hosted site. A synthetic shared-storage rehearsal cycled beta, candidate, beta, candidate with no recovered revoked grants. |
| Web | PASS | In an existing signed-in ChatGPT web session, a single approved draft was created, then its title was changed with the same temporary permission. Both receipts verified, with separate WordPress readback. |
| Windows | PASS | Packaged launcher checked the existing connection. The real Codex CLI app-server used its own authorization for a separate approved draft and title change. Both receipts verified. Both temporary sessions were ended and both drafts confirmed in WordPress trash. |
| Windows CI | PASS | [Windows 2025 runner](https://github.com/sabeti01/FIXVIBE/actions/runs/52523794278) built and tested launcher source with isolated CLI fixtures and public metadata. The standalone QA branch pins the expected version in its test because its root manifest is older. |
| Extension and panel | PASS | Three Chrome setup forms and ten returning shortcuts using mocked pages. WordPress panel checks at 390 and 1340 pixels. Chromium, Firefox and WebKit consent coverage. Three new CLI profiles and ten returns used a local issuer. |
| First-use and return measurements | BLOCKED | No three independent hosted installations and ten real returning journeys per client. Existing account connections do not measure initial OAuth clicks. |
| Distribution | BLOCKED | The launcher is unsigned. No stable GitHub tag, release ZIP re-download or installation of the exact re-downloaded binary on a fresh machine. Windows CI built its own copy. |

## Performance

The 104-round comparison with the older 3.0 fixture recorded 1,040 successful calls per version. Median latency across comparable tasks changed from 28.73 to 18.19 ms and p95 from 39.14 to 30.94 ms. The smaller 42-round check showed a 20.86% median improvement. Timing varies by run. [Older baseline results](../reports/benchmark.fa.md).

For the 5.0.0-beta.1 comparison, see [first RC3 measurement](rc5-benchmark-rc3-first.json) and [repeat](rc5-benchmark.json). Each has 102 warm samples per private scenario and 108 requests per public scenario in isolated Miniflare with simulated WordPress. Site information, reading content and submitting a proposal improved in the first public comparison. Listing tools and checking the connection took longer. These samples exclude the real network, PHP execution, model time, sign-in and human approval.

The repeat showed public proposal median time falling from 43.639 to 22.463 ms. Listing tools moved from 12.714 to 12.912 ms and checking the connection from 10.978 to 11.894 ms. Two block runs disagreed on several private timings. A [third comparison](rc5-private-pairs.json) alternated the private versions for each request pair, discarding two warm-up pairs and retaining 102 per scenario. The seven scenarios that saved one WordPress call each had a lower median. Some other scenarios regressed slightly. These are measurements of the test fixtures, not a guarantee of hosted performance.

## Reproduce

Use the project fixture variables from [release operations](release-operations.md). Keep fixture credentials and archives out of the source tree. Build with Node 24 and the lockfile. Set WP_BETA4_ZIP and WP_BETA5_ZIP to the pinned plugin archives. Set FXV_LINT_PHP to a trusted PHP CLI for Python tests. The editor fixture requires a clean WordPress directory without wp-config.php and a SQLite Integration db.php drop-in.

```text
npm ci
node build.mjs
node --test tests/*.test.mjs
node --test qa/test/*.test.mjs
python -m unittest discover -s host
node php-tests/v5-migration.mjs
node php-tests/v4-ledger.mjs --admin-risk
node php-tests/v4-ledger.mjs --drafts --volume
node php-tests/v4-ledger.mjs --drafts --elapsed
php tests/isolated-editor.php PATH_TO_DISPOSABLE_WORDPRESS
node tests/v4-panel.mjs
node tests/central-wordpress.mjs
node tests/client-cli.mjs --repeat
node tests/chrome-setup.mjs
node tests/rc-bench.mjs
node tests/bench.mjs --interleave
node build-clients.mjs
node codex/native.mjs
node package-source.mjs
node tests/release-proof.mjs
node tests/verify-rc.mjs
```

For the review path run central-wordpress with V4_ONLY, FXV_TEST_TLS and FXV_TEST_PUBLIC_REVIEW set to 1. Run separately with FXV_TEST_CODEX_WP enabled and public review unset. The RC comparison uses the prior beta gateway and central ZIPs from FXV_BETA_DIR. Use ROUNDS=52 for the 104-round paired comparison across two runs per build.

## Rollback

Before installing on staging, save an independent database and files snapshot and the previous plugin archive. Pause writes in the panel, revoke credentials if needed and restore the known-good plugin directory through the site operator. Restore a matching database snapshot if required, after protecting intervening edits. Check public pages, login, admin, REST, permissions and error logs. Retain the previous gateway release and disable new rollout flags if incompatible. Do not copy a live grant to a different site. See [setup](quick-start.md) and [session controls](v5-sessions.md).
