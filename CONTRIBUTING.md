# Contributing to A2BE

Thanks for your interest in contributing to **A2BE (Android Agentic Browser Extension)**.

A2BE is a small, auditable userscript that brings agentic on-screen assistance to Android browsers. Contributions that improve reliability, compatibility, UX, and safety are especially welcome.

## Ways to contribute

- **Bug reports** — include device, Android version, browser, userscript manager, OpenCode version, and reproduction steps.
- **Compatibility reports** — what browser/userscript-manager combo works (or doesn't) on Android.
- **Code fixes** — snapshot accuracy, selection UX, OpenCode API compatibility, error handling.
- **Docs** — setup guides, screenshots/GIF demos, troubleshooting.
- **Feature proposals** — open an issue first for larger changes so we can align on scope.

## Development setup

### Prerequisites

- Node.js 18+ (or newer)
- pnpm (recommended) or npm
- A browser with a userscript manager for testing
- (Optional, for end-to-end testing) OpenCode running locally

### Local build

```bash
git clone https://github.com/saimon-9898/android-agentic-browser-extension.git
cd android-agentic-browser-extension
pnpm install
pnpm run build
```

The build produces:

```text
dist/opencode-assist.user.js
```

### Project layout

- `src/main.ts` — main userscript logic (UI, region selection, OpenCode client, prompt/response flow)
- `src/snapshot.ts` — renders the selected region to a canvas snapshot
- `src/meta.txt` — userscript metadata block
- `build.mjs` — esbuild bundler

## Making changes

1. **Fork** the repo and create a branch:
   ```bash
   git checkout -b fix/short-description
   ```
2. **Keep changes focused.** Small PRs are easier to review.
3. **Build before submitting:**
   ```bash
   pnpm run build
   ```
4. **Test manually** in a real browser/userscript-manager environment when possible. For UI/selection changes, include:
   - what page you tested on
   - Android/browser/userscript-manager versions
   - before/after screenshot or short recording
5. **Update docs** if behavior or config changes.

## Pull request checklist

- [ ] Change is scoped and explained
- [ ] `pnpm run build` succeeds
- [ ] `dist/opencode-assist.user.js` regenerated if source changed
- [ ] README/docs updated when needed
- [ ] No secrets or personal tokens added
- [ ] Manual test notes included (device/browser)

## Reporting bugs

Please open an issue with:

- **What happened** (actual behavior)
- **What you expected**
- **Steps to reproduce**
- **Environment**: Android version, device, browser, userscript manager, OpenCode version
- **Console/log errors** (if any)
- **Screenshot/recording** (if UI-related)

## Security

If you find a security issue (e.g., credential leakage, unsafe request handling, XSS in the overlay), please **do not post exploit details in a public issue**. Open a minimal issue asking for a private contact channel, or contact the maintainer via GitHub.

## Style notes

- Keep the userscript lightweight and auditable.
- Prefer clear, defensive DOM handling (web pages are messy).
- Avoid adding heavy dependencies unless the value is clear.
- Preserve Android/Termux local-first behavior.

## License

By contributing, you agree that your contributions will be licensed under the [ISC License](./LICENSE).
