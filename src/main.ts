/**
 * OpenCode Assist — on-page AI assistant userscript.
 *
 * Floating glass button on every page. Tap it, draw a rectangle over the page,
 * type a command, and the selected area (DOM text + rendered screenshot) is sent
 * to the local OpenCode server. The reply is shown in a liquid-glass popup and/or
 * posted into the user's OpenCode session (Both / Overlay / OpenCode).
 */
import { renderSnapshot } from "./snapshot";

// Injected by esbuild (`define`) from package.json — see build.mjs.
declare const __IS_EXTENSION__: boolean;
declare const __EXT_VERSION__: string;
declare const __LIVE_CONTROL__: boolean;
const IS_EXTENSION = __IS_EXTENSION__;
// Store flavor (AMO) builds compile this false: no eye button, no live
// polling/subscription. Local builds (extension + userscript) set it true.
const LIVE_CONTROL_ENABLED = __LIVE_CONTROL__;
const VERSION = __EXT_VERSION__;
const HOST_ID = "ocb-assist-host";

// OpenCode server (local loopback only). No credentials are baked in: the user
// supplies them in the extension options page / on-page panel (or GM storage
// for the userscript build) and they are persisted via storeSet below.
const OC_DEFAULT_USER = "opencode";
const OC_PRIMARY_PORTS = [49374, 4096, 49372, 49376, 49370, 49378, 4097, 4455, 8080, 3333];
const SENSITIVE_KEYS = new Set(["oc_password"]);

type Rect = { x: number; y: number; w: number; h: number };
type TargetMode = "both" | "overlay" | "opencode";

interface Selection {
  rect: Rect;
  text: string;
  imageDataUrl: string;
  imageError: string;
  capturedAt: number;
}

// ─── GM / storage / transport helpers ────────────────────────────────────────
// Userscript build: GM storage, falling back to (per-origin) localStorage for
// non-sensitive keys only. Extension build: browser.storage.local (never the
// page's localStorage, which the visited site could read). The extension store
// is async, so a sync cache is hydrated at boot via hydrateExtensionStorage().

let extStoreCache: Record<string, any> = {};
let onStorageHydrated: (() => void) | null = null;

function extStorage(): any | null {
  try {
    const g: any = globalThis as any;
    return g.browser && g.browser.storage && g.browser.storage.local
      ? g.browser.storage.local
      : g.chrome && g.chrome.storage && g.chrome.storage.local
        ? g.chrome.storage.local
        : null;
  } catch { return null; }
}

function extRuntime(): any | null {
  try {
    const g: any = globalThis as any;
    return g.browser && g.browser.runtime ? g.browser.runtime
      : g.chrome && g.chrome.runtime ? g.chrome.runtime : null;
  } catch { return null; }
}

function storeGet(key: string, fallback: any): any {
  if (IS_EXTENSION) {
    return Object.prototype.hasOwnProperty.call(extStoreCache, key) ? extStoreCache[key] : fallback;
  }
  try {
    if (typeof (globalThis as any).GM_getValue === "function") {
      const v = (globalThis as any).GM_getValue(key, undefined);
      if (v !== undefined && v !== null) return v;
    }
  } catch { /* ignore */ }
  if (!SENSITIVE_KEYS.has(key)) {
    try {
      const raw = localStorage.getItem("ocb_assist_" + key);
      if (raw !== null) return JSON.parse(raw);
    } catch { /* ignore */ }
  }
  return fallback;
}

function storeSet(key: string, value: any): void {
  if (IS_EXTENSION) {
    extStoreCache[key] = value;
    const st = extStorage();
    if (st) {
      try {
        const p = st.set({ [key]: value });
        if (p && typeof p.catch === "function") p.catch(() => { /* ignore */ });
      } catch { /* ignore */ }
    }
    return;
  }
  try {
    if (typeof (globalThis as any).GM_setValue === "function") {
      (globalThis as any).GM_setValue(key, value);
    }
  } catch { /* ignore */ }
  if (!SENSITIVE_KEYS.has(key)) {
    try {
      localStorage.setItem("ocb_assist_" + key, JSON.stringify(value));
    } catch { /* ignore */ }
  }
}

const STORE_KEYS = ["api_base", "target_mode", "fab_rel", "fab_pos", "oc_user", "oc_password", "oc_ports", "live_token", "live_blocked_hosts", "redact"];

async function hydrateExtensionStorage(): Promise<void> {
  if (!IS_EXTENSION) return;
  const st = extStorage();
  if (st) {
    try {
      const got = await st.get(STORE_KEYS);
      if (got && typeof got === "object") extStoreCache = { ...extStoreCache, ...got };
    } catch { /* keep defaults */ }
  }
  // Live-sync if the user edits settings on the options page.
  try {
    const g: any = globalThis as any;
    const onChanged = g.browser?.storage?.onChanged || g.chrome?.storage?.onChanged;
    if (onChanged && typeof onChanged.addListener === "function") {
      onChanged.addListener((changes: any, area: string) => {
        if (area !== "local") return;
        for (const k of STORE_KEYS) {
          if (changes && Object.prototype.hasOwnProperty.call(changes, k)) {
            extStoreCache[k] = changes[k].newValue;
            if (k === "api_base") { ocBase = null; ocBaseCached = ""; }
          }
        }
        if (onStorageHydrated) onStorageHydrated();
      });
    }
  } catch { /* ignore */ }
  if (onStorageHydrated) onStorageHydrated();
}

function hasGM(): boolean {
  return typeof (globalThis as any).GM_xmlhttpRequest === "function";
}

