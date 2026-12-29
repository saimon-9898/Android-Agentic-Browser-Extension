import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const meta = fs.readFileSync(path.join(root, "src/meta.txt"), "utf8").trimEnd();

const result = await build({
  entryPoints: [path.join(root, "src/main.ts")],
  bundle: true,
  format: "iife",
  minify: true,
  write: false,
  target: ["firefox120"],
  legalComments: "none",
  charset: "utf8",
  logLevel: "info",
});
const js = result.outputFiles[0].text;
const code = meta + "\n" + js + "\n";
const outDir = path.join(root, "dist");
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, "opencode-assist.user.js");
fs.writeFileSync(outFile, code);
try {
  fs.copyFileSync(outFile, "/data/data/com.termux/files/usr/tmp/ocb-install/opencode-assist.user.js");
} catch (e) { console.warn("copy failed", e.message); }
console.log("built", outFile, code.length, "bytes");
