# 8.1.0-rc.1 lab guide

Back up an isolated WordPress installation and check recovery first. Upload FIXVIBE-8.1.0-rc.1.zip under Plugins → Add New, activate it and open FIXVIBE. Select the connection and try Content, Design or Developer. Inspect individual capabilities before saving. Presets do not themselves grant access. Complete client authorization and check the returned site identity.

Scope a test project to a disposable file. Review the PHP draft before owner publication, reread and restore it, then revoke the grant. Check gateway, site policy and account separately if an operation is unavailable.

The SQLite working copy is an internal library. The savePhpDraft method plans and saves writes to an existing owner-approved PHP draft over a caller-provided authenticated MCP transport. Planning and saving use separate request IDs. Readback checks SHA-256, project slug and revision. If readback fails, inspect the remote draft before retrying. No automatic live publication. The dashboard links to per-file comparisons. The Windows build is unsigned. Do not deploy this candidate to production.

## Developer verification

Use the pinned dependencies and a Node runtime with node:sqlite. Run node build.mjs, node --test --test-concurrency=1 tests/*.test.mjs and node tests/bench.mjs before node package-source.mjs and node tests/release-proof.mjs. The WordPress and browser suites require their separate test fixtures. Never ship test accounts or local databases.
