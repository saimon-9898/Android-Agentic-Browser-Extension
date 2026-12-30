# Publishing on Mozilla Add-ons (AMO)

Two distribution forms are built from the same source (`src/main.ts` + `src/snapshot.ts`):

| Artifact | Make it | For |
|---|---|---|
| `dist/opencode-assist.user.js` | `pnpm run build` | Userscript managers (Violentmonkey/Tampermonkey) — unchanged workflow |
| `dist/android-agentic-browser-extension-1.1.0-firefox.zip` | `pnpm run build` | **Upload to addons.mozilla.org** |
| `dist/firefox/` | `pnpm run build` | Load unpacked locally (`about:debugging`, `web-ext run`) |

## Build & lint

```bash
pnpm install
pnpm run build        # userscript + dist/firefox/ + AMO zip
pnpm run check        # syntax-check build script, background, options, content bundle
pnpm dlx web-ext lint --source-dir dist/firefox   # AMO linter (no local install needed)
```

Expected lint result: **no errors** (2 `UNSAFE_VAR_ASSIGNMENT` warnings for the static
innerHTML templates remain — see reviewer notes). The manifest declares
`data_collection_permissions.required: ["websiteContent"]` because selected page
content is transmitted to the user's local OpenCode server at the user's request;
nothing is collected by the developer.

## Test before submitting

Desktop (unsigned, local only):

```bash
pnpm dlx web-ext run --source-dir dist/firefox
# or: firefox → about:debugging#/runtime/this-firefox → Load Temporary Add-on… → dist/firefox/manifest.json
```

Android: unsigned add-ons can't be installed permanently on Firefox for Android;
install this signed build from its AMO listing once published (or use a Nightly/debug build).

Manual test with a local OpenCode server running (`opencode serve`, loopback):

1. Open the extension options (Add-ons → A2BE → Preferences), set username/password
   if your server requires one, or leave the base URL empty for auto-discovery.
2. Open any page → tap the floating ✨ button → **Draw area** → type a command → **Send**.
3. Verify the on-page reply. Also test **Both** and **OpenCode** modes check the session in OpenCode.

## Submit to AMO

1. Create / sign in to an account at <https://addons.mozilla.org/developers/>.
2. **Submit a New Add-on** → upload `dist/android-agentic-browser-extension-<version>-firefox.zip`
   (manifest `version` and `package.json` `version` must match; bump both, plus `src/meta.txt`).
3. Fill the listing: summary, description, category (e.g. *Productivity*), tags, homepage/support URLs
   (this GitHub repo), license (**ISC**), and privacy policy (text below is ready to paste).
4. Paste the **Notes to reviewers** below, then submit for review. AMO signs the build;
   the signed `.xpi` is what Android/desktop users install.
5. For updates: bump the version in all three files, rebuild, upload the new zip as a new version.

> The extension ID in `extension/manifest.json`
> (`a2be-opencode-assist@saimon-9898.github.io`) must **never change** after the first
> submission — AMO/updates key off it. Change it only *before* the first submission if
> you prefer your own domain/email-shaped ID, and update `.web-extension-id` to match.

## Notes to reviewers (paste verbatim)

```text
A2BE — OpenCode Assist is a Firefox WebExtension (MV3) converted from the
project's userscript. Source: src/main.ts + src/snapshot.ts bundled by
build.mjs (esbuild, NOT minified for the extension so this file is readable:
dist/firefox/content.js). extension/background.js is hand-written and
auditable in ~50 lines. No remote code is loaded or executed; no eval /
new Function; no third-party requests.

WHY <all_urls> CONTENT SCRIPT: the add-on's sole purpose is to draw a
selection rectangle on whatever page the user is viewing. It injects one
content script at document_idle on *://*/* (no iframes).

NETWORK USE IS LOOPBACK-ONLY: content.js never fetches directly. It sends
runtime messages to extension/background.js, which fetches only
http://127.0.0.1:<port>/api/... or http://localhost:<port>/api/... with
credentials omitted, and returns the response. host_permissions are limited
to those two loopback origins. The destination is the user's own local
OpenCode server; the user initiates every request by drawing an area and
pressing Send.

CREDENTIALS: none are hardcoded (earlier builds shipped a default local
password; removed in 1.1.0 — users now enter their own in the options page
or the on-page panel). Credentials are kept in browser.storage.local only
(never page localStorage) and sent only to the loopback server above.

DATA: only what the user selects (extracted visible text, page title/URL,
and a canvas snapshot of the selected region) plus the user's typed command
are sent, and only to the user's local OpenCode server. No analytics, no
accounts, no remote storage.

innerHTML: the panel/draw-layer templates are static strings with inline
SVG icons only — no user or page data is interpolated into them; all page
content is inserted with textContent. Expected linter warnings about
innerHTML and the broad content-script match are intentional (see above).

TESTING: run a local OpenCode server (opencode serve), open the options
page and optionally set the password/port, then on any page use the
floating button → Draw area → type a command → Send.
```

## Privacy policy text (listing)

```text
A2BE — OpenCode Assist runs entirely on your device. When you draw an area
on a page and press Send, the visible text and a snapshot image of that
area, the page title/URL, and your command are sent only to the OpenCode
server you configure on 127.0.0.1/localhost (typically the OpenCode CLI
running on this device). No data is sent to the developer or any third
party, and there is no analytics or tracking. Settings (including an
optional server password you enter) are stored locally in your browser
via storage.local and never leave the device except as the Authorization
header to your own local server.
```

## Known linter warnings (not blockers)

- `UNSAFE_VAR_ASSIGNMENT` (innerHTML) — static templates only, see reviewer notes.
- Broad `*://*/*` content-script match — required by design, see reviewer notes.
- The userscript build (`dist/opencode-assist.user.js`) is **not** part of the
  submitted zip; only `dist/firefox/` contents are uploaded.

## Security note on old versions

Versions ≤ 1.0.3 shipped a default local OpenCode password in source.
It was removed in 1.1.0, but anyone with the old repo history can still
read it: **rotate that password** on any device where it was used, and do
not reuse it. The old value remains in git history and must be treated
as compromised.

## Build flavors: store vs local (live control)

`pnpm run build` produces both: the **local** flavor (`dist/firefox/`, eye/live-view
enabled, Rust bridge on port 4098) and the **store** flavor (`dist/firefox-store/`,
`*-firefox-store.zip`) where live control is disabled — no eye button is rendered and
the background page has no bridge stream (the guarded live code path is inert). **Submit the store zip to AMO**; the local flavor is
for sideloaded use on your own machine. Live control additionally requires a bridge
token (options page), pauses for sensitive actions until confirmed, never fills
password fields, stays off on blocked hosts, and auto-disables after 5 idle minutes.
