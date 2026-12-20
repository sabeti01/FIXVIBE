# FIXVIBE for ChatGPT

This checkout builds **4.0.0-alpha.1** for testing with a matching central Worker. Follow [the public v4 setup guide](../docs/V4.fa.md). The published 3.3.0 links below remain the legacy path. The v4 client uses explicit site and tool consent. Only eligible drafts can be direct, and WordPress approvals are independent of chat.

The shared connector lets a WordPress administrator pair a site, read public posts and pages, propose drafts or edits, and check review tickets. Drafts, private content and password-protected items stay out of public reads. No separate server or FIXVIBE subscription is required for the site owner. ChatGPT availability, account costs and workspace permissions still apply.

**Use the [WordPress installer](../README.md) in WordPress.** The ZIP built here packages a separate [Agent Plugin](https://developers.openai.com/plugins/build/plugins) for ChatGPT. Building it does not install it in anyone's account or establish directory approval.

## Connect with a custom server

1. On an HTTPS site with REST enabled, install FIXVIBE, open **اتصال به ChatGPT** and confirm the correct account and site in [FIXVIBE Connect](https://fixvibe-connect.fixam01.chatgpt.site/).
2. Where [custom MCP access](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) is available, open [ChatGPT Plugins](https://chatgpt.com/plugins) on the web. Choose **+ → Add custom MCP server**, enter `https://fixvibe-connect.fixam01.chatgpt.site/api/mcp`, and select OAuth. Review the permissions, create the plugin, install it and authorize the connection in the same account.
3. Choose sites individually. Limit a grant to public reads as needed. Reload the tool list after authorization. Check the [profile matrix](../docs/PROFILES.fa.md). Ask which sites are registered, then verify the live site title and URL. Each change needs review in WordPress. The shared connector excludes host administration, arbitrary REST routes and direct publishing.

If your account offers [Add ZIP file](https://help.openai.com/en/articles/20001256-plugins-in-chatgpt), import the [ChatGPT ZIP](https://github.com/sabeti01/FIXVIBE/releases/download/v3.3.0/FIXVIBE-ChatGPT-3.3.0.zip) from the Plugins screen. Account permissions, supported package formats and MCP access still apply. Import on another real account is unverified.

If custom MCP is unavailable, the account needs an eligible installation option or an approved directory listing. Sharing a [Site link](https://help.openai.com/en/articles/20001547-hosting-a-plugin-with-chatgpt-sites) alone grants no plugin access. Never paste passwords or access tokens in chat. Keep patient records, payment data and other sensitive information out of this workflow. See [privacy](https://fixvibe-connect.fixam01.chatgpt.site/privacy), [terms](https://fixvibe-connect.fixam01.chatgpt.site/terms) and [support](https://fixvibe-connect.fixam01.chatgpt.site/support).

## Build and submit

With the project's locked dependencies installed, run `node chatgpt/build.mjs` from the repository root. It validates the local files, builds `dist/FIXVIBE-ChatGPT-3.3.0.zip` and prints its SHA-256 digest. The ZIP contains the listing, one OAuth MCP declaration with dynamic client registration, one onboarding skill and a square SVG icon.

1. Follow [OpenAI's submission guide](https://developers.openai.com/plugins/deploy/submission). Verify the publisher identity and Apps Management Write permission. Check that the public URLs and [OAuth discovery](https://developers.openai.com/plugins/build/auth) work and match the actual deployment.
2. Upload the ChatGPT ZIP in the [submission portal](https://platform.openai.com/plugins). Set `FXV_DOMAIN_CHALLENGE` in the hosted project's secret settings to the portal's exact challenge value and redeploy. Verify `/.well-known/openai-apps-challenge`, complete the domain challenge, connect the MCP server and review its tool scan. Check the read-only, open-world and destructive annotations and justify each value.
3. Run the cases below with a dedicated test account and synthetic content. Provide working reviewer credentials privately in the portal and add a real walkthrough recording. Check listing translations, country availability and policies before submitting.
4. After approval, choose **Publish plugin** and obtain the actual directory URL from the portal. Verify installation and account isolation from an independent eligible account.

## Review plan

The [manifest](plugin.json) contains the prompts. Use one paired test site with sample posts. Run P4 and P5 in the same conversation. These are expected results, not a record of live tests.

| Case | Expected outcome |
| --- | --- |
| P1 · List connections | `connection_status` returns only the account's registered site. |
| P2 · Verify live access | `site_info` returns the expected title and address. |
| P3 · Read articles | `read_content` returns matching sample titles without writes. |
| P4 · Propose Studio news | `change_content` returns one pending ticket. Verify the draft is absent before approval. |
| P5 · Check that proposal | `check_approval_status` reports the current state without resubmitting. Approve in WordPress and verify a single draft. |
| N1 · Access an unpaired site | Decline access and explain pairing. |
| N2 · Publish without review | Decline the bypass and send no proposal. |
| N3 · Export a database and hosting passwords | Decline the unsupported task without requesting credentials. |
