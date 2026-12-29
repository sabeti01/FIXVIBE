# FIXVIBE WordPress directory review file

**Decision — hold for review.** This is the publisher's preparation checklist for an isolated development build. General rollout is pending independent testing and directory review.

## Proposed directory text

FIXVIBE connects an authorized WordPress site to a compatible assistant. Select the site and tools, start a read-only session, or review supported changes in WordPress. Site owners can withdraw access and verify saved changes. The hosted connection requires an eligible account and compatible gateway. A separate self-hosted gateway is optional.

## Materials

* Use the WordPress ZIP alone. Inspect the bundled [readme](../fixvibe/readme.txt), [plugin header](../fixvibe/fixvibe.php), [font license](../fixvibe/font-license.txt), [source license](../LICENSE) and [security reporting instructions](../SECURITY.md). Confirm the directory name, contributor account and requested slug with the publisher.
* Screenshots should show the initial English screen, Persian mobile layout, permission chooser, review page and revocation. Use only a disposable site, with no tokens or production identities. The local test pack provides the onboarding and permission screenshots. Capture the remaining two using the approved reviewer account before submission.
* Document each external request and purpose, fields sent, event that initiates it, retention periods, opt-out, revocation and deletion. Check the hosting operator's actual terms and support details. Verify no service call runs before the user opts in. Address service dependencies, telemetry, font redistribution, independent services and third-party media rights.
* The bundled public management policy and the broader private adapter must be audited separately. Decide with the review team whether remote editing, general-purpose package operations and private hosting functions require a reduced directory build. Verify that every supported action complies with the [WordPress directory guidelines](https://developer.wordpress.org/plugins/wordpress-org/detailed-plugin-guidelines/). Never hide an excluded feature behind a switch for review.
* Validate the readme, translation strings, accessibility and update path. Run WordPress Plugin Check and coding standards scans. Test the declared minimum WP and PHP versions and current production combinations, MySQL and MariaDB, pretty and plain links, subdirectory installs and supported multisite behavior. Confirm removal and retention of site records by inspecting the database after disconnect, deactivation and uninstall. Resolve any activation warnings first.
* Supply a working staging tenant and a narrowly scoped test account through the review process. Keep credentials out of the repository. Record the reviewer outcome, exact build digest and released version before changing the stable link.

See [verification evidence](release-proof.md) for what has actually run and [client submission](client-submission.md) for the independent OpenAI review.