async function xhr(opts: {
  method?: string;
  url: string;
  headers?: Record<string, string>;
  data?: string;
  timeout?: number;
}): Promise<{ status: number; text: string }> {
  const method = opts.method || "GET";
  const timeout = opts.timeout ?? 20000;
  if (IS_EXTENSION) {
    // Route through the background page (extension/background.js), which only
    // permits http://127.0.0.1|localhost/api/... requests. This keeps fetches
    // out of the visited page's CSP/mixed-content rules and lets AMO reviewers
    // verify the network surface in one small file.
    const rt = extRuntime();
    if (rt && typeof rt.sendMessage === "function") {
      let resp: any = null;
      let proxyAnswered = false;
      try {
        resp = await rt.sendMessage({
          type: "a2be:xhr", method, url: opts.url,
          headers: opts.headers || {}, data: opts.data, timeout,
        });
        proxyAnswered = true;
      } catch { /* no receiver (extension reloaded?): fall through to direct fetch */ }
      if (proxyAnswered) {
        if (resp && resp.ok) return { status: resp.status || 0, text: resp.text || "" };
        throw new Error((resp && resp.error) || "Extension background proxy failed");
      }
    }
  }
  if (hasGM()) {
    return await new Promise((resolve, reject) => {
      let settled = false;
      try {
        (globalThis as any).GM_xmlhttpRequest({
          method,
          url: opts.url,
          headers: opts.headers || {},
          data: opts.data,
          timeout,
          onload: (r: any) => {
            if (settled) return;
            settled = true;
            resolve({ status: r.status || 0, text: r.responseText || "" });
          },
          onerror: () => {
            if (settled) return;
            settled = true;
            reject(new Error("Network error reaching " + opts.url));
          },
          ontimeout: () => {
            if (settled) return;
            settled = true;
            reject(new Error("Request timed out"));
          },
          onabort: () => {
            if (settled) return;
            settled = true;
            reject(new Error("Request aborted"));
          },
        });
      } catch (e) {
        if (!settled) { settled = true; reject(e); }
      }
    });
  }
  // Fallback for environments without GM_xmlhttpRequest (extension test harness).
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeout);
  try {
    const res = await fetch(opts.url, {
      method,
      headers: opts.headers || {},
      body: opts.data,
      signal: ac.signal,
    });
    const text = await res.text();
    return { status: res.status, text };
  } catch (e) {
    throw new Error(e instanceof Error ? e.message : String(e));
  } finally {
    clearTimeout(timer);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// ─── OpenCode API client ─────────────────────────────────────────────────────

function ocUser(): string {
  return String(storeGet("oc_user", OC_DEFAULT_USER) || OC_DEFAULT_USER);
}

function ocPassword(): string {
  return String(storeGet("oc_password", "") || "");
}

function basicAuthHeader(): string {
  // UTF-8 safe btoa: passwords outside Latin-1 must not throw.
  const raw = ocUser() + ":" + ocPassword();
  const bytes = new TextEncoder().encode(raw);
  let bin = "";
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return "Basic " + btoa(bin);
}

function authHeaders(): Record<string, string> {
  // Only send credentials when the user configured a password; a local
  // OpenCode server without auth set replies fine without the header.
  return ocPassword() ? { Authorization: basicAuthHeader() } : {};
}

function configuredPorts(): number[] {
  const raw = String(storeGet("oc_ports", "") || "");
  return raw.split(/[,\s]+/).map((s) => parseInt(s, 10))
    .filter((p) => Number.isInteger(p) && p >= 1 && p <= 65535);
}

function normalizeBase(raw: string): string | null {
  const s = String(raw || "").trim().replace(/\/+$/, "");
  if (!s) return null;
  try {
    const u = new URL(s);
    const loopback = u.hostname === "127.0.0.1" || u.hostname === "localhost";
    if (u.protocol !== "http:" || !loopback) return null;
    return u.origin;
  } catch { return null; }
}

function candidatePorts(): number[] {
  const out: number[] = [];
  const seen = new Set<number>();
  const add = (p: number) => { if (!seen.has(p)) { seen.add(p); out.push(p); } };
  configuredPorts().forEach(add);
  OC_PRIMARY_PORTS.forEach(add);
  // Wide scan only as a last resort, and not when the user pinned ports.
  if (!configuredPorts().length) {
    for (let p = 49360; p <= 49440; p += 2) add(p);
  }
  return out;
}

let ocBase: string | null = null;
let ocBaseCached: string = String(storeGet("api_base", "") || "");

async function ocProbe(base: string, timeout = 800): Promise<boolean> {
  try {
    const r = await xhr({ url: base + "/api/info", headers: authHeaders(), timeout });
    return r.status === 200 || r.status === 401 || r.status === 403;
  } catch {
    return false;
  }
}

/** Probe bases in small parallel batches (order-preserving): server-down
 *  discovery drops from ~80 sequential timeouts to a few hundred ms. */
async function ocProbeAny(bases: string[]): Promise<string | null> {
  const BATCH = 8;
  for (let i = 0; i < bases.length; i += BATCH) {
    const batch = bases.slice(i, i + BATCH);
    const results = await Promise.all(batch.map(async (b) => ({ b, ok: await ocProbe(b, 400) })));
    const hit = results.find((r) => r.ok);
    if (hit) return hit.b;
  }
  return null;
}

async function ocDiscover(force = false): Promise<string> {
  // An explicitly configured server (options page / panel) wins and is not
  // silently replaced by port scanning.
  const explicit = normalizeBase(String(storeGet("api_base", "") || ""));
  if (explicit) {
    if (!force && ocBase === explicit) return explicit;
    // Retry: a cold MV3 background page can exceed a single short probe.
    for (let attempt = 0; attempt < 3; attempt++) {
      if (await ocProbe(explicit, 1500)) { ocBase = explicit; return explicit; }
      if (attempt < 2) await sleep(400);
    }
    throw new Error("Can't reach the configured OpenCode server at " + explicit + ". Check Settings — is OpenCode running there?");
  }
  if (!force && ocBase) return ocBase;
  if (!force && ocBaseCached) {
    if (await ocProbe(ocBaseCached)) { ocBase = ocBaseCached; return ocBase; }
  }
  const found = await ocProbeAny(candidatePorts().map((p) => "http://127.0.0.1:" + p));
  if (found) {
    ocBase = found;
    ocBaseCached = found;
    storeSet("api_base", found);
    return found;
  }
  throw new Error("Can't reach the OpenCode server on this phone (127.0.0.1). Is OpenCode running?");
}

async function ocReq(
  path: string,
  opts: { method?: string; body?: any; timeout?: number } = {},
  retry = true,
): Promise<any> {
  const method = opts.method || "GET";
  const base = await ocDiscover();
  const data = opts.body === undefined ? undefined : JSON.stringify(opts.body);
  let r: { status: number; text: string };
  try {
    r = await xhr({
      method,
      url: base + path,
      headers: { "Content-Type": "application/json", ...authHeaders() },
      data,
      timeout: opts.timeout ?? 20000,
    });
  } catch (e) {
    if (retry) {
      ocBase = null;
      ocBaseCached = "";
      storeSet("api_base", "");
      try { await ocDiscover(true); } catch { /* ignore */ }
      return ocReq(path, opts, false);
    }
    throw e;
  }
  let parsed: any = null;
  try { parsed = r.text ? JSON.parse(r.text) : null; } catch { parsed = r.text; }
  if (r.status < 200 || r.status >= 300) {
    let msg: any = parsed && (parsed.message || parsed.error || parsed._tag);
    if (msg && typeof msg === "object") msg = JSON.stringify(msg);
    throw new Error(typeof msg === "string" && msg ? msg : "OpenCode API error (HTTP " + r.status + ")");
  }
  return parsed;
}

function normalizeList(payload: any, keys: string[]): any[] {
  let arr = payload && payload.data !== undefined ? payload.data : payload;
  if (arr && !Array.isArray(arr)) {
    for (const k of keys) {
      if (Array.isArray(arr[k])) { arr = arr[k]; break; }
    }
    if (!Array.isArray(arr)) {
      const vals = Object.values(arr).filter((v) => v && typeof v === "object");
      if (vals.length) arr = vals;
    }
  }
  return Array.isArray(arr) ? arr.filter((v) => v && typeof v === "object") : [];
}

function isAssistSession(s: any): boolean {
  return s && typeof s.title === "string" && /browser assist/i.test(s.title);
}

async function listSessions(limit = 40): Promise<any[]> {
  const payload = await ocReq("/api/session?limit=" + limit, { timeout: 12000 });
  return normalizeList(payload, ["sessions", "items"]).filter((s) => s && typeof s.id === "string");
}

async function createAssistSession(): Promise<string> {
  const created = await ocReq("/api/session", { method: "POST", body: { title: "Browser Assist" }, timeout: 15000 });
  const id = created?.data?.id || created?.id;
  if (!id) throw new Error("Could not create an OpenCode session");
  return id;
}

// Session-id caches (30s TTL): live polling and repeated submits would
// otherwise re-fetch the session list on every call.
let assistSessionCache: { id: string; at: number } | null = null;
let userSessionCache: { id: string; at: number } | null = null;
const SESSION_CACHE_TTL = 30000;

async function getAssistSession(): Promise<string> {
  if (assistSessionCache && Date.now() - assistSessionCache.at < SESSION_CACHE_TTL) return assistSessionCache.id;
  try {
    const list = await listSessions(40);
    const found = list.find(isAssistSession);
    if (found) {
      assistSessionCache = { id: found.id as string, at: Date.now() };
      return assistSessionCache.id;
    }
  } catch { /* ignore */ }
  const id = await createAssistSession();
  assistSessionCache = { id, at: Date.now() };
  return id;
}

async function getUserSession(): Promise<string> {
  if (userSessionCache && Date.now() - userSessionCache.at < SESSION_CACHE_TTL) return userSessionCache.id;
  try {
    const list = await listSessions(40);
    const cand = list.find((s) => !isAssistSession(s) && s.title !== LIVE_CONTROL_TITLE);
    if (cand) {
      userSessionCache = { id: cand.id as string, at: Date.now() };
      return userSessionCache.id;
    }
  } catch { /* ignore */ }
  return getAssistSession();
}

function msgType(m: any): string {
  return String((m && (m.type || m.role || (m.info && (m.info.type || m.info.role)))) || "");
}

function msgTime(m: any): number {
  const t = (m && (m.time?.created || (m.info && m.info.time && m.info.time.created))) || 0;
  return typeof t === "number" ? t : 0;
}

function extractMessageText(m: any): string {
  if (!m || typeof m !== "object") return "";
  const parts: string[] = [];
  const content = m.content;
  if (typeof content === "string" && content.trim()) parts.push(content.trim());
  else if (Array.isArray(content)) {
    for (const p of content) {
      if (p && (p.type === "text" || p.type === "output_text") && typeof p.text === "string" && p.text.trim()) {
        parts.push(p.text.trim());
      }
    }
  }
  if (!parts.length && msgType(m) === "user" && typeof m.text === "string" && m.text.trim()) {
    parts.push(m.text.trim());
  }
  if (!parts.length && typeof m.text === "string" && m.text.trim() && msgType(m) !== "user") {
    parts.push(m.text.trim());
  }
  return parts.join("\n").trim();
}

function pickReply(items: any[], sinceTime: number): string {
  let best = "";
  let bestT = -1;
  for (const m of items) {
    if (msgType(m) !== "assistant") continue;
    const text = extractMessageText(m);
    if (!text) continue;
    const ts = msgTime(m);
    if (ts && sinceTime && ts < sinceTime - 2500) continue;
    if (ts >= bestT) { best = text; bestT = ts; }
  }
  return best;
}

/** Mask obvious secrets in text headed to the agent (emails, card numbers,
 *  long credential-looking tokens). On unless the user disables it. */
function redactText(s: string): string {
  if (storeGet("redact", true) === false) return s;
  return s
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email redacted]")
    .replace(/\b(?:\d[ -]?){13,19}\b/g, (m) => { const d = m.replace(/\D/g, ""); return d.length >= 13 && d.length <= 19 ? "[number redacted]" : m; })
    .replace(/\b(sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{16,}|xox[bpas]-[A-Za-z0-9-]{10,}|AKIA[A-Z0-9]{16})\b/g, "[secret redacted]");
}

function buildPromptText(prompt: string, page: { url: string; title: string }, selection: Selection | null): string {
  const L: string[] = [];
  L.push("[On-screen assist request]");
  L.push("The user drew an area on a web page and asked a question about it.");
  L.push(`Page: ${page.title || "(untitled)"} (${page.url})`);
  L.push("");
  L.push("User command:");
  L.push(prompt);
  if (selection && selection.text) {
    L.push("");
    L.push("Text visible inside the selected screen area (extracted from the page DOM):");
    L.push('"""');
    L.push(redactText(selection.text));
    L.push('"""');
  }
  if (selection && selection.imageDataUrl) {
    L.push("");
    L.push("A visual snapshot of the selected screen area (rendered from the live page) is attached as selection.png.");
  } else {
    L.push("");
    L.push("(No visual snapshot could be captured for the selected area; rely on the extracted text above, and ask for the page URL if you need more.)");
  }
  return L.join("\n");
}

async function runAssist(input: {
  prompt: string;
  mode: TargetMode;
  page: { url: string; title: string };
  selection: Selection | null;
}): Promise<{ ok: boolean; sent?: boolean; sessionID?: string; text?: string }> {
  const { prompt, mode, page, selection } = input;
  const target = mode === "overlay" ? await getAssistSession() : await getUserSession();
  const text = buildPromptText(prompt, page, selection);
  const body: any = { text };
  if (selection && selection.imageDataUrl) {
    body.files = [{
      uri: selection.imageDataUrl,
      name: "selection.png",
      description: "Selected screen area (visual snapshot)",
    }];
  }
  const posted = await ocReq(`/api/session/${encodeURIComponent(target)}/prompt`, {
    method: "POST",
    body,
    timeout: 45000,
  });
  const userTime = posted?.data?.time?.created || Date.now();

  if (mode === "opencode") {
    return { ok: true, sent: true, sessionID: target };
  }

  try {
    await ocReq(`/api/experimental/session/${encodeURIComponent(target)}/wait`, {
      method: "POST",
      body: {},
      timeout: 125000,
    });
  } catch {
    // wait may time out while the model is still working; still try reading messages.
  }

  let reply = "";
  const deadline = Date.now() + 15000;
  for (;;) {
    try {
      const payload = await ocReq(`/api/session/${encodeURIComponent(target)}/message?limit=10`, { timeout: 12000 });
      const items = normalizeList(payload, ["messages", "items"]);
      reply = pickReply(items, userTime);
      if (reply) break;
    } catch { /* ignore */ }
    if (Date.now() >= deadline) break;
    await sleep(1000);
  }

  return {
    ok: true,
    sent: true,
    sessionID: target,
    text: reply || "No reply text yet — open OpenCode to see the response.",
  };
}

// ─── Live view / agent control (eye toggle) ──────────────────────────────────
// When the user turns the eye on, this tab polls a dedicated OpenCode session
// ("A2BE Live Control") for commands prefixed `A2BE_CMD:` and posts results
// back as `A2BE_RESULT:`. Only the allowlisted actions below exist — there is
// deliberately no eval / arbitrary-script execution. Commands can only arrive
// from the user's own configured local OpenCode server, and polling stops the
// moment the eye is toggled off.

const LIVE_CONTROL_TITLE = "A2BE Live Control";
const LIVE_CMD_PREFIX = "A2BE_CMD:";
const LIVE_RESULT_PREFIX = "A2BE_RESULT:";

async function getControlSession(): Promise<string> {
  try {
    const list = await listSessions(40);
    const found = list.find((s) => s && s.title === LIVE_CONTROL_TITLE);
    if (found) return found.id as string;
  } catch { /* ignore */ }
  const created = await ocReq("/api/session", { method: "POST", body: { title: LIVE_CONTROL_TITLE }, timeout: 15000 });
  const id = created?.data?.id || created?.id;
  if (!id) throw new Error("Could not create/find the Live Control session");
  return id;
}

type LiveRef = { index?: number; text?: string; selector?: string };
interface LiveElementInfo {
  index: number; tag: string; label: string; href?: string; type?: string;
  rect: { x: number; y: number; w: number; h: number };
}

const LIVE_SELECTOR = 'a[href],button,input,textarea,select,[role="button"],[role="link"],[role="textbox"],[role="radio"],[contenteditable="true"],[tabindex]:not([tabindex="-1"])';

function elementLabel(el: Element): string {
  const aria = el.getAttribute("aria-label") || "";
  // textContent, not innerText: innerText forces a full-page reflow per call.
  const own = el.textContent || "";
  const val = (el as HTMLInputElement).value || "";
  const sub = String(aria || own || val || el.getAttribute("placeholder") || el.getAttribute("name") || el.id || "")
    .replace(/\s+/g, " ").trim().slice(0, 90);
  return sub;
}

