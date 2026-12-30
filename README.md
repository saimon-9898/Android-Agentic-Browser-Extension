<div align="center">

# A2BE — Android Agentic Browser Extension

**Turn any Android browser into an agentic AI workspace.**  
Draw a region on any webpage, ask a question, and get an answer grounded in what you selected.

[![License: ISC](https://img.shields.io/badge/License-ISC-blue.svg)](./LICENSE)
[![Platform](https://img.shields.io/badge/platform-Android%20%7C%20Termux-3DDC84?logo=android&logoColor=white)](#requirements)
[![Userscript + Firefox extension](https://img.shields.io/badge/type-userscript%20%2B%20Firefox%20extension-orange)](#install)
[![Built with esbuild](https://img.shields.io/badge/built%20with-esbuild-FFCF00?logo=esbuild&logoColor=000)](https://esbuild.github.io/)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](./CONTRIBUTING.md)

<br/>

> **A2BE** (Android Agentic Browser Extension) is a lightweight userscript that brings agentic, on-screen AI assistance to Android browsers.  
> It captures the *exact* region you point at — DOM text + a rendered visual snapshot — and sends it to a local [OpenCode](https://opencode.ai) agent for context-aware answers.

</div>

---

## Why A2BE?

Most "AI browser assistants" assume a desktop, a cloud backend, and full browser-extension APIs. On Android, that's rarely an option.

**A2BE** takes a different path:

- **Works where Android users actually are** — as a Firefox extension (MV3) *or* as a userscript inside mobile browsers (Firefox Android + userscript managers, etc.).
- **Agentic, not just chat** — it talks to a local OpenCode agent, so the answer can live in your agent workflow (overlay, session, or both).
- **Grounded in what you see** — you select a region; A2BE extracts real DOM text and renders a visual snapshot of that region, so the model gets the right context.
- **Local-first** — requests go to your local OpenCode server on `127.0.0.1`. No third-party relay baked in.

---

## ✨ Features

- **🎯 Draw-to-ask** — tap the floating button, drag a rectangle over any part of a page, type your question.
- **🧠 Agentic replies** — sends your prompt + page context to a local OpenCode agent and returns the answer.
- **🖼️ Visual + textual context** — captures both extracted DOM text *and* a canvas-rendered snapshot of the selected region (`selection.png`).
- **🪟 Three delivery modes**
  - **Both** — show the answer in the on-page overlay *and* post it to your OpenCode session.
  - **Overlay** — keep it on the page (uses a dedicated "Browser Assist" session).
  - **OpenCode** — send directly into your active OpenCode session.
- **🫧 Glass UI** — small floating action button + lightweight liquid-glass panel that stays out of the way.
- **📱 Android-first** — designed for on-device use with Termux + local OpenCode.
- **👁 Live view (eye toggle)** — when on, your local agent can fetch the live tab (screen text, screenshot, indexed elements) and click / fill / press / scroll / navigate it, via a &lt;100 ms local push bridge. Off by default; allowlisted actions only, never arbitrary script execution.
- **🔌 Zero backend of your own** — just a userscript + your local OpenCode server.
- **⚡ Tiny build** — single bundled userscript (`dist/opencode-assist.user.js`) and a signed-extension-ready Firefox package (`dist/android-agentic-browser-extension-<version>-firefox.zip`), both built with esbuild.

---

## Demo

> 📸 **Add a demo GIF/video here** (a 10–20s screen recording sells this project better than anything).
>
> Suggested demo flow: open a page → tap the A2BE button → draw a region → ask "what is this?" → see the overlay answer.

<!--
Drop a GIF here once you record one:
<p align="center">
  <img src="./docs/demo.gif" alt="A2BE demo" width="360" />
</p>
-->

---

## How it works

```
┌──────────────────────────────┐
│  Web page (any site)         │
│  ┌───────────────┐           │
│  │  Selected      │  ← you draw a region
│  │  region        │
│  └───────────────┘           │
│          │                   │
│   [A2BE floating button]     │
└──────────┬───────────────────┘
           │  DOM text + rendered snapshot + prompt
           ▼
┌──────────────────────────────┐
│  Local OpenCode server       │
│  http://127.0.0.1:<port>     │
│  /api/session /api/message   │
└──────────┬───────────────────┘
           │  agent reply
           ▼
┌──────────────────────────────┐
│  Overlay answer on the page  │
│  (and/or your OpenCode chat) │
└──────────────────────────────┘
```

1. **Select** — A2BE captures the rectangle you draw.
2. **Extract** — it pulls visible text from the DOM inside that rectangle and renders a visual snapshot to a canvas.
3. **Prompt** — it builds a structured prompt (page title/URL + your command + extracted text + `selection.png`).
4. **Send** — it posts the message to a local OpenCode session via the local API.
5. **Reply** — it polls for the assistant response and displays it in the overlay.

---

## Requirements

- **Android** device (primary target)
- **[Termux](https://termux.dev/)** (recommended runtime for the local agent)
- **[OpenCode](https://opencode.ai)** running locally on the device (A2BE auto-discovers common local ports)
- Either the **Firefox extension** (Firefox ≥ 140 on desktop, ≥ 142 on Android — the floor set by AMO's `data_collection_permissions`; signed builds install normally on Firefox for Android), or a browser that supports userscripts, e.g.:
  - **Firefox for Android** + a userscript manager (Violentmonkey / Tampermonkey-compatible)
  - Any Android browser setup that can run userscripts

> A2BE is built for the "local agent on Android" workflow, but the userscript itself is plain browser JS and can be adapted.

---

## Install

### Option A — Firefox extension (Mozilla Add-ons)

The submission-ready package is produced by `pnpm run build`:

- `dist/android-agentic-browser-extension-<version>-firefox.zip` — upload to
  [addons.mozilla.org](https://addons.mozilla.org/developers/) to publish (see [MOZILLA.md](./MOZILLA.md)
  for the full checklist, reviewer notes, and privacy text).
- `dist/firefox/` — load unpacked locally: Firefox → `about:debugging#/runtime/this-firefox`
  → **Load Temporary Add-on…** → `dist/firefox/manifest.json`
  (or `pnpm dlx web-ext run --source-dir dist/firefox`).

Then set your local server credentials in the extension options page
(Add-ons → A2BE → Preferences) or in the on-page panel's password field —
nothing is hardcoded. Once AMO signs a release, Firefox for Android can
install that signed build directly from the listing.

### Option B — Install the built userscript (quickest)

1. Make sure your local OpenCode server is running on your Android device.
2. Install a userscript manager in your mobile browser.
3. Install the userscript from the built file:
   - [`dist/opencode-assist.user.js`](./dist/opencode-assist.user.js) (raw/install from your host)
4. Open any webpage — you should see the **A2BE** floating glass button.

### Option C — Serve locally (dev-friendly)

The userscript metadata points at a local URL by default:

```
@downloadURL  http://127.0.0.1:8787/opencode-assist.user.js
@updateURL    http://127.0.0.1:8787/opencode-assist.user.js
```

Serve `dist/opencode-assist.user.js` on port `8787` from your device, then install/update from that URL inside your userscript manager.

---

## Build from source

```bash
# clone
git clone https://github.com/saimon-9898/android-agentic-browser-extension.git
cd android-agentic-browser-extension

# install deps
pnpm install
# or: npm install

# build
pnpm run build
# or: npm run build
```

Build output:

```
dist/opencode-assist.user.js                                  # userscript (minified)
dist/firefox/                                                 # unpacked Firefox extension
dist/android-agentic-browser-extension-<version>-firefox.zip  # package for addons.mozilla.org
```

The build bundles `src/main.ts` + `src/snapshot.ts` with esbuild (IIFE) and prepends the userscript metadata from `src/meta.txt` for the userscript. The extension bundle is intentionally **not minified** (AMO reviewers read the submitted code). Either artifact can be built alone: `pnpm run build:userscript` / `pnpm run build:extension`. Validate before submitting with `pnpm run check` and `pnpm dlx web-ext lint --source-dir dist/firefox` — see [MOZILLA.md](./MOZILLA.md).

---

## Usage

1. Open any web page.
2. Tap the **floating A2BE button**.
3. **Draw** a rectangle over the area you care about (or pick full-page mode where available).
4. Type a command, for example:
   - *"What's this?"*
   - *"Summarize this section."*
   - *"What error does this page show, and which colors are visible?"*
   - *"Extract the key details from this product card."*
5. Choose where the answer goes: **Both / Overlay / OpenCode**.
6. Read the reply in the on-page glass panel.

### Live view (eye button)

Tap the **eye** in the panel header to let your local agent work in the open tab in real time. It polls nothing when idle: run the bundled Rust bridge (`rustc -O tools/live-bridge/server.rs -o tools/live-bridge/a2be-live-bridge && ./tools/live-bridge/a2be-live-bridge`, port 4098) and commands are pushed to the tab in milliseconds (`POST localhost:4098/cmd {"id":"1","action":"screen"}` → ack at `GET localhost:4098/reports`). Full results (including screenshots) also land in the `A2BE Live Control` OpenCode session. Allowed actions: `screen`, `screenshot`, `click`, `fill`, `press`, `scroll`, `navigate` — addressed by element index/text/selector from the last screen fetch. Actions are human-paced by default (smooth scroll, pointer approach, per-character typing; `"fast":true` skips pacing for trusted local pages). If a page shows Cloudflare/human verification, commands pause until you pass it yourself in the tab — the extension never solves or bypasses challenges, and it needs no Firefox settings changes. Toggling the eye off stops everything immediately. Local/sideloaded builds only — see the AMO note in [MOZILLA.md](./MOZILLA.md).

---

## Configuration

A2BE connects to a local OpenCode server.

| Setting | Default | Where |
|---|---|---|
| API base discovery | auto-probes `127.0.0.1` common ports (`49374`, `4096`, ... ) | panel / extension options |
| Server base URL | empty = auto-discover; set `http://127.0.0.1:<port>` to pin one | extension options (`api_base`) |
| Ports to probe | built-in list, then a narrow scan | extension options (`oc_ports`) |
| Auth | HTTP Basic, **no hardcoded password** — enter your own (empty = no auth header) | on-page panel password field or extension options (`oc_password`, `oc_user`) |
| Download/update URL (userscript only) | `http://127.0.0.1:8787/opencode-assist.user.js` | `src/meta.txt` |

> **Security note (changed in 1.1.0):** earlier builds shipped a default local password in source. That value was removed — you now supply your own credentials in the panel/options — but it remains readable in old git history, so **rotate it** anywhere it was used and treat it as compromised. Settings are stored in `browser.storage.local` (extension) or GM storage (userscript), never in a page's `localStorage`. Never point this at an untrusted remote endpoint: only `127.0.0.1`/`localhost` servers are accepted.

---

## Project structure

```text
.
├── src/
│   ├── main.ts        # Entry (userscript + content script): UI, selection, OpenCode client, prompt/response flow
│   ├── snapshot.ts    # Region renderer: draws DOM/text/boxes/images onto a canvas snapshot
│   └── meta.txt       # Userscript metadata block (==UserScript==)
├── extension/
│   ├── manifest.json  # Firefox MV3 manifest (AMO)
│   ├── background.js  # Loopback-only fetch proxy for the content script
│   ├── options.html/.css/.js  # Settings page (credentials, server, ports)
│   └── icons/         # 48px + 128px extension icons
├── dist/
│   ├── opencode-assist.user.js  # Built, installable userscript
│   ├── firefox/                 # Built, unpacked Firefox extension (load locally / lint)
│   └── *.zip                    # Package to upload to addons.mozilla.org
├── MOZILLA.md         # AMO submission checklist + reviewer notes + privacy text
├── build.mjs          # esbuild bundler (userscript + extension + zip)
├── package.json
├── CONTRIBUTING.md
└── LICENSE
```

---

## Architecture notes

- **No DOM cloning / no iframe snapshotting.** The snapshot renderer (`src/snapshot.ts`) paints an approximation of the selected region directly onto a canvas (backgrounds, borders, text ranges, images/form controls where safe) so it works in sandboxed/Xray userscript worlds.
- **Transport per build.** Userscript: `GM_xmlhttpRequest` when available, else `fetch`. Extension: the content script messages `extension/background.js`, which only fetches `http://127.0.0.1|localhost/api/...` (credentials omitted) — the whole network surface is that one small file.
- **Session-aware.** Reuses a dedicated `Browser Assist` session for overlay-only mode and the user's active session for OpenCode/both modes.
- **Resilient server discovery.** Probes cached/base ports first, then scans a local port range to find the running OpenCode instance.

---

## Privacy & security

- A2BE sends the **selected region's extracted text**, **page title/URL**, your **prompt**, and (when available) a **rendered snapshot image** to the **local OpenCode server** you configure.
- By default it targets `127.0.0.1` only.
- No password is hardcoded (since 1.1.0). The password shipped in ≤1.0.3 remains in git history — **rotate it** wherever it was used.
- Review the code before installing. This repo is intentionally small and auditable, and the extension build is submitted unminified for AMO review.

---

## Roadmap

- [x] Settings UI: server password in the overlay; URL/ports/credentials in the extension options page
- [ ] Modelepicker inside the overlay
- [ ] One-tap "explain this error" / "summarize" quick actions
- [ ] Better element picker (DOM node highlight) in addition to rectangle draw
- [ ] Optional redaction rules before sending page content
- [ ] Screenshot/GIF demo in README
- [ ] CI build + release artifact
- [ ] More Android browser / userscript-manager compatibility notes

Ideas welcome — open an issue.

---

## Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](./CONTRIBUTING.md) before opening a PR.

Good first contributions:

- improve region snapshot fidelity
- add configurable settings UI
- harden OpenCode API compatibility across versions
- improve Android browser compatibility
- write tests / smoke-test scripts
- record a demo GIF for the README

---

## Keywords

`android` · `agentic-ai` · `browser-assistant` · `userscript` · `opencode` · `termux` · `firefox-android` · `on-device-ai` · `llm` · `screen-assist` · `web-automation`

---

## License

[ISC](./LICENSE)

---

<div align="center">

**If A2BE is useful to you, consider starring the repo** — it helps other Android + agentic-AI builders find it.

</div>
