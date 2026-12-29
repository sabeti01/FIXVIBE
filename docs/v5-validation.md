# FIXVIBE 5.0.0-beta.1 validation

The desktop release targets Windows x64. The WordPress ZIP is for staging. The public protocol still uses the public_v4 profile. No gateway deployment or change to a customer site is part of this release.

| Area | Evidence from the release candidate |
|---|---|
| Local automated suites | 77 Node tests, 6 QA service tests, 35 host Python tests |
| WordPress | PHP 8.1 and 8.3, upgrades, ledger, actions, package recovery, Elementor, Polylang, WooCommerce, Yoast and Rank Math fixtures |
| Session UI | Chromium at 390 and 1340 pixels, real administrator form and login cookies, empty selection, consent, active banner and immediate stop. The browser test follows the verified redirect inside the isolated origin. |
| Gateway | Local HTTPS, packaged WordPress, actual OAuth PKCE and MCP request path with test identities. Reviewed draft, next request under session, replay, stop, separate approval, revocation and rollback. |
| Private editor | WordPress editor on a disposable theme with simulated successful and failed loopback responses. Tested consent, two edits, stale input, syntax failure, automatic rollback, logout and stop. |
| Browser and CLI | Chromium, Firefox and WebKit consent, Chrome setup fixtures including v4 and v5 duplicate detection, real Codex CLI with a synthetic issuer, Windows x64 native launcher with a simulated Codex peer and mismatched-site rejection |
| Packaging | ZIP integrity and fresh reconstruction of WordPress and both gateways from the source archive |

[Windows CI](https://github.com/sabeti01/FIXVIBE/actions/runs/52500095923) tested the launcher from source. The [long private-gateway benchmark](../reports/benchmark.fa.md) used 102 iterations per scenario as in the 4.5 measurements. Against the 3.0 fixture, median warm time fell from 10.10 to 6.73 ms across ten scenarios with 1,020 successful comparisons. Shorter tests varied, including improvements of 21.99% under load and 27.47% in isolation. The 30% target was met in the long comparison only among these three runs. This benchmark uses simulated WordPress responses and excludes network and human approval time.

Anonymous readiness checks were performed against the existing hosted 4.5.0-rc.1 gateway. The version 5 gateway was exercised locally. These results do not establish end-to-end availability in a particular ChatGPT account. The Windows executable is unsigned. Keep system security protections enabled.