function collectInteractive(): Element[] {
  const raw = Array.from(document.querySelectorAll(LIVE_SELECTOR));
  const out: Element[] = [];
  for (const el of raw) {
    if (el.closest("#" + HOST_ID)) continue;
    if (out.some((o) => o.contains(el) || el.contains(o))) {
      // Keep the outermost interactive ancestor only.
      if (out.some((o) => o.contains(el))) continue;
      for (let i = out.length - 1; i >= 0; i--) if (el.contains(out[i])) out.splice(i, 1);
    }
    let visible = false;
    try {
      const r = el.getBoundingClientRect();
      // checkVisibility() avoids a getComputedStyle reflow per element.
      const cv = (el as any).checkVisibility as ((opts?: any) => boolean) | undefined;
      visible = r.width > 0 && r.height > 0 && (typeof cv !== "function" || cv.call(el, { checkOpacity: false, checkVisibilityCSS: true }));
    } catch { visible = false; }
    if (visible) out.push(el);
    if (out.length >= 250) break;
  }
  return out;
}

function describeInteractive(list: Element[]): LiveElementInfo[] {
  return list.map((el, index) => {
    const r = el.getBoundingClientRect();
    const info: LiveElementInfo = {
      index, tag: el.tagName.toLowerCase(), label: elementLabel(el),
      rect: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
    };
    const href = el.getAttribute("href");
    if (href) info.href = href.slice(0, 120);
    const t = (el as HTMLInputElement).type;
    if (t) info.type = t;
    return info;
  });
}

function resolveLiveRef(ref: LiveRef | undefined): Element {
  if (!ref || (ref.index === undefined && !ref.text && !ref.selector)) {
    throw new Error("command needs a ref: {index} or {text} or {selector}");
  }
  const list = collectInteractive();
  if (typeof ref.index === "number") {
    const el = list[ref.index];
    if (!el) throw new Error("no interactive element at index " + ref.index);
    if (ref.text && !elementLabel(el).toLowerCase().includes(String(ref.text).toLowerCase())) {
      throw new Error("element " + ref.index + " no longer matches text '" + ref.text + "': " + elementLabel(el));
    }
    return el;
  }
  if (ref.selector) {
    let el: Element | null = null;
    try { el = document.querySelector(ref.selector); } catch { el = null; }
    if (el) return el;
    throw new Error("selector matched nothing: " + ref.selector);
  }
  const q = String(ref.text || "").toLowerCase();
  const found = list.find((el) => elementLabel(el).toLowerCase().includes(q));
  if (!found) throw new Error("no visible element matching text '" + ref.text + "'");
  return found;
}

/** Detect bot-verification interstitials (Cloudflare Challenge/Turnstile etc).
 *  The extension NEVER tries to solve or bypass these: live commands pause
 *  (except screen/screenshot) until the user passes verification themselves. */
function detectChallenge(): { detected: boolean; kind: string } {
  try {
    const sel = 'iframe[src*="challenges.cloudflare.com"], iframe[src*="turnstile"], .cf-turnstile, #challenge-form, input[name="cf-turnstile-response"]';
    if (document.querySelector(sel)) return { detected: true, kind: "cloudflare-turnstile/challenge" };
    if (/just a moment/i.test(document.title)) return { detected: true, kind: "cloudflare-challenge page" };
    const head = (document.body?.textContent || "").slice(0, 3000).toLowerCase();
    if (head.includes("verify you are human") && head.includes("cloudflare")) return { detected: true, kind: "cloudflare verification page" };
    if (head.includes("checking your browser before you access")) return { detected: true, kind: "browser-check page" };
  } catch { /* ignore */ }
  return { detected: false, kind: "" };
}

/** Human-paced interaction helpers: smooth scrolling, jittered pointer
 *  approach, per-character typing with variable cadence. Still synthetic
 *  (isTrusted=false) — pacing avoids jarring instant jumps; it is not a
 *  bot-detection bypass, and verification pages pause for the user above. */
function randDelay(min: number, max: number): Promise<void> {
  return sleep(Math.round(min + Math.random() * (max - min)));
}

async function humanClick(el: Element): Promise<void> {
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  await randDelay(150, 350);
  const r = el.getBoundingClientRect();
  const jx = r.left + r.width * (0.35 + Math.random() * 0.3);
  const jy = r.top + r.height * (0.35 + Math.random() * 0.3);
  const target = (el as HTMLElement).focus ? el : el;
  for (const t of [0.4, 0.7, 1]) {
    const ev = new PointerEvent("pointermove", { bubbles: true, clientX: r.left + (jx - r.left) * t, clientY: r.top + (jy - r.top) * t, pointerId: 1 });
    target.dispatchEvent(ev);
    await randDelay(30, 80);
  }
  (target as HTMLElement).focus?.();
  target.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: jx, clientY: jy, pointerId: 1 }));
  await randDelay(60, 140);
  target.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: jx, clientY: jy, pointerId: 1 }));
  (target as HTMLElement).click();
  await randDelay(120, 300);
}

async function humanType(el: Element, text: string, replace: boolean): Promise<void> {
  const tag = el.tagName;
  (el as HTMLElement).focus();
  if (replace) {
    const ed = document.execCommand("selectAll", false, undefined);
    if (ed) document.execCommand("delete", false, undefined);
  }
  let typed = "";
  for (const ch of text) {
    const keyInit = { key: ch, bubbles: true, cancelable: true };
    el.dispatchEvent(new KeyboardEvent("keydown", keyInit));
    let ok = false;
    try { ok = document.execCommand("insertText", false, ch); } catch { ok = false; }
    if (!ok) {
      if (el.getAttribute("contenteditable") === "true") el.textContent = (el.textContent || "") + ch;
      else {
        const input = el as HTMLInputElement;
        const setter = Object.getOwnPropertyDescriptor(tag === "TEXTAREA" ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype, "value")?.set;
        typed += ch;
        const base = replace ? "" : String((input.value || "").slice(0, (input.value || "").length - (typed.length - ch.length)));
        if (setter) setter.call(input, base + typed); else input.value = base + typed;
      }
    }
    el.dispatchEvent(new KeyboardEvent("keypress", keyInit));
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new KeyboardEvent("keyup", keyInit));
    await randDelay(25, 95);
    if (Math.random() < 0.06) await randDelay(150, 350); // occasional human pause
  }
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

function liveScreenSummary(): any {
  const vp = visibleRect();
  // Bounded viewport extraction (node/char budgets inside) instead of a
  // full-page innerText reflow on huge pages.
  const text = extractTextInRect({ x: vp.l, y: vp.t, w: vp.w, h: vp.h }).slice(0, 3500);
  return {
    url: location.href, title: document.title,
    challenge: detectChallenge(),
    viewport: { w: Math.round(vp.w), h: Math.round(vp.h), scrollX: Math.round(window.scrollX), scrollY: Math.round(window.scrollY) },
    text: redactText(text), elements: describeInteractive(collectInteractive()),
  };
}

function setElementValue(el: Element, value: string): void {
  const tag = el.tagName;
  el.scrollIntoView({ block: "center" });
  (el as HTMLElement).focus();
  if (tag === "SELECT") {
    const sel = el as HTMLSelectElement;
    const opt = Array.from(sel.options).find((o) => o.value === value || o.textContent?.trim() === value);
    if (!opt) throw new Error("no <option> matching '" + value + "'");
    sel.value = opt.value;
  } else if (el.getAttribute("contenteditable") === "true" || tag === "TEXTAREA" || (el as HTMLInputElement).type !== "checkbox") {
    if (el.getAttribute("contenteditable") === "true") {
      document.execCommand("selectAll", false, undefined);
      if (!document.execCommand("insertText", false, value)) el.textContent = value;
    } else {
      const input = el as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(
        tag === "TEXTAREA" ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype, "value")?.set;
      if (setter) setter.call(input, value); else input.value = value;
    }
  } else {
    throw new Error("cannot fill element <" + tag.toLowerCase() + ">");
  }
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

const LIVE_DEFAULT_BLOCKED_HOSTS = ["paypal.com", "chase.com", "wellsfargo.com", "bankofamerica.com", "accounts.google.com", "login.live.com", "appleid.apple.com", "auth.", "login."];

function liveBlockedHost(): boolean {
  const raw = String(storeGet("live_blocked_hosts", LIVE_DEFAULT_BLOCKED_HOSTS.join(",")) || "");
  const list = raw.split(/[,\s]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  const host = location.hostname.toLowerCase();
  return list.some((h) => host.includes(h));
}

function assertLiveAllowed(): void {
  if (liveBlockedHost()) throw new Error("BLOCKED_HOST: live control is disabled on " + location.hostname + " (change the blocked-hosts setting in extension options to override)");
}

function assertNotPasswordField(el: Element, action: string): void {
  if ((el as HTMLInputElement).type === "password") {
    throw new Error("Blocked: refusing to " + action + " a password field");
  }
}

function assertSensitiveConfirmed(el: Element, cmd: any): void {
  if (cmd && cmd.confirmed === true) return;
  const label = elementLabel(el);
  const btn = el as HTMLButtonElement;
  const sensitive = /^(send|submit|sign in|log in|pay|buy|purchase|place order|delete|remove|confirm|checkout)/i.test(label)
    || /\b(send|submit|pay now|buy now|place order|delete account|confirm)\b/i.test(label)
    // A bare <button> defaults to type=submit even outside forms; only a
    // real form submit counts as sensitive on type alone.
    || (btn.type === "submit" && !!btn.form);
  if (sensitive) {
    throw new Error("NEEDS_CONFIRMATION: '" + (label || el.tagName) + "' looks sensitive. Ask the user, then resend with confirmed:true.");
  }
}

async function annotateScreenshot(dataUrl: string): Promise<string> {
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => { img.onload = () => resolve(); img.onerror = () => reject(new Error("img load")); img.src = dataUrl; });
    if (!img.width) return dataUrl;
    const vp = visibleRect();
    const scale = img.width / Math.max(1, vp.w);
    const canvas = document.createElement("canvas");
    canvas.width = img.width; canvas.height = img.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return dataUrl;
    ctx.drawImage(img, 0, 0);
    const rad = Math.max(8, Math.min(16, 11 * scale));
    ctx.font = `700 ${Math.round(rad * 1.15)}px sans-serif`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    collectInteractive().forEach((el, i) => {
      const r = el.getBoundingClientRect();
      const x = (r.left - vp.l) * scale + rad;
      const y = (r.top - vp.t) * scale + rad;
      ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.fillStyle = "#3f7cf0"; ctx.fill();
      ctx.lineWidth = Math.max(1.5, scale); ctx.strokeStyle = "#ffffff"; ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.fillText(String(i), x, y + 0.5);
    });
    return canvas.toDataURL("image/jpeg", 0.85);
  } catch { return dataUrl; }
}

