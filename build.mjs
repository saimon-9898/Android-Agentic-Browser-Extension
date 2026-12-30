import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const VERSION = pkg.version;
const EXT_DIR = path.join(root, "extension");
const DIST = path.join(root, "dist");
const FIREFOX_DIR = path.join(DIST, "firefox");
const FIREFOX_STORE_DIR = path.join(DIST, "firefox-store");
const only = process.argv.includes("--userscript-only") ? "userscript"
  : process.argv.includes("--extension-only") ? "extension"
  : process.argv.includes("--store-only") ? "store" : "all";

const meta = fs.readFileSync(path.join(root, "src/meta.txt"), "utf8").trimEnd();
if (!new RegExp(`^// @version\\s+${VERSION.replace(/\./g, "\\.")}\\s*$`, "m").test(meta)) {
  throw new Error(`src/meta.txt @version does not match package.json version (${VERSION}); bump both together`);
}

const defines = (isExtension, live = true) => ({
  __IS_EXTENSION__: isExtension ? "true" : "false",
  __EXT_VERSION__: JSON.stringify(VERSION),
  __LIVE_CONTROL__: live ? "true" : "false",
});

async function bundle(isExtension, minify, live = true) {
  const result = await build({
    entryPoints: [path.join(root, "src/main.ts")],
    bundle: true,
    format: "iife",
    minify,
    write: false,
    target: ["firefox120"],
    legalComments: "none",
    charset: "utf8",
    logLevel: "info",
    define: defines(isExtension, live),
  });
  return result.outputFiles[0].text;
}

function copyTree(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const name of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, name.name);
    const d = path.join(dst, name.name);
    if (name.isDirectory()) copyTree(s, d);
    else fs.copyFileSync(s, d);
  }
}

function listFiles(dir, base = dir, out = []) {
  for (const name of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, name.name);
    if (name.isDirectory()) listFiles(p, base, out);
    else out.push(path.relative(base, p).split(path.sep).join("/"));
  }
  return out.sort();
}

// Minimal deterministic STORE (no compression) ZIP writer — no extra deps.
const crcTable = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function dosDateTime(d = new Date()) {
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2);
  return { date, time };
}
function zipStore(files) {
  // files: [{name, data:Buffer}]
  const { date, time } = dosDateTime();
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const f of files) {
    const nameBuf = Buffer.from(f.name, "utf8");
    const crc = crc32(f.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    local.writeUInt16LE(0, 8); // STORE
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(f.data.length, 18);
    local.writeUInt32LE(f.data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, nameBuf, f.data);

    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0x0800, 8);
    cen.writeUInt16LE(0, 10);
    cen.writeUInt16LE(time, 12);
    cen.writeUInt16LE(date, 14);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(f.data.length, 20);
    cen.writeUInt32LE(f.data.length, 24);
    cen.writeUInt16LE(nameBuf.length, 28);
    cen.writeUInt32LE(offset, 42);
    central.push(cen, nameBuf);
    offset += local.length + nameBuf.length + f.data.length;
  }
  const centralSize = central.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, ...central, end]);
}

if (only === "all" || only === "userscript") {
  const js = await bundle(false, true);
  const code = meta + "\n" + js + "\n";
  fs.mkdirSync(DIST, { recursive: true });
  const outFile = path.join(DIST, "opencode-assist.user.js");
  fs.writeFileSync(outFile, code);
  const copyTo = process.env.A2BE_INSTALL_COPY_TO;
  if (copyTo) {
    try { fs.copyFileSync(outFile, copyTo); } catch (e) { console.warn("copy failed", e.message); }
  }
  console.log("built", outFile, code.length, "bytes");
}

async function buildExtension(outDir, live, zipSuffix) {
  const manifest = JSON.parse(fs.readFileSync(path.join(EXT_DIR, "manifest.json"), "utf8"));
  if (manifest.manifest_version !== 3) throw new Error("extension/manifest.json: manifest_version must be 3");
  if (manifest.version !== VERSION) throw new Error(`extension/manifest.json version (${manifest.version}) != package.json version (${VERSION})`);
  if (!manifest.browser_specific_settings?.gecko?.id) throw new Error("extension/manifest.json: browser_specific_settings.gecko.id is required by AMO");
  if (!manifest.icons?.["128"]) throw new Error("extension/manifest.json: icons.128 is required by AMO");

  // Extension bundle is intentionally NOT minified: AMO reviewers read this
  // file, and it is small (~100 KB unminified).
  const js = await bundle(true, false, live);
  fs.rmSync(outDir, { recursive: true, force: true });
  copyTree(EXT_DIR, outDir);
  if (!live) {
    // Store flavor: SSE-less background, no *-store.js helper left behind.
    fs.copyFileSync(path.join(EXT_DIR, "background-store.js"), path.join(outDir, "background.js"));
    fs.rmSync(path.join(outDir, "background-store.js"));
  } else {
    fs.rmSync(path.join(outDir, "background-store.js"));
  }
  fs.writeFileSync(path.join(outDir, "content.js"), js + "\n");

  const names = listFiles(outDir);
  const zipBuf = zipStore(names.map((n) => ({ name: n, data: fs.readFileSync(path.join(outDir, n)) })));
  const zipFile = path.join(DIST, `android-agentic-browser-extension-${VERSION}-firefox${zipSuffix}.zip`);
  fs.writeFileSync(zipFile, zipBuf);
  console.log("built", outDir, `(${names.length} files)`);
  console.log("built", zipFile, zipBuf.length, "bytes");
}

if (only === "all" || only === "extension") {
  await buildExtension(FIREFOX_DIR, true, "");
}

if (only === "all" || only === "store") {
  // Store flavor: live control compiled out (no eye, no bridge stream) —
  // this is the AMO submission build. Local flavor above keeps the eye.
  await buildExtension(FIREFOX_STORE_DIR, false, "-store");
}
