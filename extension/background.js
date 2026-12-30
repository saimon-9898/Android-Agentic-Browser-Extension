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
// Live-view push channel (eye toggle): SSE stream from the local bridge
// server (tools/live-bridge/server.py). Commands arrive here and are
// broadcast to content scripts; each tab only acts while its eye is on.
const LIVE_BRIDGE_EVENTS = "http://127.0.0.1:4098/events";
let liveStreamAbort = null;
let liveBridgeToken = "";
// Tabs that asked to receive live commands (eye on). Tracked per-tab because
// runtime.sendMessage does not reach content scripts in Chromium; Firefox
// gets both paths (deduped by command id in the content script).
const liveTabIds = new Set();
if (chrome.tabs && chrome.tabs.onRemoved) {
  chrome.tabs.onRemoved.addListener((tabId) => liveTabIds.delete(tabId));
}

async function runLiveStream() {
  const ctrl = new AbortController();
  liveStreamAbort = ctrl;
  try {
    const headers = { Accept: "text/event-stream" };
    const tok = liveBridgeToken;
    if (tok) headers.Authorization = "Bearer " + tok;
    const res = await fetch(LIVE_BRIDGE_EVENTS, { signal: ctrl.signal, headers });
    if (!res.ok || !res.body) throw new Error("live bridge status " + res.status);
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith("data:")) continue;
        try {
          const cmd = JSON.parse(line.slice(5).trim());
          const msg = { type: "a2be:live_cmd", cmd };
          chrome.runtime.sendMessage(msg).catch(() => { /* no extension page */ });
          for (const tabId of liveTabIds) {
            try {
              const p = chrome.tabs.sendMessage(tabId, msg);
              if (p && p.catch) p.catch(() => liveTabIds.delete(tabId));
            } catch { liveTabIds.delete(tabId); }
          }
        } catch { /* ignore malformed frame */ }
      }
    }
  } catch { /* bridge down / aborted: content-side session polling is the fallback */ }
  finally { if (liveStreamAbort === ctrl) liveStreamAbort = null; }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && (msg.type === "a2be:live_report" || msg.type === "a2be:live_ping")) {
    (async () => {
      try {
        const tok = (typeof msg.token === "string" && msg.token) || liveBridgeToken || "";
        const headers = { "Content-Type": "application/json" };
        if (tok) headers.Authorization = "Bearer " + tok;
        if (msg.type === "a2be:live_ping") {
          const r = await fetch("http://127.0.0.1:4098/ping", { headers });
          sendResponse({ ok: r.ok });
        } else {
          const r = await fetch("http://127.0.0.1:4098/report", { method: "POST", headers, body: JSON.stringify(msg.payload || {}) });
          sendResponse({ ok: r.ok, status: r.status });
        }
      } catch (e) { sendResponse({ ok: false, error: String((e && e.message) || e) }); }
    })();
    return true;
  }
  if (msg && msg.type === "a2be:live_subscribe") {
    if (typeof msg.token === "string" && msg.token && msg.token !== liveBridgeToken) {
      liveBridgeToken = msg.token;
      if (liveStreamAbort) { try { liveStreamAbort.abort(); } catch { /* ignore */ } liveStreamAbort = null; }
    }
    if (sender && sender.tab && typeof sender.tab.id === "number") liveTabIds.add(sender.tab.id);
    if (!liveStreamAbort) runLiveStream();
    sendResponse({ ok: true, subscribed: true });
    return undefined;
  }
  return undefined;
});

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