async function executeLiveCommand(cmd: any): Promise<any> {
  const action = String(cmd?.action || "");
  assertLiveAllowed();
  // Human-verification pages pause automation (except observing the screen):
  // the user passes the challenge in the tab, then the agent retries.
  if (action !== "screen" && action !== "screenshot") {
    const ch = detectChallenge();
    if (ch.detected) {
      throw new Error("PAUSED_FOR_HUMAN_VERIFICATION: " + ch.kind + " detected on this page. Complete it manually in the tab, then retry the command.");
    }
  }
  switch (action) {
    case "screen":
      return liveScreenSummary();
    case "screenshot": {
      const vp = visibleRect();
      const sel = await captureSelection({ x: vp.l, y: vp.t, w: vp.w, h: vp.h });
      const annotated = sel.imageDataUrl ? await annotateScreenshot(sel.imageDataUrl) : "";
      return { ...liveScreenSummary(), imageName: "live-screen.png", imageDescription: "Live screen of " + location.href + " (numbered badges = element indexes from screen)", imageDataUrl: annotated || sel.imageDataUrl, imageError: sel.imageError };
    }
    case "click": {
      const el = resolveLiveRef(cmd.ref);
      assertSensitiveConfirmed(el, cmd);
      if (cmd.fast) {
        el.scrollIntoView({ block: "center" });
        (el as HTMLElement).focus?.();
        (el as HTMLElement).click();
      } else {
        await humanClick(el);
      }
      return { clicked: elementLabel(el), tag: el.tagName.toLowerCase() };
    }
    case "fill": {
      const el = resolveLiveRef(cmd.ref);
      assertNotPasswordField(el, "fill");
      if (cmd.fast || el.tagName === "SELECT") {
        setElementValue(el, String(cmd.value ?? ""));
        await sleep(30);
      } else {
        await humanType(el, String(cmd.value ?? ""), true);
      }
      return { filled: elementLabel(el) };
    }
    case "type": {
      const el = cmd.ref ? resolveLiveRef(cmd.ref) : (document.activeElement || document.body);
      assertNotPasswordField(el, "type into");
      if (cmd.fast) setElementValue(el, String(cmd.value ?? (el as HTMLInputElement).value ?? ""));
      else await humanType(el, String(cmd.text ?? cmd.value ?? ""), !!cmd.replace);
      return { typed: elementLabel(el), value: String((el as HTMLInputElement).value ?? (el as HTMLElement).textContent ?? "").slice(0, 120) };
    }
    case "press": {
      const key = String(cmd.key || "Enter");
      const target = cmd.ref ? resolveLiveRef(cmd.ref) : (document.activeElement || document.body);
      if (key === "Enter" && (target as HTMLInputElement).type === "password" && cmd.confirmed !== true) {
        throw new Error("NEEDS_CONFIRMATION: Enter on a password field may submit credentials. Resend with confirmed:true after user approval.");
      }
      (target as HTMLElement).focus?.();
      const init = { key, code: key === "Enter" ? "Enter" : key, bubbles: true, cancelable: true };
      target.dispatchEvent(new KeyboardEvent("keydown", init));
      target.dispatchEvent(new KeyboardEvent("keypress", init));
      target.dispatchEvent(new KeyboardEvent("keyup", init));
      await sleep(50);
      return { pressed: key };
    }
    case "scroll": {
      if (cmd.ref) resolveLiveRef(cmd.ref).scrollIntoView({ block: "center", behavior: cmd.fast ? "auto" : "smooth" });
      else if (cmd.fast) window.scrollBy(Number(cmd.x || 0), Number(cmd.y || 0));
      else window.scrollTo({ top: window.scrollY + Number(cmd.y || 0), left: window.scrollX + Number(cmd.x || 0), behavior: "smooth" });
      await sleep(cmd.fast ? 80 : 350);
      return { scrollY: Math.round(window.scrollY) };
    }
    case "navigate": {
      let u: URL;
      try { u = new URL(String(cmd.url || "")); } catch { throw new Error("navigate needs an absolute http(s) URL"); }
      if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("navigate only allows http(s) URLs");
      location.href = u.toString();
      return { navigatingTo: u.toString() };
    }
    default:
      throw new Error("unknown live action '" + action + "' (allowed: screen, screenshot, click, fill, type, press, scroll, navigate)");
  }
}

async function pingLiveBridge(): Promise<boolean> {
  // Via background first: direct content fetches can be CSP-blocked by the
  // visited page (e.g. facebook.com); the extension page is not.
  const rt = extRuntime();
  if (rt && typeof rt.sendMessage === "function") {
    try {
      const resp = await rt.sendMessage({ type: "a2be:live_ping", token: String(storeGet("live_token", "") || "") });
      if (resp && typeof resp.ok === "boolean") return resp.ok;
    } catch { /* fall through to direct fetch */ }
  }
  try {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 600);
    try {
      const r = await fetch("http://127.0.0.1:4098/ping", { signal: ac.signal });
      return r.ok;
    } finally { clearTimeout(t); }
  } catch { return false; }
}

async function postLiveResult(sessionId: string, id: string, payload: any): Promise<void> {
  const { imageDataUrl, imageName, imageDescription, ...rest } = payload || {};
  let text = LIVE_RESULT_PREFIX + JSON.stringify({ id, ...rest });
  if (text.length > 12000) text = text.slice(0, 12000) + "…(truncated)";
  const body: any = { text };
  if (imageDataUrl) {
    body.files = [{ uri: imageDataUrl, name: imageName || "live-screen.png", description: imageDescription || "Live screen snapshot" }];
  }
  await ocReq(`/api/session/${encodeURIComponent(sessionId)}/prompt`, { method: "POST", body, timeout: 45000 });
}

// ─── Capture: DOM text + rendered screenshot of the selected area ────────────

/** Visible viewport rectangle in layout-viewport coordinates.
 *  On mobile (Firefox Android) window.innerHeight can be larger than what is
 *  actually on screen (stale layout viewport after the keyboard closes or when
 *  a tab was loaded in the background), so anchor UI to visualViewport. */
function visibleRect(): { l: number; t: number; w: number; h: number } {
  try {
    const vv = (window as any).visualViewport;
    if (vv && vv.width > 0 && vv.height > 0) {
      return { l: vv.offsetLeft || 0, t: vv.offsetTop || 0, w: vv.width, h: vv.height };
    }
  } catch { /* ignore */ }
  const w = window.innerWidth || 1;
  const h = window.innerHeight || 1;
  return { l: 0, t: 0, w, h };
}

function clampRect(r: Rect): Rect {
  const vp = visibleRect();
  const right = vp.l + vp.w;
  const bottom = vp.t + vp.h;
  const x = Math.max(vp.l, Math.min(r.x, right - 1));
  const y = Math.max(vp.t, Math.min(r.y, bottom - 1));
  const w = Math.max(1, Math.min(r.w, right - x));
  const h = Math.max(1, Math.min(r.h, bottom - y));
  return { x, y, w, h };
}

function extractTextInRect(rect: Rect): string {
  const root = document.body || document.documentElement;
  if (!root) return "";
  const pad = 1;
  const left = Math.max(0, rect.x - pad);
  const top = Math.max(0, rect.y - pad);
  const right = rect.x + rect.w + pad;
  const bottom = rect.y + rect.h + pad;

  const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "OPTION", "TEXTAREA", "HEAD", "TITLE", "META", "LINK"]);
  const range = document.createRange();
  const segs: Array<{ text: string; top: number; left: number; h: number }> = [];
  let charCount = 0;

  try {
    // Cache the last parent's computed style: consecutive text nodes usually
    // share a parent, and getComputedStyle is a reflow-forcing call.
    let lastCsEl: Element | null = null;
    let lastCs: CSSStyleDeclaration | null = null;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node: Node): number {
        const val = node.nodeValue;
        if (!val || !val.trim()) return NodeFilter.FILTER_REJECT;
        const el = node.parentElement;
        if (!el) return NodeFilter.FILTER_REJECT;
        if (SKIP.has(el.tagName)) return NodeFilter.FILTER_REJECT;
        if (el !== lastCsEl) { lastCsEl = el; lastCs = window.getComputedStyle(el); }
        const cs = lastCs;
        if (cs && (cs.visibility === "hidden" || cs.display === "none" || parseFloat(cs.opacity || "1") === 0)) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    let node: Node | null;
    while ((node = walker.nextNode())) {
      if (charCount > 24000) break;
      range.selectNodeContents(node);
      const rects = range.getClientRects();
      if (!rects || !rects.length) continue;
      let first: DOMRect | null = null;
      for (let i = 0; i < rects.length; i++) {
        const r = rects[i];
        if (r.width < 1 || r.height < 1) continue;
        if (r.right > left && r.left < right && r.bottom > top && r.top < bottom) { first = r; break; }
      }
      if (!first) continue;
      let text = (node.nodeValue || "").replace(/\s+/g, " ").trim();
      if (!text) continue;
      const parent = node.parentElement;
      const anchor = parent ? parent.closest("a[href]") : null;
      if (anchor) {
        const href = anchor.getAttribute("href") || "";
        if (href && !text.includes(href) && /^https?:/i.test(href)) {
          text += " [link: " + href + "]";
        }
      }
      segs.push({
        text,
        top: first.top + window.scrollY,
        left: first.left + window.scrollX,
        h: first.height || 14,
      });
      charCount += text.length;
      if (charCount > 8000) break;
    }
  } catch {
    return "";
  }

  if (!segs.length) return "";
  segs.sort((a, b) => (a.top !== b.top ? a.top - b.top : a.left - b.left));
  const lines: string[] = [];
  let cur: { top: number; h: number; parts: string[] } | null = null;
  for (const s of segs) {
    if (cur && Math.abs(s.top - cur.top) <= Math.max(5, cur.h * 0.5)) {
      cur.parts.push(s.text);
      cur.h = Math.max(cur.h, s.h);
    } else {
      if (cur) lines.push(cur.parts.join(" "));
      cur = { top: s.top, h: s.h, parts: [s.text] };
    }
  }
  if (cur) lines.push(cur.parts.join(" "));
  let out = lines.join("\n").replace(/[ \t]+\n/g, "\n").trim();
  if (out.length > 8000) out = out.slice(0, 8000) + "\n…(truncated)";

  // Describe non-text content (images, form fields) inside the area.
  try {
    const extras: string[] = [];
    const areaRight = rect.x + rect.w;
    const areaBottom = rect.y + rect.h;
    const inArea = (el: Element): boolean => {
      const r = el.getBoundingClientRect();
      return r.width > 1 && r.height > 1 && r.right > rect.x && r.left < areaRight && r.bottom > rect.y && r.top < areaBottom;
    };
    const imgs = document.images;
    for (let i = 0; i < imgs.length && extras.length < 10; i++) {
      const im = imgs[i];
      if (!inArea(im)) continue;
      const alt = (im.getAttribute("alt") || "").trim();
      let src = im.currentSrc || im.getAttribute("src") || "";
      if (src.length > 140) src = src.slice(0, 140) + "…";
      extras.push("[image" + (alt ? ": " + alt : "") + (src ? " — " + src : "") + "]");
    }
    const fields = document.querySelectorAll("input, textarea, select");
    for (let i = 0; i < fields.length && extras.length < 16; i++) {
      const f = fields[i] as HTMLInputElement;
      if (!inArea(f)) continue;
      const t = f.tagName === "INPUT" ? String(f.getAttribute("type") || "text").toLowerCase() : f.tagName.toLowerCase();
      if (t === "hidden") continue;
      if (t === "checkbox" || t === "radio") {
        const label = f.getAttribute("aria-label") || f.getAttribute("name") || "";
        extras.push("[" + t + (f.checked ? " checked" : "") + (label ? ": " + label : "") + "]");
        continue;
      }
      let v = "";
      try { v = String((f as any).value || ""); } catch { /* ignore */ }
      if (t === "password") v = v ? "••••" : "";
      if (f.tagName === "SELECT") {
        const sel = (f as unknown as HTMLSelectElement).selectedOptions;
        if (sel && sel.length) v = String(sel[0].textContent || "");
      }
      if (v.length > 120) v = v.slice(0, 120) + "…";
      extras.push("[" + t + ": " + JSON.stringify(v) + "]");
    }
    if (extras.length) {
      out += (out ? "\n\n" : "") + "Other elements in the selected area:\n" + extras.join("\n");
    }
  } catch { /* ignore */ }
  return out;
}

