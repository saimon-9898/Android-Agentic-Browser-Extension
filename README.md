<div align="center">

# A2BE — Android Agentic Browser Extension

**Turn any Android browser into an agentic AI workspace.**  
Draw a region on any webpage, ask a question, and get an answer grounded in what you selected.

[![License: ISC](https://img.shields.io/badge/License-ISC-blue.svg)](./LICENSE)
[![Platform](https://img.shields.io/badge/platform-Android%20%7C%20Termux-3DDC84?logo=android&logoColor=white)](#requirements)
[![Userscript](https://img.shields.io/badge/type-userscript-orange)](#install)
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

- **Works where Android users actually are** — as a userscript inside mobile browsers (Firefox Android + userscript managers, etc.).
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
- **🔌 Zero backend of your own** — just a userscript + your local OpenCode server.
- **⚡ Tiny build** — single bundled userscript (`dist/opencode-assist.user.js`) built with esbuild.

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
- A browser that supports userscripts, e.g.:
  - **Firefox for Android** + a userscript manager (Violentmonkey / Tampermonkey-compatible)
  - Any Android browser setup that can run userscripts

> A2BE is built for the "local agent on Android" workflow, but the userscript itself is plain browser JS and can be adapted.

---

## Install

### Option A — Install the built userscript (quickest)

1. Make sure your local OpenCode server is running on your Android device.
2. Install a userscript manager in your mobile browser.
3. Install the userscript from the built file:
   - [`dist/opencode-assist.user.js`](./dist/opencode-assist.user.js) (raw/install from your host)
4. Open any webpage — you should see the **A2BE** floating glass button.

### Option B — Serve locally (dev-friendly)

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
dist/opencode-assist.user.js
```

The build bundles `src/main.ts` + `src/snapshot.ts` with esbuild (IIFE, minified) and prepends the userscript metadata from `src/meta.txt`.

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

---

## Configuration

A2BE connects to a local OpenCode server.

| Setting | Default | Where |
|---|---|---|
| API base discovery | auto-probes `127.0.0.1` common ports (`49374`, `4096`, ... ) | `src/main.ts` |
| Auth | HTTP Basic (`opencode` + local default password) | `src/main.ts` |
| Download/update URL | `http://127.0.0.1:8787/opencode-assist.user.js` | `src/meta.txt` |

> **Security note:** the default password is intended for a **local, on-device** OpenCode server. If you expose your server beyond localhost, change credentials and review the script's auth settings. Never point this at an untrusted remote endpoint.

To change the server/password/ports, edit:

- `src/main.ts` → `OC_USER`, `OC_PASSWORD`, `OC_PRIMARY_PORTS`
- `src/meta.txt` → `@downloadURL`, `@updateURL`, `@connect`

Then rebuild with `pnpm run build`.

---

## Project structure

```text
.
├── src/
│   ├── main.ts        # Userscript entry: UI, selection, OpenCode client, prompt/response flow
│   ├── snapshot.ts    # Region renderer: draws DOM/text/boxes/images onto a canvas snapshot
│   └── meta.txt       # Userscript metadata block (==UserScript==)
├── dist/
│   └── opencode-assist.user.js  # Built, installable userscript
├── build.mjs          # esbuild bundler (IIFE, minified, prepends metadata)
├── package.json
├── CONTRIBUTING.md
└── LICENSE
```

---

## Architecture notes

- **No DOM cloning / no iframe snapshotting.** The snapshot renderer (`src/snapshot.ts`) paints an approximation of the selected region directly onto a canvas (backgrounds, borders, text ranges, images/form controls where safe) so it works in sandboxed/Xray userscript worlds.
- **GM + fallback transport.** Uses `GM_xmlhttpRequest` when available, falls back to `fetch` for harness/testing environments.
- **Session-aware.** Reuses a dedicated `Browser Assist` session for overlay-only mode and the user's active session for OpenCode/both modes.
- **Resilient server discovery.** Probes cached/base ports first, then scans a local port range to find the running OpenCode instance.

---

## Privacy & security

- A2BE sends the **selected region's extracted text**, **page title/URL**, your **prompt**, and (when available) a **rendered snapshot image** to the **local OpenCode server** you configure.
- By default it targets `127.0.0.1` only.
- The script includes a local default password for the default on-device OpenCode setup — **treat it as a local-dev secret** and change it for any non-local / shared setup.
- Review the code before installing any userscript. This repo is intentionally small and auditable.

---

## Roadmap

- [ ] Settings UI (server URL / port / credentials / model) inside the overlay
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
