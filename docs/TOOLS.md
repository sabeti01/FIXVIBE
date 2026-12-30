# FIXVIBE 7.0.0-rc.1 · 114 MCP gateway tools

[Getting started](../README.md) · [راهنمای فارسی](README.fa.md) · [Operator guide](PUBLISHER.md)

This index comes from the built gateway. Run `npm run build` and `npm run reference` to refresh it. The direct WordPress endpoint has its own key-specific list. Check `tools/list` on your connection.

Every entry belongs to `full`. The last column lists the smaller profiles that advertise it. Profiles control discovery. WordPress capabilities, key policy, installed extensions and optional service bindings control execution. Use `capabilities` with the exact tool name to inspect its current schema.

Pass the exact `site` returned by `connection_status` for site-specific operations. Give each change a unique `request_id`. Reuse it only for the same intent. A queued ticket still needs approval. A read may return sensitive data.

| Discovery profile | Tools |
| --- | ---: |
| `workflow` | 39 |
| `compact` | 17 |
| `content` | 51 |
| `design` | 58 |
| `operations` | 50 |
| `full` | 114 |

## Connection, discovery and approvals

| Tool | Action | Purpose | Also listed in |
| --- | --- | --- | --- |
| `connection_status` | Read | List configured WordPress sites. Use the exact site identifier for all calls. Use site_info to verify live access. | workflow, compact, content, design, operations |
| `site_info` | Read | Live site and theme. Long responses use result_page. | workflow, compact, content, design, operations |
| `check_approval_status` | Read | Check a WordPress approval ticket. | workflow, compact, content, design, operations |
| `site_inventory` | Read | Versioned projection. input.fields list of language, theme, builders, dependencies, types, routes, files. input.directory selects a theme subdirectory, cursor and limit page that projection. Send version to check for changes. | workflow, content, design, operations |
| `connector_status` | Read | Live identity, version, capabilities, expiry and site policy. | workflow, compact, content, design, operations |
| `approval_status` | Read | Look up a request by its original RPC request_id. | workflow, compact, content, design, operations |
| `capabilities` | Read | Find tools and required arguments. Use query for a name or group. Use offset for next page. | workflow, compact, content, design, operations |
| `diagnose` | Read | Probe WordPress, key, capabilities and optional independent host. | workflow, compact, content, design, operations |
| `approval_readback` | Read | Read a ticket and, only if applied, a fresh target. Supply path and optional query for CSS, id and query for Elementor or route for one post/page. Compare values. | workflow, compact, content, design, operations |
| `result_page` | Read | Get the next private page of a large result by handle. | workflow, compact, content, design, operations |
| `recent_activity` | Read | Latest operation metadata only, for one site. | workflow, operations |

## Content, pages and documents

| Tool | Action | Purpose | Also listed in |
| --- | --- | --- | --- |
| `read_content` | Read | Read an allowed REST route. Prefer params._fields. | workflow, compact, content, design, operations |
| `change_content` | Request | POST posts or pages only. New defaults to draft. Ticket means pending. | workflow, compact, content, design, operations |
| `audit_page` | Read | Inspect a public page or post. | content |
| `get_page_html` | Read | Rendered body of a published post or page. | content |
| `content_types` | Read | Show core and custom post types with their REST collection routes. | content |
| `elementor_read` | Read | Read an Elementor document and its content hash. | content, design |
| `elementor_edit` | Request | Update settings of one Elementor element by element ID. Supply JSON object input. | workflow, content, design |
| `elementor_layout` | Request | Replace an existing Elementor layout using input.elements and a current document hash. | content, design |
| `elementor_restore` | Request | Restore the last FIXVIBE Elementor layout backup, checking current document digest. | content, design |
| `elementor_widgets` | Read | List available Elementor widget names. | content, design |
| `link_edit` | Request | Edit one unique internal link in stored post HTML. Use exact plain anchor text, before and after paths. Empty before adds, empty after removes a simple link. Requires document_slice hash. | content |
| `document_slice` | Read | Read a short section of an editable document. input.kind text, html, elementor or blocks. input.query, start and limit optional. | workflow, compact, content, design, operations |
| `block_edit` | Request | Edit one uniquely identified Gutenberg block text fragment. Path example 0.1. Preserve block delimiters and attributes. | content |
| `text_edit` | Request | Replace one unique visible plain-text fragment using the source hash from document_slice kind text. Requires revisions. | content |

## Images and media

| Tool | Action | Purpose | Also listed in |
| --- | --- | --- | --- |
| `search_images` | Read | Find images in the site media library. | content |
| `upload_media` | Request | Upload a base64 encoded JPEG, PNG, GIF or WebP to the media library. | content |
| `search_online` | Read | Search Wikimedia Commons images and license metadata. Check rights before use. | — |
| `import_image` | Request | Import a Wikimedia Commons image by file title with source metadata. | content |
| `media_import` | Request | Import an operator-approved temporary image handle into the public media library after local review. No filenames or URLs. | content |
| `media_edit` | Request | Update image alt, title or caption with a media_summary digest. | content |
| `media_summary` | Read | Find image IDs, titles and dimensions. Limit 20. | workflow, compact, content, design, operations |
| `media_webp` | Request | Create a WebP sibling of a local media item with media_summary digest. | content |
| `media_attach` | Request | Set a local image as a featured image using media_summary digest and input.post_id, input.previous_id. | content |