async function rasterizeRegion(rect: Rect): Promise<string> {
  return renderSnapshot(rect, HOST_ID);
}

async function captureSelection(rect: Rect): Promise<Selection> {
  const r = clampRect(rect);
  let text = "";
  try { text = extractTextInRect(r); } catch { text = ""; }
  let imageDataUrl = "";
  let imageError = "";
  try {
    imageDataUrl = await rasterizeRegion(r);
  } catch (e) {
    imageError = e instanceof Error ? e.message : String(e);
  }
  return { rect: r, text, imageDataUrl, imageError, capturedAt: Date.now() };
}

// ─── UI ──────────────────────────────────────────────────────────────────────

const ICON_SPARK = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 2l1.8 4.7L18.5 8.5l-4.7 1.8L12 15l-1.8-4.7L5.5 8.5l4.7-1.8L12 2Z" fill="currentColor"/><path d="M19 14l.9 2.3 2.1.8-2.1.8L19 20l-.9-2.1-2.1-.8 2.1-.8.9-2.3Z" fill="currentColor" opacity=".9"/></svg>`;
const ICON_SPARK_SM = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 2l1.8 4.7L18.5 8.5l-4.7 1.8L12 15l-1.8-4.7L5.5 8.5l4.7-1.8L12 2Z" fill="currentColor"/></svg>`;
const ICON_X = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>`;
const ICON_PEN = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5Z"/></svg>`;
const ICON_EYE = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M2.5 12S6 4.5 12 4.5 21.5 12 21.5 12 18 19.5 12 19.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3.2"/></svg>`;

const CSS = `
:host { all: initial; }
*, *::before, *::after { box-sizing: border-box; }
button, textarea, input { font: inherit; }
.hidden { display: none !important; }

.fab {
  position: fixed; right: 14px; bottom: calc(64px + env(safe-area-inset-bottom, 0px));
  width: 52px; height: 52px; border-radius: 50%;
  border: 1px solid rgba(255,255,255,.6);
  cursor: pointer; padding: 0;
  background: linear-gradient(180deg, rgba(255,255,255,.42), rgba(255,255,255,.12)),
              linear-gradient(135deg, rgba(120,170,255,.62), rgba(170,130,255,.52));
  color: #fff; display: flex; align-items: center; justify-content: center;
  box-shadow: 0 10px 26px rgba(0,0,0,.30), 0 2px 6px rgba(0,0,0,.16), inset 0 1px 0 rgba(255,255,255,.8), inset 0 -1px 0 rgba(255,255,255,.18);
  backdrop-filter: blur(22px) saturate(180%); -webkit-backdrop-filter: blur(22px) saturate(180%);
  z-index: 2147483647;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif;
  -webkit-tap-highlight-color: transparent; touch-action: none; user-select: none; -webkit-user-select: none;
  transition: transform .16s ease, box-shadow .16s ease, background .16s ease;
}
.fab::before {
  content: ""; position: absolute; inset: 2px 2px 52% 2px; border-radius: 999px 999px 40% 40%;
  background: linear-gradient(180deg, rgba(255,255,255,.55), rgba(255,255,255,0)); pointer-events: none;
}
.fab svg { position: relative; filter: drop-shadow(0 1px 2px rgba(0,0,0,.28)); pointer-events: none; }
.fab:active { transform: scale(.94); }
.fab.active { background: linear-gradient(180deg, rgba(255,255,255,.30), rgba(255,255,255,.08)),
              linear-gradient(135deg, rgba(70,125,255,.72), rgba(140,100,255,.64)); }
.fab.dragging { transition: none; transform: scale(1.06); box-shadow: 0 16px 34px rgba(0,0,0,.38), inset 0 1px 0 rgba(255,255,255,.85); }

.panel {
  position: fixed; right: auto; bottom: auto; left: 8px; top: 8px;
  width: min(380px, calc(100vw - 16px));
  max-height: 74vh; overflow: auto; -webkit-overflow-scrolling: touch;
  color: #1c1c1e;
  background: linear-gradient(180deg, rgba(255,255,255,.74), rgba(255,255,255,.50));
  border: 1px solid rgba(255,255,255,.68);
  border-radius: 28px;
  box-shadow: 0 22px 54px rgba(0,0,0,.24), 0 2px 8px rgba(0,0,0,.08), inset 0 1px 0 rgba(255,255,255,.95), inset 0 -1px 0 rgba(255,255,255,.25);
  backdrop-filter: blur(30px) saturate(190%); -webkit-backdrop-filter: blur(30px) saturate(190%);
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif;
  font-size: 14px; line-height: 1.45; z-index: 2147483647;
}
@media (prefers-color-scheme: dark) {
  .panel {
    color: #f5f5f7;
    background: linear-gradient(180deg, rgba(60,60,68,.76), rgba(34,34,40,.64));
    border: 1px solid rgba(255,255,255,.18);
    box-shadow: 0 22px 54px rgba(0,0,0,.5), 0 2px 8px rgba(0,0,0,.2), inset 0 1px 0 rgba(255,255,255,.22);
  }
}
.head {
  display: flex; align-items: center; justify-content: space-between; padding: 13px 14px 9px 16px;
  border-bottom: 1px solid rgba(0,0,0,.06);
}
@media (prefers-color-scheme: dark) { .head { border-bottom: 1px solid rgba(255,255,255,.10); } }
.title { display: flex; align-items: center; gap: 8px; font-weight: 700; font-size: 15px; letter-spacing: -.2px; }
.logo {
  width: 28px; height: 28px; border-radius: 9px; display: flex; align-items: center; justify-content: center;
  background: linear-gradient(135deg, #5b8cff, #a078ff); color: #fff;
  box-shadow: inset 0 1px 0 rgba(255,255,255,.5), 0 2px 6px rgba(90,120,255,.35);
}
.iconbtn {
  background: rgba(120,120,128,.16); border: none; color: inherit; cursor: pointer;
  width: 30px; height: 30px; border-radius: 50%; display: flex; align-items: center; justify-content: center;
  backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px);
}
.iconbtn:active { background: rgba(120,120,128,.30); }
.iconbtn.on { background: linear-gradient(180deg, #6ea0ff, #3f7cf0); color: #fff; box-shadow: 0 2px 8px rgba(63,124,240,.45), inset 0 1px 0 rgba(255,255,255,.45); }
.body { padding: 11px 14px 15px; display: flex; flex-direction: column; gap: 9px; }
.hint { color: rgba(60,60,67,.72); font-size: 12px; margin: 0 2px; }
@media (prefers-color-scheme: dark) { .hint { color: rgba(235,235,245,.62); } }
.row { display: flex; align-items: center; gap: 8px; }
.row.wrap { flex-wrap: wrap; }
.spacer { flex: 1; }
.btn {
  display: inline-flex; align-items: center; gap: 6px; padding: 9px 14px; border-radius: 999px;
  border: 1px solid rgba(255,255,255,.62);
  background: linear-gradient(180deg, rgba(255,255,255,.78), rgba(255,255,255,.36));
  color: #1c1c1e; cursor: pointer; font-size: 13px; font-weight: 600;
  box-shadow: 0 1px 3px rgba(0,0,0,.08), inset 0 1px 0 rgba(255,255,255,.92);
  -webkit-tap-highlight-color: transparent; transition: transform .12s ease, background .12s ease;
  white-space: nowrap;
}
.btn:active { transform: scale(.97); }
.chip { padding: 6px 11px; font-size: 12px; }
@media (prefers-color-scheme: dark) {
  .btn { color: #f5f5f7; background: linear-gradient(180deg, rgba(255,255,255,.22), rgba(255,255,255,.08));
    border: 1px solid rgba(255,255,255,.2); box-shadow: 0 1px 3px rgba(0,0,0,.2), inset 0 1px 0 rgba(255,255,255,.25); }
}
.btn.primary {
  background: linear-gradient(180deg, #6ea0ff, #3f7cf0); color: #fff; border: 1px solid rgba(120,170,255,.7);
  box-shadow: 0 4px 12px rgba(63,124,240,.35), inset 0 1px 0 rgba(255,255,255,.45);
}
.btn.primary:active { background: linear-gradient(180deg, #5b90f6, #3270e6); }
.btn[disabled] { opacity: .55; pointer-events: none; }
.preview {
  width: 56px; height: 38px; object-fit: cover; border-radius: 10px; flex: 0 0 auto;
  border: 1px solid rgba(255,255,255,.7); box-shadow: 0 2px 8px rgba(0,0,0,.16);
  background: rgba(255,255,255,.35);
}
.sel { font-size: 12px; color: rgba(60,60,67,.65); margin-left: auto; text-align: right; }
.sel.has { color: #1f8f5f; font-weight: 600; }
@media (prefers-color-scheme: dark) { .sel { color: rgba(235,235,245,.55); } .sel.has { color: #6dd9a3; } }
.prompt {
  width: 100%; resize: vertical; min-height: 64px; max-height: 160px; padding: 12px 14px;
  border-radius: 18px; border: 1px solid rgba(0,0,0,.08);
  background: rgba(255,255,255,.58); color: #1c1c1e; font-size: 15px; line-height: 1.45; outline: none;
  box-shadow: inset 0 1px 3px rgba(0,0,0,.04);
}
.prompt::placeholder { color: rgba(60,60,67,.45); }
.prompt:focus { border-color: rgba(63,124,240,.55); box-shadow: 0 0 0 3px rgba(63,124,240,.15); }
.pw { min-height: 0; height: 40px; padding: 9px 14px; font-size: 13px; }
@media (prefers-color-scheme: dark) {
  .prompt { background: rgba(0,0,0,.24); color: #f5f5f7; border: 1px solid rgba(255,255,255,.12); }
  .prompt::placeholder { color: rgba(235,235,245,.35); }
}
.seg {
  display: inline-flex; align-items: center; gap: 2px; padding: 3px; border-radius: 999px;
  background: rgba(120,120,128,.16); border: 1px solid rgba(255,255,255,.35);
  box-shadow: inset 0 1px 2px rgba(0,0,0,.06);
}
@media (prefers-color-scheme: dark) { .seg { background: rgba(255,255,255,.10); border-color: rgba(255,255,255,.12); } }
.seg-item { position: relative; display: inline-flex; cursor: pointer; -webkit-tap-highlight-color: transparent; }
.seg-item input { position: absolute; opacity: 0; width: 1px; height: 1px; pointer-events: none; }
.seg-item span {
  display: block; padding: 6px 12px; border-radius: 999px; font-size: 12px; font-weight: 600;
  color: rgba(60,60,67,.82); transition: background .12s ease, color .12s ease;
}
@media (prefers-color-scheme: dark) { .seg-item span { color: rgba(235,235,245,.78); } }
.seg-item input:checked + span {
  background: linear-gradient(180deg, #ffffff, rgba(255,255,255,.86)); color: #1c1c1e;
  box-shadow: 0 1px 4px rgba(0,0,0,.16), inset 0 1px 0 rgba(255,255,255,.9);
}
@media (prefers-color-scheme: dark) {
  .seg-item input:checked + span { background: linear-gradient(180deg, rgba(255,255,255,.34), rgba(255,255,255,.2)); color: #fff; }
}
.status { min-height: 18px; font-size: 12px; color: rgba(60,60,67,.72); white-space: pre-wrap; padding: 0 2px; }
.status.err { color: #d73a49; }
.status.ok { color: #1f8f5f; }
@media (prefers-color-scheme: dark) { .status { color: rgba(235,235,245,.62); } .status.err { color: #ff8a8a; } .status.ok { color: #7ee2a8; } }
.result {
  white-space: pre-wrap; word-break: break-word; font-size: 13px; line-height: 1.55; color: inherit;
  background: rgba(255,255,255,.55); border: 1px solid rgba(0,0,0,.06);
  border-radius: 18px; padding: 12px 14px; max-height: 250px; overflow: auto; -webkit-overflow-scrolling: touch;
  box-shadow: inset 0 1px 0 rgba(255,255,255,.8);
  user-select: text; -webkit-user-select: text;
}
@media (prefers-color-scheme: dark) {
  .result { background: rgba(0,0,0,.22); border: 1px solid rgba(255,255,255,.10); box-shadow: inset 0 1px 0 rgba(255,255,255,.06); }
}
.result:empty, .result.empty { display: none; }

.draw-layer {
  position: fixed; inset: 0; z-index: 2147483647; cursor: crosshair;
  background: rgba(14,14,20,.22); touch-action: none; -webkit-user-select: none; user-select: none;
  backdrop-filter: blur(1px); -webkit-backdrop-filter: blur(1px);
}
.draw-banner {
  position: fixed; top: 14px; left: 50%; transform: translateX(-50%);
  background: linear-gradient(180deg, rgba(255,255,255,.84), rgba(255,255,255,.60));
  color: #1c1c1e; padding: 9px 16px; border-radius: 999px; white-space: nowrap;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif; font-size: 13px; font-weight: 600;
  border: 1px solid rgba(255,255,255,.78); box-shadow: 0 8px 24px rgba(0,0,0,.2), inset 0 1px 0 rgba(255,255,255,.95);
  backdrop-filter: blur(20px) saturate(180%); -webkit-backdrop-filter: blur(20px) saturate(180%);
  touch-action: manipulation;
}
@media (prefers-color-scheme: dark) {
  .draw-banner { color: #f5f5f7; background: linear-gradient(180deg, rgba(70,70,78,.84), rgba(44,44,50,.74)); border: 1px solid rgba(255,255,255,.18); }
}
.linkbtn { background: none; border: none; color: #3f7cf0; text-decoration: none; cursor: pointer; font: inherit; font-weight: 700; padding: 4px 0 4px 8px; }
@media (prefers-color-scheme: dark) { .linkbtn { color: #8eb4ff; } }
.draw-box {
  position: fixed; display: none; border: 2px solid rgba(120,170,255,.96); border-radius: 10px;
  background: rgba(120,170,255,.14);
  box-shadow: 0 0 0 9999px rgba(0,0,0,.24), 0 0 0 1px rgba(255,255,255,.45) inset, 0 6px 24px rgba(0,0,0,.25);
  pointer-events: none;
}
.draw-size {
  position: absolute; left: -2px; top: -28px; padding: 2px 8px; border-radius: 999px;
  background: rgba(30,30,38,.82); color: #fff; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif;
  font-size: 11px; font-weight: 700; white-space: nowrap; letter-spacing: .2px;
}
.draw-size.inside { top: 5px; left: 5px; }
`;

