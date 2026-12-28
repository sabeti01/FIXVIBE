# Client compatibility and release gates

The project supports two connection models. The published plugin route depends on the publisher and client platform. A user-configured OAuth server is a separate route with different eligibility requirements. The WordPress plugin starts site registration and cannot install an integration in a third-party account. No browser extension, screen control or continuous desktop relay is needed for hosted MCP calls.

| Surface | Required access and shortest supported path | Fallback and evidence |
| --- | --- | --- |
| ChatGPT Web in Chrome, Firefox and other supported browsers | An eligible listing, plugin installation and a grant for the selected site and tools | Use custom MCP only where permitted. Browser support does not establish account access. New account verification remains open. |
| Personal ChatGPT accounts, including Free, Plus and Pro | Check the account's directory for the actual listing and region availability | No guarantee of custom MCP, ZIP upload or public distribution. A WordPress connection does not change plan eligibility. |
| Business | Workspace-approved installation and user authorization. Only an owner or administrator creates and publishes custom server connections for the workspace. | Ask the workspace owner to approve the integration. |
| Enterprise and Edu | Owners, administrators or delegated creators can test where the policy allows. Publication and user access remain independently controlled. | Use the approved workspace plugin. Do not circumvent restrictions. |
| Restricted workspace | Requires the approved connector and role | If unavailable, stop and request an administrator decision. |
| Codex desktop on Windows or macOS | Install the verified plugin from the supported directory when available. Authorize the selected WordPress account. | For clients supporting local MCP settings, a configured remote server can be used after the publisher enables compatible login. Desktop UI, credential sharing and macOS remain unverified. |
| Codex CLI | A version with Streamable HTTP, OAuth and DCR. Run the [installer](../codex/README.md), complete browser consent on the same machine and verify. | A Windows CLI and app-server successfully read a disposable WordPress site and theme via the local gateway. The remote service still needs a pilot. |
| Other MCP clients | A compatible OAuth client, callback and current MCP transport are needed. | Only explicitly supported callbacks work. A self-hosted connector can provide a separate path. No general client compatibility claim. |

## Publishing controls

The HTTPS authorization server supports issuer identification. Verify the exact callback in the OpenAI portal before submission. The ChatGPT shared callback is independent of the local-client pilot.

Enable the native pilot with `FXV_CODEX_LOOPBACK=1` on an isolated test gateway. Without it, local registration, consent, token refresh, existing authenticated calls and pending write authorization fail closed. Explicit token revocation remains available. To permanently terminate a grant, revoke it. Disabling a feature flag alone does not delete prior grants. Never set the flag in order to advertise public compatibility without testing.

The local CLI registers a single callback for its current listener. The issuer-aware path is `/callback` on a numeric loopback address with an explicit ephemeral port. The client must use that exact redirect for registration, authorization and code redemption. Browser sign-in must occur on the same machine. A loopback listener does not identify a trusted application. The local consent page therefore identifies the actual callback rather than trusting a client-supplied label. Custom callback overrides, non-loopback redirects and a browser running on another device are unsupported.

## Local verification

The second integration mode runs the installed CLI and app-server against a compiled Worker connected to a real WordPress installation in PHP WASM. The issuer is translated at loopback, identity is synthetic, and consent is submitted by the test. See the [operator guide](release-operations.md) for reproduction. Neither mode can demonstrate the live desktop UI or a hosted account login.

After a normal build, run `node --test tests/client-*.test.mjs` and, on a machine with a compatible Codex CLI, `node tests/client-cli.mjs`. The latter runs under an isolated temporary CODEX_HOME with a synthetic issuer, isolated credential storage and a mocked WordPress responder. It invokes the real CLI and app-server without a model turn. It verifies OAuth registration, the gateway's consent and code exchange handlers, the compiled gateway's authenticated MCP path and an exact read scope. It does not navigate a real browser, verify the hosted origin, use a real WordPress account or prove directory distribution.

## References

[ChatGPT plugin availability](https://help.openai.com/en/articles/20001256-plugins-in-chatgpt), [workspace custom MCP requirements](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt), [OpenAI OAuth](https://developers.openai.com/plugins/build/auth), [plugin installation and packaging](https://developers.openai.com/plugins/build/plugins), [Codex client registration](https://github.com/openai/codex/blob/main/codex-rs/rmcp-client/src/oauth_client_registration.rs), [RFC 8252](https://www.rfc-editor.org/rfc/rfc8252.html#section-7.3) and [Codex app-server protocol](https://github.com/openai/codex/blob/main/codex-rs/app-server/README.md).