## SEO, languages, stores and users

| Tool | Action | Purpose | Also listed in |
| --- | --- | --- | --- |
| `seo_read` | Read | Read provider, stored SEO overrides, locale and translation IDs. Verify final head tags separately. | content |
| `seo_edit` | Request | Edit Yoast or Rank Math input.title, description, focus_keyword, same-origin canonical URL, robots (index/noindex, follow/nofollow), og_title, og_description, twitter_title, twitter_description. Rank Math also supports twitter_use_facebook (on/off). Empty string clears an override. | content |
| `shop_read` | Read | Minimal WooCommerce product or order projection. | content |
| `shop_edit` | Request | Request inventory, product price, product name or order note edits against a fresh hash. | content |
| `member_read` | Read | WordPress user ID, public display name and roles. | content |
| `member_role` | Request | Assign one editable non-administrator role with administrator review. | content |
| `redirect_list` | Read | Read same-site rules, statuses and digest. Optional input.offset from 0, input.limit 1 to 50. | content |
| `redirect_save` | Request | Set a local redirect between public paths. Optional integer input.status 301, 302 (default), 307 or 308. Use empty target and status 410 for Gone, empty target without status to delete. | content |
| `translation_link` | Request | Associate existing Polylang posts using input language to ID map with seo_read hash. | content |

## Theme files, CSS and drafts

| Tool | Action | Purpose | Also listed in |
| --- | --- | --- | --- |
| `list_files` | Read | Active theme source paths. Optional substring filter. | design |
| `read_file` | Read | Read a theme text file and its SHA256. | design |
| `search_files` | Read | Find literal text in active theme files. | workflow, design |
| `get_file_outline` | Read | Find declarations in a theme file. | design |
| `write_file` | Request | Propose CSS, JS, HTML, JSON or TXT. Use sha256 from read_file or new. Requires approval. | design |
| `edit_file` | Request | Propose one unique exact theme text replacement. Existing PHP goes through the WordPress editor. Requires approval. | workflow, design |
| `delete_file` | Request | Propose removal of a non-PHP theme text file. Requires approval. | design |
| `activate_theme` | Request | Request activation of an installed theme by stylesheet slug. | design |
| `create_draft_theme` | Request | Stage replacement Additional CSS for active theme, not a full theme clone. | design |
| `get_preview_url` | Read | Administrator-only preview of staged CSS. | — |
| `publish_draft_theme` | Request | Submit staged Additional CSS for approval. Supply the entire staged css again. | design |
| `delete_draft_theme` | Request | Discard staged CSS. | design |
| `clone_theme` | Request | Copy active stylesheet directory and theme settings to an isolated installed theme. Single site only. | workflow, design |
| `create_classic_theme` | Request | Create a minimal classic theme as an inactive draft. | design |
| `theme_status` | Read | Live and draft versions, rollback target and optional php_draft.slug for inert PHP editing. Publish PHP only in the WordPress FIXVIBE panel. | workflow, design |
| `draft_list` | Read | List text files for the exact draft slug. | workflow, design |
| `draft_read` | Read | Read an isolated draft file with hash. | workflow, design |
| `draft_write` | Request | Create (sha256 new) or fully replace draft text. PHP requires the private php_draft.slug and administrator consent. | workflow, design |
| `draft_edit` | Request | Replace one exact match in draft text. For existing PHP use only php_draft.slug from theme_status. Never executes PHP. | workflow, design |
| `draft_delete` | Request | Delete draft text by hash. PHP requires the private php_draft.slug and administrator consent. | workflow, design |
| `publish_theme` | Request | Switch to the reviewed draft slug and version. Retains previous theme. | workflow, design |
| `restore_theme` | Request | Switch back to previous slug using current live version. | workflow, design |
| `discard_theme` | Request | Remove an unpublished FIXVIBE draft by slug and version. | design |
| `list_backups` | Read | List saved file versions for the active theme. | design |
| `restore_file` | Request | Restore a backed up non-PHP file. Supply backup digest and current hash or new. | workflow, design |
| `install_theme` | Request | Install a theme from WordPress.org by slug without activating. | design |
| `snippet_list` | Read | List managed CSS snippets and hashes. | content, design |
| `snippet_save` | Request | Store or update an inactive site CSS snippet. Use current hash or new. | content, design |
| `snippet_state` | Request | Enable, disable or delete one CSS snippet. | content, design |
| `read_slice` | Read | Read bounded active theme text. Optional input.start is one-based, input.limit lines, input.query literal, input.offset bytes on long lines. | workflow, compact, content, design, operations |
| `selective_patch` | Request | Approve one unique, nonempty CSS, JS, HTML, JSON or text replacement against a SHA256 base. Preserves unrelated edits. | workflow, compact, content, design, operations |
| `undo_patch` | Request | Reverse an approved patch by change_id without replacing unrelated changes. | workflow, compact, content, design, operations |
| `php_draft_request` | Read | Get private PHP draft access instructions or the existing administrator grant. Does not grant access. | workflow, design |
| `php_draft_slice` | Read | Read 4096 bytes of approved PHP text. Continue with next_offset and sha256. | workflow, design |
| `php_draft_patch` | Request | Replace one unique match in an approved PHP draft. | workflow, design |
| `draft_batch` | Request | Atomic PHP draft. input.changes is an array of up to 32 objects with op write/edit/delete/rename, path, sha256 and content, before+after or to. New files use sha256 new. | workflow, design |
| `locate_source` | Read | Search theme files and fetch a slice with hash for the first match. | workflow, compact, content, design, operations |