class AssistantOverlay {
  host!: HTMLDivElement;
  shadow!: ShadowRoot;
  panel!: HTMLDivElement;
  fab!: HTMLButtonElement;
  promptEl!: HTMLTextAreaElement;
  pwEl!: HTMLInputElement;
  statusEl!: HTMLDivElement;
  resultEl!: HTMLDivElement;
  sendBtn!: HTMLButtonElement;
  drawBtn!: HTMLButtonElement;
  liveBtn!: HTMLButtonElement;
  liveOn = false;
  private liveTimer: number | null = null;
  private liveBusy = false;
  private livePolling = false;
  private liveQueue: any[] = [];
  private liveSessionId: string | null = null;
  private liveDoneCmds = new Set<string>();
  private liveBridgeOk = false;
  private liveNextFallbackAt = 0;
  private liveLastActivity = 0;
  private liveListenerRegistered = false;
  previewEl!: HTMLImageElement;
  selEl!: HTMLSpanElement;
  drawLayer: HTMLDivElement | null = null;
  rect: Rect | null = null;
  selection: Selection | null = null;
  mode: TargetMode = "both";
  busy = false;
  capturing = false;
  open = false;
  captureToken = 0;
  dragging = false;
  fabRel: { x: number; y: number } | null = null;
  private vpTimer: number | null = null;

  constructor() {
    const savedMode = storeGet("target_mode", "both");
    if (savedMode === "both" || savedMode === "overlay" || savedMode === "opencode") this.mode = savedMode;
  }

  mount() {
    this.host = document.createElement("div");
    this.host.id = HOST_ID;
    try {
      const g: any = typeof globalThis !== "undefined" ? globalThis : {};
      this.host.dataset.version = (g.GM_info && g.GM_info.script && g.GM_info.script.version) || VERSION;
    } catch { /* ignore */ }
    this.host.style.all = "initial";
    this.host.style.position = "fixed";
    this.host.style.right = "0";
    this.host.style.bottom = "0";
    this.host.style.width = "0";
    this.host.style.height = "0";
    this.host.style.zIndex = "2147483647";
    this.shadow = this.host.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = CSS;
    this.shadow.appendChild(style);

    this.fab = this.buildFab();
    this.panel = this.buildPanel();
    this.shadow.appendChild(this.fab);
    this.shadow.appendChild(this.panel);
    (document.documentElement || document.body).appendChild(this.host);

    // Keep page-level listeners (hotkeys, click handlers) from seeing our UI events.
    const swallow = (e: Event) => { e.stopPropagation(); };
    ["pointerdown", "pointerup", "pointermove", "pointercancel", "click", "dblclick", "mousedown", "mouseup",
      "touchstart", "touchend", "touchmove", "contextmenu", "keydown", "keyup", "keypress", "input", "change",
      "wheel", "focusin", "focusout"].forEach((t) => this.host.addEventListener(t, swallow, false));

    this.ensureLiveListener();
    this.loadFabPos();
    this.positionFab();
    this.initFabDrag();
    const onVp = () => {
      if (!this.dragging) this.positionFab();
      if (this.open) this.positionPanel();
    };
    window.addEventListener("resize", onVp);
    window.addEventListener("orientationchange", onVp);
    document.addEventListener("visibilitychange", onVp);
    try {
      const vv = (window as any).visualViewport;
      if (vv && vv.addEventListener) {
        vv.addEventListener("resize", onVp);
        vv.addEventListener("scroll", onVp);
      }
    } catch { /* ignore */ }
    // Safety net: the layout viewport on mobile browsers can change without a
    // resize event (keyboard close, toolbar show/hide). Re-anchor periodically.
    this.vpTimer = window.setInterval(() => { if (!document.hidden) onVp(); }, 2000);
    this.refreshControls();
  }

  private buildFab(): HTMLButtonElement {
    const b = document.createElement("button");
    b.className = "fab";
    b.type = "button";
    b.setAttribute("aria-label", "Open OpenCode Assist");
    b.setAttribute("title", "OpenCode Assist");
    b.innerHTML = ICON_SPARK;
    return b;
  }

