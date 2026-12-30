"use strict";
/* A2BE options page: persists the same keys the content script reads via
   storage.local (oc_user, oc_password, api_base, oc_ports). No network use. */
const KEYS = ["oc_user", "oc_password", "api_base", "oc_ports", "live_token", "live_blocked_hosts"];
const api = (typeof browser !== "undefined" && browser.storage)
  ? browser.storage.local
  : (typeof chrome !== "undefined" && chrome.storage ? chrome.storage.local : null);

const form = document.getElementById("form");
const statusEl = document.getElementById("status");
const fields = {};
const redactEl = document.getElementById("redact");
for (const k of KEYS) fields[k] = document.getElementById(k);

function setStatus(msg, kind) {
  statusEl.textContent = msg;
  statusEl.className = kind || "";
}

function loopbackOrigin(raw) {
  const s = String(raw || "").trim().replace(/\/+$/, "");
  if (!s) return "";
  let u;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol !== "http:" || (u.hostname !== "127.0.0.1" && u.hostname !== "localhost")) return null;
  return u.origin;
}

async function load() {
  if (!api) { setStatus("Extension storage unavailable in this context.", "err"); return; }
  const got = await api.get(KEYS);
  for (const k of KEYS) {
    if (got && typeof got[k] === "string") fields[k].value = got[k];
  }
  if (got && typeof got.redact === "boolean") redactEl.checked = got.redact;
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!api) return;
  const base = loopbackOrigin(fields.api_base.value);
  if (base === null) {
    setStatus("Server base URL must be http://127.0.0.1:<port> or http://localhost:<port>, or empty.", "err");
    return;
  }
  const ports = fields.oc_ports.value.split(/[,\s]+/).filter(Boolean);
  const bad = ports.filter((p) => !/^\d+$/.test(p) || Number(p) < 1 || Number(p) > 65535);
  if (bad.length) {
    setStatus("Ports must be numbers between 1 and 65535: " + bad.join(", "), "err");
    return;
  }
  await api.set({
    oc_user: fields.oc_user.value.trim() || "opencode",
    oc_password: fields.oc_password.value || "",
    api_base: base,
    oc_ports: ports.join(","),
    live_token: fields.live_token.value.trim(),
    live_blocked_hosts: fields.live_blocked_hosts.value.trim(),
    redact: redactEl.checked,
  });
  setStatus("Saved. Open any page and try the floating button.", "ok");
});

load().catch(() => setStatus("Could not read saved settings.", "err"));
