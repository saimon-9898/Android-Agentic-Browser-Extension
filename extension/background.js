"use strict";
/**
 * A2BE background page: loopback-only HTTP proxy for the content script.
 *
 * The content script (content.js) talks to the user's local OpenCode server
 * exclusively through this page. Requests are accepted only for
 * http://127.0.0.1 or http://localhost with a path under /api/, credentials
 * are omitted, and the response is returned as {status, text}. Nothing else
 * in the extension can reach the network, and no code is fetched remotely.
 */
const MESSAGE_TYPE = "a2be:xhr";
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost"]);

function isAllowedUrl(raw) {
  let u;
  try { u = new URL(String(raw || "")); } catch { return null; }
  if (u.protocol !== "http:") return null;
  if (!LOOPBACK_HOSTS.has(u.hostname)) return null;
  if (!u.pathname.startsWith("/api/")) return null;
  if (u.username || u.password) return null;
  return u;
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.type !== MESSAGE_TYPE) return undefined;
  (async () => {
    try {
      const url = isAllowedUrl(msg.url);
      if (!url) throw new Error("Refusing non-loopback or non-API request: " + String(msg.url || ""));
      const method = String(msg.method || "GET").toUpperCase();
      const timeout = Math.max(1, Math.min(Number(msg.timeout) || 20000, 180000));
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeout);
      try {
        const headers = {};
        const src = msg.headers && typeof msg.headers === "object" ? msg.headers : {};
        for (const k of Object.keys(src)) {
          if (/^authorization$/i.test(k) || /^content-type$/i.test(k)) {
            headers[k] = String(src[k]);
          }
        }
        const init = { method, headers, signal: ctrl.signal, credentials: "omit" };
        if (method !== "GET" && method !== "HEAD" && typeof msg.data === "string" && msg.data.length > 0) {
          init.body = msg.data;
        }
        const res = await fetch(url.toString(), init);
        sendResponse({ ok: true, status: res.status, text: await res.text() });
      } finally {
        clearTimeout(timer);
      }
    } catch (e) {
      const aborted = e && e.name === "AbortError";
      sendResponse({ ok: false, error: aborted ? "Request timed out" : String((e && e.message) || e) });
    }
  })();
  return true; // keep the message channel open for the async reply
});