  private buildPanel(): HTMLDivElement {
    const p = document.createElement("div");
    p.className = "panel hidden";
    p.setAttribute("role", "dialog");
    p.setAttribute("aria-label", "OpenCode Assist");
    p.innerHTML = `
      <div class="head">
        <div class="title"><span class="logo">${ICON_SPARK_SM}</span><span>OpenCode Assist</span></div>
        <div class="row">
          ${LIVE_CONTROL_ENABLED ? `<button class="iconbtn" data-act="live" aria-label="Toggle live agent view and control" aria-pressed="false" title="Live view: let the agent fetch and control this tab">${ICON_EYE}</button>` : ""}
          <button class="iconbtn" data-act="close" aria-label="Close">${ICON_X}</button>
        </div>
      </div>
      <div class="body">
        <div class="hint">Draw an area on the page, then tell the agent what to do.</div>
        <div class="row">
          <button class="btn" data-act="draw">${ICON_PEN}<span>Draw area</span></button>
          <img class="preview hidden" data-ref="preview" alt="Selected area preview">
          <span class="sel" data-ref="sel">No area selected</span>
        </div>
        <textarea class="prompt" data-ref="prompt" rows="3" enterkeyhint="send" placeholder="Ask or command… (e.g. 'Explain this', 'Summarize', 'What is wrong here?')"></textarea>
        <input class="prompt pw" data-ref="pw" type="password" autocomplete="off" aria-label="Local OpenCode server password" placeholder="Local server password (only if your OpenCode server requires one — stored on this device only)">
        <div class="row wrap" aria-label="Quick actions">
          <button class="btn chip" data-act="chip" data-chip="Summarize the selected area.">Summarize</button>
          <button class="btn chip" data-act="chip" data-chip="Explain what is in the selected area in simple terms.">Explain</button>
          <button class="btn chip" data-act="chip" data-chip="Extract all links and key details from the selected area as a list.">Extract links</button>
          <button class="btn chip" data-act="chip" data-chip="Translate the selected area text to English.">Translate</button>
        </div>
        <div class="row wrap">
          <div class="seg" role="radiogroup" aria-label="Where to send">
            <label class="seg-item"><input type="radio" name="ocb-target" value="both"><span>Both</span></label>
            <label class="seg-item"><input type="radio" name="ocb-target" value="overlay"><span>Overlay</span></label>
            <label class="seg-item"><input type="radio" name="ocb-target" value="opencode"><span>OpenCode</span></label>
          </div>
          <span class="spacer"></span>
          <button class="btn primary" data-act="send">Send</button>
        </div>
        <div class="status" data-ref="status"></div>
        <div class="result empty" data-ref="result"></div>
      </div>`;
    p.addEventListener("click", (e) => this.onClick(e));
    p.addEventListener("change", (e) => this.onChange(e));
    p.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { this.toggle(false); e.preventDefault(); }
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { void this.submit(); e.preventDefault(); }
    });
    this.promptEl = p.querySelector('[data-ref="prompt"]') as HTMLTextAreaElement;
    this.pwEl = p.querySelector('[data-ref="pw"]') as HTMLInputElement;
    this.pwEl.value = String(storeGet("oc_password", "") || "");
    this.pwEl.addEventListener("change", () => {
      storeSet("oc_password", this.pwEl.value || "");
    });
    this.statusEl = p.querySelector('[data-ref="status"]') as HTMLDivElement;
    this.resultEl = p.querySelector('[data-ref="result"]') as HTMLDivElement;
    this.sendBtn = p.querySelector('[data-act="send"]') as HTMLButtonElement;
    this.drawBtn = p.querySelector('[data-act="draw"]') as HTMLButtonElement;
    this.liveBtn = p.querySelector('[data-act="live"]') as HTMLButtonElement;
    this.previewEl = p.querySelector('[data-ref="preview"]') as HTMLImageElement;
    this.selEl = p.querySelector('[data-ref="sel"]') as HTMLSpanElement;
    const radio = p.querySelector(`input[name="ocb-target"][value="${this.mode}"]`) as HTMLInputElement | null;
    if (radio) radio.checked = true;
    return p;
  }

  private onChange(e: Event) {
    const t = e.target as HTMLInputElement;
    if (t && t.name === "ocb-target") {
      const v = t.value as TargetMode;
      if (v === "both" || v === "overlay" || v === "opencode") {
        this.mode = v;
        storeSet("target_mode", v);
      }
    }
  }

  private onClick(e: Event) {
    const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
    if (!btn) return;
    const act = btn.getAttribute("data-act");
    if (act === "close") this.toggle(false);
    else if (act === "draw") this.startDraw();
    else if (act === "live") this.toggleLive();
    else if (act === "chip") { this.promptEl.value = btn.getAttribute("data-chip") || ""; this.promptEl.focus(); }
    else if (act === "send") void this.submit();
  }

  toggle(force?: boolean) {
    this.open = typeof force === "boolean" ? force : !this.open;
    this.panel.classList.toggle("hidden", !this.open);
    this.fab.classList.toggle("active", this.open);
    if (this.open) this.positionPanel();
  }

  toggleLive(force?: boolean) {
    if (!LIVE_CONTROL_ENABLED || !this.liveBtn) return;
    const want = typeof force === "boolean" ? force : !this.liveOn;
    if (want && liveBlockedHost()) {
      this.liveOn = false;
      this.setStatus("Live view blocked on " + location.hostname + " (sensitive host). Change blocked-hosts in extension options to override.", "err");
      return;
    }
    this.liveOn = want;
    if (this.liveOn) this.liveLastActivity = Date.now();
    this.liveBtn.classList.toggle("on", this.liveOn);
    this.liveBtn.setAttribute("aria-pressed", this.liveOn ? "true" : "false");
    if (this.liveOn) {
      this.setStatus("Live view ON — your agent can fetch this tab (screen, text, elements) and click/fill/navigate here…", "ok");
      // Push path first (<100ms): subscribe via background to the bridge SSE
      // stream. Session polling remains only as a slow fallback.
      const rt = extRuntime();
      if (rt && typeof rt.sendMessage === "function") {
        try { const p = rt.sendMessage({ type: "a2be:live_subscribe", token: String(storeGet("live_token", "") || "") }); if (p && p.catch) p.catch(() => { /* ignore */ }); } catch { /* ignore */ }
      }
      void (async () => {
        this.liveBridgeOk = await pingLiveBridge();
        this.liveNextFallbackAt = this.liveBridgeOk ? Date.now() + 10000 : 0;
        if (!this.liveBridgeOk) void this.pollLive();
      })();
      this.liveTimer = window.setInterval(() => {
        if (Date.now() - this.liveLastActivity > 300000) {
          this.toggleLive(false);
          this.setStatus("Live view auto-off (idle 5 min). Toggle the eye to resume.", "info");
          return;
        }
        // Re-subscribe keeps the MV3 background page/stream alive and
        // reconnects it if the bridge dropped.
        const rt2 = extRuntime();
        if (rt2 && typeof rt2.sendMessage === "function") {
          try { const p = rt2.sendMessage({ type: "a2be:live_subscribe", token: String(storeGet("live_token", "") || "") }); if (p && p.catch) p.catch(() => { /* ignore */ }); } catch { /* ignore */ }
        }
        void this.pollLive();
      }, 2000);
    } else {
      if (this.liveTimer !== null) { clearInterval(this.liveTimer); this.liveTimer = null; }
      this.liveBridgeOk = false;
      this.liveQueue.length = 0;
      this.setStatus("Live view OFF — agent control stopped.", "info");
    }
  }

  private ensureLiveListener() {
    if (!LIVE_CONTROL_ENABLED || this.liveListenerRegistered) return;
    this.liveListenerRegistered = true;
    const rt = extRuntime();
    try {
      if (rt?.onMessage?.addListener) {
        rt.onMessage.addListener((msg: any) => {
          if (msg && msg.type === "a2be:live_cmd" && msg.cmd) void this.handleLiveCommand(msg.cmd);
        });
      }
    } catch { /* ignore */ }
  }

  private handleLiveCommand(cmd: any) {
    if (!this.liveOn) return;
    const id = String(cmd?.id || "");
    if (!id || this.liveDoneCmds.has(id)) return;
    this.liveDoneCmds.add(id);
    this.liveLastActivity = Date.now();
    this.liveQueue.push(cmd);
    void this.drainLiveQueue();
  }

  private async drainLiveQueue() {
    if (this.liveBusy) return;
    this.liveBusy = true;
    try {
      while (this.liveOn && this.liveQueue.length) {
        const cmd = this.liveQueue.shift();
        const id = String(cmd?.id || "");
        let payload: any;
        try {
          const result = await executeLiveCommand(cmd);
          payload = { ok: true, action: cmd.action, ...result };
        } catch (e) {
          payload = { ok: false, action: cmd?.action, error: e instanceof Error ? e.message : String(e) };
        }
        if (typeof payload.error === "string" && payload.error.startsWith("PAUSED_FOR_HUMAN_VERIFICATION")) {
          this.setStatus("Paused: human verification on this page — complete it in the tab, then retry.", "err");
        } else if (typeof payload.error === "string" && payload.error.startsWith("NEEDS_CONFIRMATION")) {
          this.setStatus("Confirmation needed: " + payload.error, "err");
        }
        // Fast ack to the bridge first (this is the <100ms path), routed via
        // the background page so page CSP cannot block it. On ack success we
        // skip the session post entirely (posting there would trigger a new
        // agent run in the control session and clog the queue behind it).
        let acked = false;
        try {
          const rt = extRuntime();
          const liveTok = String(storeGet("live_token", "") || "");
          if (rt && typeof rt.sendMessage === "function") {
            const resp = await rt.sendMessage({ type: "a2be:live_report", token: liveTok, payload: { id, ...payload } });
            acked = !!(resp && resp.ok);
          }
          if (!acked) {
            const r = await fetch("http://127.0.0.1:4098/report", {
              method: "POST", headers: { "Content-Type": "application/json", ...(liveTok ? { Authorization: "Bearer " + liveTok } : {}) },
              body: JSON.stringify({ id, ...payload }),
            });
            acked = r.ok;
          }
        } catch { /* ignore */ }
        if (!acked) {
          // Fallback only: full result into the OpenCode Live Control session.
          void (async () => {
            try {
              if (!this.liveSessionId) this.liveSessionId = await getControlSession();
              await postLiveResult(this.liveSessionId, id, payload);
            } catch { /* ignore */ }
          })();
        }
      }
    } finally {
      this.liveBusy = false;
    }
  }

  private async pollLive() {
    if (!this.liveOn || this.livePolling || document.hidden) return;
    // Push bridge is primary (<100ms); session polling is a sparse fallback.
    if (this.liveBridgeOk && Date.now() < this.liveNextFallbackAt) return;
    this.livePolling = true;
    if (this.liveBridgeOk) this.liveNextFallbackAt = Date.now() + 10000;
    try {
      if (!this.liveSessionId) this.liveSessionId = await getControlSession();
      const payload = await ocReq(`/api/session/${encodeURIComponent(this.liveSessionId)}/message?limit=10`, { timeout: 12000 });
      const items = normalizeList(payload, ["messages", "items"]);
      for (const m of items) {
        const text = extractMessageText(m).trim();
        if (!text.startsWith(LIVE_CMD_PREFIX)) continue;
        let cmd: any = null;
        try { cmd = JSON.parse(text.slice(LIVE_CMD_PREFIX.length)); } catch { continue; }
        this.handleLiveCommand(cmd);
        break; // one new command per poll keeps ordering obvious
      }
    } catch (e) {
      this.setStatus("Live view error: " + (e instanceof Error ? e.message : String(e)), "err");
    } finally {
      this.livePolling = false;
    }
  }

  positionPanel() {
    if (!this.open) return;
    const vp = visibleRect();
    if (vp.w < 50 || vp.h < 50) return; // hidden/zero-size viewport (background tab)
    const r = this.fab.getBoundingClientRect();
    const gap = 12;
    const width = Math.min(380, Math.max(200, vp.w - 16));
    const relRight = r.right - vp.l;
    let left: number;
    if (vp.w <= 520) left = 8;
    else left = Math.min(Math.max(8, relRight - width), vp.w - width - 8);
    left = Math.max(8, Math.min(left, Math.max(8, vp.w - width - 8)));
    this.panel.style.width = Math.round(width) + "px";
    this.panel.style.left = Math.round(vp.l + left) + "px";
    this.panel.style.right = "auto";
    const fTop = r.top - vp.t;
    const fBottom = r.bottom - vp.t;
    const spaceAbove = fTop - gap - 8;
    const spaceBelow = vp.h - fBottom - gap - 8;
    const maxH = Math.round(vp.h * 0.74);
    if (spaceAbove >= Math.min(260, spaceBelow) && spaceAbove > 140) {
      // Anchor the panel's bottom edge at the FAB top, measured from the layout
      // viewport bottom (which is what `bottom` is relative to).
      const layoutH = window.innerHeight || vp.t + vp.h;
      const bottomOffset = Math.max(8, layoutH - (vp.t + fTop - gap));
      this.panel.style.top = "auto";
      this.panel.style.bottom = Math.round(bottomOffset) + "px";
      this.panel.style.maxHeight = Math.round(Math.min(spaceAbove, maxH)) + "px";
    } else {
      this.panel.style.bottom = "auto";
      this.panel.style.top = Math.round(vp.t + Math.max(8, fBottom + gap)) + "px";
      this.panel.style.maxHeight = Math.round(Math.min(Math.max(120, spaceBelow), maxH)) + "px";
    }
  }

  private loadFabPos() {
    let rel: any = storeGet("fab_rel", null);
    if (!rel || typeof rel.x !== "number" || typeof rel.y !== "number") {
      const old = storeGet("fab_pos", null); // legacy absolute position
      if (old && typeof old.left === "number" && typeof old.top === "number") {
        rel = { x: old.left, y: old.top };
      }
    }
    if (rel && typeof rel.x === "number" && typeof rel.y === "number" && isFinite(rel.x) && isFinite(rel.y)) {
      const vp = visibleRect();
      this.fabRel = {
        x: Math.min(Math.max(4, rel.x), Math.max(4, vp.w - 56)),
        y: Math.min(Math.max(4, rel.y), Math.max(4, vp.h - 56)),
      };
    }
  }

  private positionFab() {
    const vp = visibleRect();
    if (vp.w < 50 || vp.h < 50) return; // hidden/zero-size viewport (background tab)
    let rx: number, ry: number;
    if (this.fabRel) {
      rx = Math.min(Math.max(4, this.fabRel.x), Math.max(4, vp.w - 56));
      ry = Math.min(Math.max(4, this.fabRel.y), Math.max(4, vp.h - 56));
    } else {
      rx = Math.max(4, vp.w - 14 - 52);
      ry = Math.max(4, vp.h - 64 - 52);
    }
    this.fab.style.left = Math.round(vp.l + rx) + "px";
    this.fab.style.top = Math.round(vp.t + ry) + "px";
    this.fab.style.right = "auto";
    this.fab.style.bottom = "auto";
  }

  private initFabDrag() {
    const fab = this.fab;
    let sx = 0, sy = 0, origRelX = 0, origRelY = 0;
    let dragging = false, moved = false;
    let pid: number | null = null;
    fab.addEventListener("pointerdown", (ev: PointerEvent) => {
      if (ev.pointerType === "mouse" && ev.button !== 0) return;
      pid = ev.pointerId;
      sx = ev.clientX; sy = ev.clientY;
      const vp = visibleRect();
      const r = fab.getBoundingClientRect();
      origRelX = r.left - vp.l;
      origRelY = r.top - vp.t;
      this.fabRel = { x: origRelX, y: origRelY };
      dragging = true; moved = false;
      this.dragging = true;
      try { fab.setPointerCapture(pid); } catch { /* ignore */ }
      ev.preventDefault();
      ev.stopPropagation();
    });
    fab.addEventListener("pointermove", (ev: PointerEvent) => {
      if (!dragging || ev.pointerId !== pid) return;
      const dx = ev.clientX - sx;
      const dy = ev.clientY - sy;
      if (!moved && Math.hypot(dx, dy) < 8) return;
      if (!moved) { moved = true; fab.classList.add("dragging"); }
      const vp = visibleRect();
      const rx = Math.min(Math.max(4, origRelX + dx), Math.max(4, vp.w - 56));
      const ry = Math.min(Math.max(4, origRelY + dy), Math.max(4, vp.h - 56));
      this.fabRel = { x: rx, y: ry };
      fab.style.left = Math.round(vp.l + rx) + "px";
      fab.style.top = Math.round(vp.t + ry) + "px";
      fab.style.right = "auto";
      fab.style.bottom = "auto";
      ev.preventDefault();
    });
    const finish = (ev: PointerEvent) => {
      if (!dragging || ev.pointerId !== pid) return;
      dragging = false;
      this.dragging = false;
      try { fab.releasePointerCapture(pid); } catch { /* ignore */ }
      fab.classList.remove("dragging");
      if (moved) {
        if (this.fabRel) storeSet("fab_rel", { x: Math.round(this.fabRel.x), y: Math.round(this.fabRel.y) });
        if (this.open) this.positionPanel();
      } else {
        this.toggle();
      }
      pid = null;
      ev.preventDefault();
    };
    fab.addEventListener("pointerup", finish);
    fab.addEventListener("pointercancel", finish);
  }

  private setStatus(msg: string, kind: "info" | "err" | "ok" = "info") {
    this.statusEl.textContent = msg;
    this.statusEl.className = "status" + (kind === "info" ? "" : " " + kind);
  }

  private setResult(text: string) {
    this.resultEl.textContent = text || "";
    this.resultEl.classList.toggle("empty", !text);
    this.resultEl.scrollTop = 0;
  }

  refreshSettings() {
    // Extension storage hydrates asynchronously (or changes on the options
    // page): pull the latest values into the already-mounted panel.
    if (this.pwEl && document.activeElement !== this.pwEl) {
      this.pwEl.value = String(storeGet("oc_password", "") || "");
    }
    const savedMode = storeGet("target_mode", this.mode);
    if (savedMode === "both" || savedMode === "overlay" || savedMode === "opencode") {
      this.mode = savedMode;
      const radio = this.shadow?.querySelector(`input[name="ocb-target"][value="${this.mode}"]`) as HTMLInputElement | null;
      if (radio) radio.checked = true;
    }
    this.loadFabPos();
    if (!this.dragging) this.positionFab();
  }

  private refreshControls() {
    const busy = this.busy || this.capturing;
    this.sendBtn.disabled = busy;
    this.drawBtn.disabled = busy;
    this.refreshSel();
  }

  private refreshSel() {
    if (this.rect) {
      this.selEl.textContent = `Area ${Math.round(this.rect.w)}×${Math.round(this.rect.h)}`;
      this.selEl.classList.add("has");
    } else {
      this.selEl.textContent = "No area selected";
      this.selEl.classList.remove("has");
    }
    if (this.selection && this.selection.imageDataUrl) {
      this.previewEl.src = this.selection.imageDataUrl;
      this.previewEl.classList.remove("hidden");
    } else {
      this.previewEl.removeAttribute("src");
      this.previewEl.classList.add("hidden");
    }
  }

  private startDraw() {
    if (this.drawLayer || this.busy || this.capturing) return;
    this.toggle(false);
    const layer = document.createElement("div");
    layer.className = "draw-layer";
    layer.innerHTML = `
      <div class="draw-banner">Drag to select an area · <button class="linkbtn" data-dact="cancel" type="button">Cancel</button></div>
      <div class="draw-box" data-ref="box"><span class="draw-size" data-ref="dims"></span></div>`;
    this.shadow.appendChild(layer);
    this.drawLayer = layer;

    // The draw layer covers the layout viewport; keep the banner inside the visible area.
    try {
      const vp0 = visibleRect();
      const banner = layer.querySelector(".draw-banner") as HTMLDivElement | null;
      if (banner) banner.style.top = Math.round(vp0.t + 14) + "px";
    } catch { /* ignore */ }

    const box = layer.querySelector('[data-ref="box"]') as HTMLDivElement;
    const dims = layer.querySelector('[data-ref="dims"]') as HTMLSpanElement;
    let startX = 0, startY = 0;
    let drawing = false;
    let activePid: number | null = null;

    const pos = (cx: number, cy: number) => {
      const x = Math.min(startX, cx);
      const y = Math.min(startY, cy);
      const w = Math.abs(cx - startX);
      const h = Math.abs(cy - startY);
      const vp = visibleRect();
      box.style.display = "block";
      box.style.left = Math.round(vp.l + x) + "px";
      box.style.top = Math.round(vp.t + y) + "px";
      box.style.width = w + "px";
      box.style.height = h + "px";
      dims.textContent = `${Math.round(w)} × ${Math.round(h)}`;
      dims.classList.toggle("inside", y < 34);
    };

    const onDown = (ev: PointerEvent) => {
      const t = ev.target as HTMLElement | null;
      if (t && t.closest && t.closest('[data-dact="cancel"]')) return;
      if (ev.pointerType === "mouse" && ev.button !== 0) return;
      if (drawing) return;
      drawing = true;
      activePid = ev.pointerId;
      startX = ev.clientX; startY = ev.clientY;
      try { layer.setPointerCapture(ev.pointerId); } catch { /* ignore */ }
      pos(startX, startY);
      ev.preventDefault();
      ev.stopPropagation();
    };
    const onMove = (ev: PointerEvent) => {
      if (!drawing || ev.pointerId !== activePid) return;
      pos(ev.clientX, ev.clientY);
      ev.preventDefault();
      ev.stopPropagation();
    };
    const onUp = (ev: PointerEvent) => {
      if (!drawing || ev.pointerId !== activePid) return;
      drawing = false;
      activePid = null;
      try { layer.releasePointerCapture(ev.pointerId); } catch { /* ignore */ }
      const x = Math.min(startX, ev.clientX);
      const y = Math.min(startY, ev.clientY);
      const w = Math.abs(ev.clientX - startX);
      const h = Math.abs(ev.clientY - startY);
      if (w > 8 && h > 8) {
        const vp = visibleRect();
        this.rect = clampRect({ x: x + vp.l, y: y + vp.t, w, h });
        this.selection = null;
        this.endDraw();
        void this.captureCurrent();
      } else {
        this.endDraw();
      }
      ev.preventDefault();
      ev.stopPropagation();
    };
    const onCancel = (ev: Event) => {
      const t = ev.target as HTMLElement | null;
      if (t && t.closest && t.closest('[data-dact="cancel"]')) {
        ev.preventDefault();
        ev.stopPropagation();
        this.endDraw();
      }
    };

    layer.addEventListener("pointerdown", onDown);
    layer.addEventListener("pointermove", onMove);
    layer.addEventListener("pointerup", onUp);
    layer.addEventListener("pointercancel", onUp);
    layer.addEventListener("click", onCancel);
  }

  private endDraw() {
    if (this.drawLayer) {
      this.drawLayer.remove();
      this.drawLayer = null;
    }
    this.toggle(true);
    this.refreshSel();
    if (this.rect) this.setStatus("Area selected. Type a command and hit Send.", "ok");
  }

  private async captureCurrent() {
    if (!this.rect) return;
    const token = ++this.captureToken;
    this.capturing = true;
    this.setStatus("Capturing area…", "info");
    this.refreshControls();
    try {
      const sel = await captureSelection(this.rect);
      if (token !== this.captureToken) return;
      this.selection = sel;
      this.captureNote(sel);
    } catch (e) {
      if (token === this.captureToken) {
        this.setStatus("Could not capture the area: " + (e instanceof Error ? e.message : String(e)), "err");
      }
    } finally {
      if (token === this.captureToken) {
        this.capturing = false;
        this.refreshControls();
      }
    }
  }

  private captureNote(sel: Selection) {
    if (sel.imageDataUrl) {
      this.setStatus("Area selected. Type a command and hit Send.", "ok");
    } else if (sel.text) {
      this.setStatus("Area selected (text only — screenshot unavailable). Type a command and hit Send.", "ok");
    } else {
      this.setStatus("Area selected, but no text or screenshot could be read here. Try another area.", "err");
    }
  }

  private async submit() {
    if (this.busy || this.capturing) return;
    const prompt = (this.promptEl.value || "").trim();
    if (!prompt) { this.setStatus("Type a command or question first.", "err"); return; }

    this.busy = true;
    this.refreshControls();
    this.setResult("");
    try {
      let sel: Selection | null = this.selection;
      if (!sel && this.rect) {
        this.setStatus("Capturing area…", "info");
        sel = await captureSelection(this.rect);
        this.selection = sel;
        this.refreshSel();
      }
      if (!sel) {
        // No drawn area: use the whole visible screen.
        this.setStatus("Capturing page…", "info");
        const vp = visibleRect();
        sel = await captureSelection({ x: vp.l, y: vp.t, w: vp.w, h: vp.h });
      }
      if (!sel.text && !sel.imageDataUrl) {
        this.setStatus("Could not read anything in the selected area. Draw over some content.", "err");
        return;
      }

      this.setStatus(this.mode === "opencode" ? "Sending to OpenCode…" : "Asking OpenCode… (waiting for the reply)", "info");
      const res = await runAssist({
        prompt,
        mode: this.mode,
        page: { url: location.href, title: document.title },
        selection: sel,
      });
      if (!res.ok) {
        this.setStatus("Request failed.", "err");
        return;
      }
      if (this.mode === "opencode") {
        this.setStatus("Sent to OpenCode. Check your OpenCode session for the answer.", "ok");
        this.setResult("");
      } else if (this.mode === "both") {
        this.setStatus("Sent to OpenCode — reply:", "ok");
        this.setResult(res.text || "(No text reply)");
      } else {
        this.setStatus("Reply:", "ok");
        this.setResult(res.text || "(No text reply)");
      }
    } catch (e) {
      this.setStatus(e instanceof Error ? e.message : String(e), "err");
    } finally {
      this.busy = false;
      this.refreshControls();
    }
  }
}

// ─── Boot ────────────────────────────────────────────────────────────────────

async function boot() {
  if (window.top !== window.self) return;
  if (document.getElementById(HOST_ID)) return;
  // Extension storage is async: hydrate before first mount so the saved mode,
  // FAB position and credentials are correct on the first paint.
  await hydrateExtensionStorage();
  if (document.getElementById(HOST_ID)) return;
  try {
    const overlay = new AssistantOverlay();
    overlay.mount();
    onStorageHydrated = () => overlay.refreshSettings();
    if (!IS_EXTENSION) {
      // Userscript-only debugging handle (content scripts are isolated from
      // the page anyway, but keep the extension surface minimal).
      (globalThis as any).__OCB_ASSIST__ = {
        version: VERSION,
        overlay,
        captureSelection,
        runAssist,
        extractTextInRect,
        listSessions,
      };
    }
  } catch (e) {
    console.error("[ocb-assist] mount failed", e);
  }
}

void boot();