## WordPress administration and extensions

| Tool | Action | Purpose | Also listed in |
| --- | --- | --- | --- |
| `discover_abilities` | Read | List registered WordPress abilities. | operations |
| `get_ability_info` | Read | Get input schema for a registered ability. | operations |
| `run_ability` | Request | Request local approval for a WordPress ability with object input. | operations |
| `load_skill` | Read | Read a workflow guide. Names: content, design, media. Write keys can use list or a saved site guide name. | operations |
| `save_skill` | Request | Save a plain text site workflow after approval. Name in lowercase ASCII, numbers, underscores or dashes. | operations |
| `run_wp_cli` | Read | Native read-only equivalents only: core version, theme list, plugin list, post list, user count, option get blogname. | operations |
| `flush_cache` | Request | Request a WordPress object cache flush. | operations |
| `rest_api` | Request | Request an approved POST, PUT, PATCH or DELETE on supported WordPress core routes including content, plugins, settings, widgets, navigation and global styles. Use read_content for GET. A ticket is not a completed change. | content |
| `package_update` | Request | Update an installed plugin or theme to the release offered by WordPress. Use kind plugin or theme and installed plugin filename or stylesheet slug. | operations |
| `rest_routes` | Read | List core REST routes plus site administrator enabled plugin namespaces. | operations |
| `extension_read` | Read | GET an administrator-enabled plugin REST resource. | content |
| `extension_change` | Request | Propose a change on an administrator-enabled REST namespace. | content |
| `maintenance` | Request | Request one native operation: rewrite flush, transient clean, comment trash, comment approve, post trash, post restore, revision restore. Supply id for record operations. | operations |
| `memory_read` | Read | Read selected site conventions and their current hash. Optional comma-separated field names. | operations |
| `memory_write` | Request | Merge approved plaintext site notes by hash. Input keys brand, language, fonts, protected, design, decisions. | operations |
| `plugin_slice` | Read | Read approved plugin text with a line range. Use plugin slug and relative path. | design, operations |
| `plugin_patch` | Request | Change non-PHP plugin assets in an explicitly permitted plugin using an exact match and hash. | design, operations |

## Staged work across sites

| Tool | Action | Purpose | Also listed in |
| --- | --- | --- | --- |
| `fleet_status` | Read | Check versions and management access of named sites. | workflow, operations |
| `fleet_request` | Request | Start a staged batch. First site only, then use fleet_continue after approval. | operations |
| `fleet_progress` | Read | Inspect an existing batch by job_id. | operations |
| `fleet_continue` | Request | Resume the next site after checking the previous approval. | operations |
| `fleet_cancel` | Request | Stop scheduling further sites. Does not revoke submitted tickets. | operations |

## Independent recovery and visual checks

| Tool | Action | Purpose | Also listed in |
| --- | --- | --- | --- |
| `host_status` | Read | Probe the independently configured recovery service. | workflow, operations |
| `host_inventory` | Read | Read registered recovery inventory. | operations |
| `host_history` | Read | Inspect recent independent recovery receipts. | operations |
| `host_health` | Read | Check the monitored site via its independent host service. | operations |
| `host_snapshot` | Request | Request a protected asset backup. | operations |
| `host_restore` | Request | Request a version-checked restore subject to host approval. | operations |
| `host_deploy` | Request | Stage an operator-registered plugin ZIP with host approval. | operations |
| `host_rollback` | Request | Request rollback of a registered operation. | operations |
| `host_db_snapshot` | Request | Request a database snapshot. | operations |
| `host_db_restore` | Request | Request database recovery subject to operator review. | operations |
| `host_cache_purge` | Request | Request purge on a registered cache target. | operations |
| `visual_check` | Request | Run independent remote QA on a pre-registered page, phase before, after or rollback. | workflow, design, operations |
