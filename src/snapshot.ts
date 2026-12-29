/**
 * Self-contained visual snapshot renderer.
 *
 * Draws an approximation of what is visible inside a viewport rectangle onto a
 * canvas: element background boxes, borders, images that can be drawn without
 * tainting the canvas, form-control values, and text placed at the exact
 * layout rectangles reported by Range.getClientRects().
 *
 * No DOM cloning, no iframe, no external libraries — works in sandboxed /
 * Xray script worlds (Tampermonkey, extension content scripts) where
 * html2canvas-style document cloning breaks.
 */

export type SnapRect = { x: number; y: number; w: number; h: number };

const SKIP_TAGS = new Set<string>([
  "SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "META", "LINK", "TITLE", "HEAD", "BASE",
  "IFRAME", "OBJECT", "EMBED", "AUDIO", "SOURCE", "TRACK", "MAP", "AREA", "DATALIST",
  "OPTION", "OPTGROUP", "PARAM", "COL", "COLGROUP",
  "DEFS", "SYMBOL", "CLIPPATH", "MASK", "MARKER", "PATTERN", "LINEARGRADIENT",
  "RADIALGRADIENT", "FILTER",
]);

function colorAlpha(c: string | null | undefined): number {
  if (!c) return 0;
  const s = String(c).trim().toLowerCase();
  if (!s || s === "transparent") return 0;
  const m = /^rgba?\(([^)]+)\)$/.exec(s);
  if (m) {
    const parts = m[1].split(/[,\s/]+/).filter(Boolean);
    let a = 1;
    if (parts.length >= 4) a = parts[3].endsWith("%") ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
    return isFinite(a) ? Math.max(0, Math.min(1, a)) : 1;
  }
  if (s.startsWith("color(") || s.startsWith("hwb(") || s.startsWith("lab(") || s.startsWith("lch(") || s.startsWith("oklab(") || s.startsWith("oklch(")) {
    const mm = /\/\s*([\d.]+)(%?)\s*\)$/.exec(s);
    if (mm) {
      const v = parseFloat(mm[1]);
      return mm[2] ? v / 100 : v;
    }
    return 1;
  }
  return 1;
}

function gradientInfo(bg: string): { colors: string[]; angle: number } | null {
  if (!bg || String(bg).indexOf("gradient(") < 0) return null;
  const colors = String(bg).match(/rgba?\([^)]*\)|#[0-9a-fA-F]{3,8}|color\([^)]*\)|(?:hwb|lab|lch|oklab|oklch)\([^)]*\)/g);
  if (!colors || colors.length < 2) return null;
  let angle = 180;
  const m = /^[a-z-]+\(\s*(-?[\d.]+)deg/.exec(bg);
  if (m) {
    angle = parseFloat(m[1]);
  } else if (/^[a-z-]+\(\s*to\s+/i.test(bg)) {
    const dm = /^[a-z-]+\(\s*to\s+([a-z ]+?)\s*[,)]/i.exec(bg);
    const dir = dm ? dm[1].trim().toLowerCase() : "";
    const map: Record<string, number> = {
      top: 0, "top right": 45, "right top": 45, right: 90, "bottom right": 135,
      "right bottom": 135, bottom: 180, "bottom left": 225, "left bottom": 225,
      left: 270, "top left": 315, "left top": 315,
    };
    if (dir in map) angle = map[dir];
  }
  return { colors: colors.slice(0, 5), angle };
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  const anyCtx = ctx as any;
  if (rr > 0.5 && typeof anyCtx.roundRect === "function") {
    anyCtx.roundRect(x, y, Math.max(0, w), Math.max(0, h), rr);
  } else {
    ctx.rect(x, y, Math.max(0, w), Math.max(0, h));
  }
}

function strokeRoundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, lw: number, color: string): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  const inset = Math.min(lw / 2, w / 2, h / 2);
  const ix = x + inset, iy = y + inset;
  const iw = Math.max(0, w - inset * 2), ih = Math.max(0, h - inset * 2);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.beginPath();
  const anyCtx = ctx as any;
  if (rr > 0.5 && typeof anyCtx.roundRect === "function") {
    anyCtx.roundRect(ix, iy, iw, ih, Math.max(0, rr - inset));
  } else {
    ctx.rect(ix, iy, iw, ih);
  }
  ctx.stroke();
  ctx.restore();
}

export function renderSnapshot(rect: SnapRect, hostId: string): string {
  const cssW = Math.max(1, Math.round(rect.w));
  const cssH = Math.max(1, Math.round(rect.h));
  const dpr = window.devicePixelRatio || 1;
  let scale = Math.min(Math.max(dpr, 1), 2);
  const MAX_PIXELS = 1_200_000;
  if (cssW * cssH * scale * scale > MAX_PIXELS) {
    scale = Math.max(0.5, Math.sqrt(MAX_PIXELS / (cssW * cssH)));
  }
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(cssW * scale));
  canvas.height = Math.max(1, Math.round(cssH * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D not available");

  // Base page color (html background, then body background which wins visually).
  let pageBg = "#ffffff";
  try {
    const hs = window.getComputedStyle(document.documentElement);
    if (colorAlpha(hs.backgroundColor) > 0) pageBg = String(hs.backgroundColor);
    const bodyEl = document.body || document.documentElement;
    const bs = window.getComputedStyle(bodyEl);
    if (colorAlpha(bs.backgroundColor) > 0) pageBg = String(bs.backgroundColor);
  } catch { /* ignore */ }
  ctx.fillStyle = pageBg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Work in viewport coordinates.
  ctx.setTransform(scale, 0, 0, scale, -rect.x * scale, -rect.y * scale);
  ctx.beginPath();
  ctx.rect(rect.x, rect.y, rect.w, rect.h);
  ctx.clip();

  const selL = rect.x, selT = rect.y, selR = rect.x + rect.w, selB = rect.y + rect.h;
  const hits = (r: { left: number; top: number; right: number; bottom: number }) =>
    r.right > selL && r.left < selR && r.bottom > selT && r.top < selB;

  const now = () => (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now());
  const t0 = now();
  let visited = 0;
  let textBudget = 5000;
  const NODE_BUDGET = 6000;
  const TIME_BUDGET_MS = 500;

  function radiusOf(cs: CSSStyleDeclaration, w: number, h: number): number {
    const tl = parseFloat(cs.borderTopLeftRadius) || 0;
    const tr = parseFloat(cs.borderTopRightRadius) || 0;
    const br = parseFloat(cs.borderBottomRightRadius) || 0;
    const bl = parseFloat(cs.borderBottomLeftRadius) || 0;
    let r = tl;
    if (!(tl === tr && tr === br && br === bl)) r = Math.min(tl, tr, br, bl) || 0;
    return Math.max(0, Math.min(r, w / 2, h / 2));
  }

  function paintBox(cs: CSSStyleDeclaration, r: DOMRect, alpha: number): void {
    if (r.width < 0.5 || r.height < 0.5) return;
    const x = r.left, y = r.top, w = r.width, h = r.height;
    const rad = radiusOf(cs, w, h);
    const bgA = colorAlpha(cs.backgroundColor);
    const grad = gradientInfo(cs.backgroundImage || "");
    if (alpha > 0.01 && (bgA > 0 || grad)) {
      ctx.save();
      ctx.globalAlpha = alpha;
      if (grad) {
        const a = (grad.angle * Math.PI) / 180;
        const dx = Math.sin(a), dy = -Math.cos(a);
        const cx = x + w / 2, cy = y + h / 2;
        const half = (Math.abs(dx) * w + Math.abs(dy) * h) / 2 || 1;
        const g = ctx.createLinearGradient(cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half);
        const n = grad.colors.length;
        for (let i = 0; i < n; i++) {
          try { g.addColorStop(n === 1 ? 0 : i / (n - 1), grad.colors[i]); } catch { /* ignore */ }
        }
        ctx.fillStyle = g;
      } else {
        ctx.fillStyle = String(cs.backgroundColor);
      }
      roundRectPath(ctx, x, y, w, h, rad);
      ctx.fill();
      ctx.restore();
    }
    // Borders
    try {
      const bws = [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth].map((v) => parseFloat(v) || 0);
      const bss = [cs.borderTopStyle, cs.borderRightStyle, cs.borderBottomStyle, cs.borderLeftStyle];
      const bcs = [cs.borderTopColor, cs.borderRightColor, cs.borderBottomColor, cs.borderLeftColor];
      const uniform = bws[0] === bws[1] && bws[1] === bws[2] && bws[2] === bws[3] &&
        bss[0] === bss[1] && bss[1] === bss[2] && bss[2] === bss[3] &&
        bcs[0] === bcs[1] && bcs[1] === bcs[2] && bcs[2] === bcs[3];
      if (uniform) {
        if (bws[0] > 0 && bss[0] && bss[0] !== "none" && bss[0] !== "hidden" && colorAlpha(bcs[0]) > 0) {
          ctx.save();
          ctx.globalAlpha = alpha;
          strokeRoundRect(ctx, x, y, w, h, rad, bws[0], String(bcs[0]));
          ctx.restore();
        }
      } else {
        ctx.save();
        ctx.globalAlpha = alpha;
        const sides: Array<[number, string, string, number, string, (lw: number) => [number, number, number, number]]> = [
          [bws[0], bss[0], bcs[0], 0, "x", (lw) => [x, y, w, lw]],
          [bws[1], bss[1], bcs[1], 1, "y", (lw) => [x + w - lw, y, lw, h]],
          [bws[2], bss[2], bcs[2], 2, "x", (lw) => [x, y + h - lw, w, lw]],
          [bws[3], bss[3], bcs[3], 3, "y", (lw) => [x, y, lw, h]],
        ];
        for (const [lw, st, col, , , box] of sides) {
          if (!(lw > 0) || !st || st === "none" || st === "hidden" || colorAlpha(col) <= 0) continue;
          ctx.fillStyle = String(col);
          const b = box(lw);
          ctx.fillRect(b[0], b[1], b[2], b[3]);
        }
        ctx.restore();
      }
    } catch { /* ignore */ }
  }

  function paintMediaPlaceholder(r: DOMRect, alpha: number, label: string): void {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = "rgba(128,128,128,0.16)";
    roundRectPath(ctx, r.left, r.top, r.width, r.height, 4);
    ctx.fill();
    ctx.strokeStyle = "rgba(128,128,128,0.38)";
    ctx.lineWidth = 1;
    roundRectPath(ctx, r.left, r.top, r.width, r.height, 4);
    ctx.stroke();
    if (label) {
      ctx.fillStyle = "rgba(95,95,105,0.92)";
      ctx.font = "11px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.beginPath();
      ctx.rect(r.left, r.top, r.width, r.height);
      ctx.clip();
      // Wrap the label over at most 3 short lines.
      const words = label.replace(/\s+/g, " ").trim().split(" ").slice(0, 14);
      const maxW = Math.max(12, r.width - 8);
      const lines: string[] = [];
      let curLine = "";
      for (const wd of words) {
        const cand = curLine ? curLine + " " + wd : wd;
        if (curLine && ctx.measureText(cand).width > maxW) { lines.push(curLine); curLine = wd; }
        else curLine = cand;
        if (lines.length >= 3) break;
      }
      if (curLine && lines.length < 3) lines.push(curLine);
      const lh = 13;
      const startY = r.top + r.height / 2 - ((lines.length - 1) * lh) / 2;
      lines.forEach((ln, i) => ctx.fillText(ln, r.left + r.width / 2, startY + i * lh));
    }
    ctx.restore();
  }

  function paintImage(el: HTMLImageElement, r: DOMRect, alpha: number): void {
    if (r.width < 1 || r.height < 1) return;
    let canDraw = false;
    try {
      if (el.complete && el.naturalWidth > 0) {
        const src = el.currentSrc || el.src || "";
        if (src.startsWith("data:") || src.startsWith("blob:")) canDraw = true;
        else {
          const u = new URL(src, location.href);
          if (u.origin === location.origin) canDraw = true;
        }
      }
    } catch { canDraw = false; }
    if (canDraw) {
      try {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.drawImage(el, r.left, r.top, r.width, r.height);
        ctx.restore();
        return;
      } catch { /* fall through to placeholder */ }
    }
    const alt = (el.getAttribute("alt") || "").trim();
    paintMediaPlaceholder(r, alpha, alt || "image");
  }

  function paintCanvasEl(el: HTMLCanvasElement, r: DOMRect, alpha: number): void {
    if (r.width < 1 || r.height < 1) return;
    // Only draw canvases that are readable (not tainted) so our canvas stays clean.
    let readable = false;
    try {
      if (el.width > 0 && el.height > 0) {
        const t = el.toDataURL("image/png");
        readable = typeof t === "string" && t.length > 30;
      }
    } catch { readable = false; }
    if (readable) {
      try {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.drawImage(el, r.left, r.top, r.width, r.height);
        ctx.restore();
        return;
      } catch { /* fall through */ }
    }
    paintMediaPlaceholder(r, alpha, "canvas");
  }

  function paintFormControl(el: Element, cs: CSSStyleDeclaration, r: DOMRect, alpha: number): void {
    const tag = el.tagName;
    let value = "";
    let isPlaceholder = false;
    let isPassword = false;
    try {
      if (tag === "SELECT") {
        const sel = el as HTMLSelectElement;
        const opt = sel.selectedOptions && sel.selectedOptions.length ? sel.selectedOptions[0] : null;
        value = opt ? String(opt.textContent || opt.label || "") : "";
      } else if (tag === "TEXTAREA") {
        const ta = el as HTMLTextAreaElement;
        value = ta.value || "";
        if (!value) { value = ta.getAttribute("placeholder") || ""; isPlaceholder = !!value; }
      } else {
        const inp = el as HTMLInputElement;
        const t = String(inp.type || "text").toLowerCase();
        if (t === "checkbox" || t === "radio") {
          if (inp.checked) {
            ctx.save();
            ctx.globalAlpha = alpha;
            const acc = cs.accentColor && colorAlpha(cs.accentColor) > 0 ? String(cs.accentColor) : "#3f7cf0";
            ctx.fillStyle = acc;
            const s = Math.min(r.width, r.height) * 0.5;
            const cx = r.left + parseFloat(cs.paddingLeft) + (parseFloat(cs.borderLeftWidth) || 0) + s / 2;
            const cy = r.top + r.height / 2;
            ctx.beginPath();
            if (t === "radio") ctx.arc(cx, cy, Math.max(2, s / 2), 0, Math.PI * 2);
            else { const q = Math.max(2, Math.min(parseFloat(cs.width) || 14, parseFloat(cs.height) || 14)); ctx.rect(r.left + 1, r.top + (r.height - q) / 2, q - 2, q - 2); }
            ctx.fill();
            ctx.restore();
          }
          return;
        }
        if (t === "range" || t === "color" || t === "file" || t === "image" || t === "hidden") return;
        value = inp.value || "";
        if (t === "password" && value) isPassword = true;
        if (!value) { value = inp.getAttribute("placeholder") || ""; isPlaceholder = !!value; }
      }
    } catch { return; }
    if (!value) return;
    ctx.save();
    ctx.globalAlpha = alpha * (isPlaceholder ? 0.55 : 1);
    const fs = parseFloat(cs.fontSize) || 14;
    const fstyle = cs.fontStyle === "italic" || cs.fontStyle === "oblique" ? "italic" : "normal";
    ctx.font = fstyle + " " + (cs.fontWeight || "400") + " " + fs.toFixed(1) + "px " + (cs.fontFamily || "sans-serif");
    ctx.fillStyle = String(cs.color || "#000");
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    const padL = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.borderLeftWidth) || 0) + 2;
    const txt = isPassword ? "\u2022".repeat(Math.min(value.length, 24)) : value.replace(/\s+/g, " ");
    ctx.beginPath();
    ctx.rect(r.left + 1, r.top + 1, Math.max(1, r.width - 2), Math.max(1, r.height - 2));
    ctx.clip();
    ctx.fillText(txt, r.left + padL, r.top + r.height / 2);
    ctx.restore();
  }

  function paintTextNode(node: Text, alpha: number): void {
    if (textBudget <= 0) return;
    const raw = node.nodeValue || "";
    if (!raw || !raw.trim()) return;
    const parent = node.parentElement;
    if (!parent) return;
    let cs: CSSStyleDeclaration;
    try { cs = getComputedStyle(parent); } catch { return; }
    if (!cs || cs.display === "none" || cs.visibility === "hidden") return;
    let rects: DOMRectList;
    try {
      const range = document.createRange();
      range.selectNodeContents(node);
      rects = range.getClientRects();
    } catch { return; }
    if (!rects || !rects.length) return;
    const lines: Array<{ l: number; t: number; w: number; h: number }> = [];
    for (let i = 0; i < rects.length; i++) {
      const rr = rects[i];
      if (rr.width < 1 || rr.height < 1) continue;
      if (!hits(rr)) continue;
      lines.push({ l: rr.left, t: rr.top, w: rr.width, h: rr.height });
    }
    if (!lines.length) return;
    lines.sort((a, b) => (Math.abs(a.t - b.t) > 2 ? a.t - b.t : a.l - b.l));
    let text = raw.replace(/\s+/g, " ").trim();
    if (!text) return;
    const tt = cs.textTransform || "none";
    if (tt === "uppercase") text = text.toUpperCase();
    else if (tt === "lowercase") text = text.toLowerCase();
    else if (tt === "capitalize") text = text.replace(/(^|[\s(])(\w)/g, (_m, a, b) => a + String(b).toUpperCase());
    if (colorAlpha(cs.color) <= 0) return;
    const fs = parseFloat(cs.fontSize) || 14;
    if (fs <= 0) return;
    const fstyle = cs.fontStyle === "italic" || cs.fontStyle === "oblique" ? "italic" : "normal";
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = fstyle + " " + (cs.fontWeight || "400") + " " + fs.toFixed(1) + "px " + (cs.fontFamily || "sans-serif");
    ctx.fillStyle = String(cs.color || "#000");
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    if (lines.length === 1) {
      const ln = lines[0];
      ctx.save();
      ctx.beginPath();
      ctx.rect(ln.l - 1, ln.t - 2, ln.w + 6, ln.h + 4);
      ctx.clip();
      ctx.fillText(text, ln.l, ln.t + ln.h / 2);
      ctx.restore();
      textBudget -= text.length;
    } else {
      const words = text.split(" ");
      let wi = 0;
      for (let li = 0; li < lines.length && wi < words.length; li++) {
        const ln = lines[li];
        let lineText = "";
        while (wi < words.length) {
          const cand = lineText ? lineText + " " + words[wi] : words[wi];
          let cw = 0;
          try { cw = ctx.measureText(cand).width; } catch { cw = 0; }
          if (lineText && cw > ln.w + 1) break;
          lineText = cand;
          wi++;
          if (cw > ln.w + 1) break;
        }
        if (!lineText) break;
        ctx.save();
        ctx.beginPath();
        ctx.rect(ln.l - 1, ln.t - 2, ln.w + 6, ln.h + 4);
        ctx.clip();
        ctx.fillText(lineText, ln.l, ln.t + ln.h / 2);
        ctx.restore();
        textBudget -= lineText.length;
        if (textBudget <= 0) break;
      }
    }
    ctx.restore();
  }

  function walk(node: Node, alpha: number, depth: number): void {
    if (visited++ > NODE_BUDGET || now() - t0 > TIME_BUDGET_MS) return;
    if (depth > 70) return;
    const nt = node.nodeType;
    if (nt === 3) { paintTextNode(node as Text, alpha); return; }
    if (nt !== 1) return;
    const el = node as Element;
    if (el.id === hostId) return;
    const tag = el.tagName;
    if (SKIP_TAGS.has(tag)) return;
    let cs: CSSStyleDeclaration;
    try { cs = getComputedStyle(el); } catch { return; }
    if (!cs || cs.display === "none") return;
    const op = parseFloat(cs.opacity || "1");
    const a = alpha * (isFinite(op) ? Math.max(0, Math.min(1, op)) : 1);
    if (a < 0.02) return;
    const visible = cs.visibility !== "hidden" && cs.visibility !== "collapse";
    let r: DOMRect;
    try { r = el.getBoundingClientRect(); } catch { r = { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 } as any; }
    const hasBox = visible && r.width > 0.5 && r.height > 0.5;
    if (hasBox && hits(r)) {
      paintBox(cs, r, a);
      if (tag === "IMG") { paintImage(el as HTMLImageElement, r, a); return; }
      if (tag === "CANVAS") { paintCanvasEl(el as HTMLCanvasElement, r, a); return; }
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") { paintFormControl(el, cs, r, a); return; }
      if (tag === "VIDEO") {
        const v = el as HTMLVideoElement;
        paintMediaPlaceholder(r, a, v.getAttribute("aria-label") || v.getAttribute("title") || "video");
      }
    } else if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
      return;
    }
    // Descend. Prefer open shadow roots (unless they project light DOM via <slot>).
    let shadow: ShadowRoot | null = null;
    try { shadow = (el as any).shadowRoot || null; } catch { shadow = null; }
    if (shadow && !shadow.querySelector("slot")) {
      const sk = shadow.childNodes;
      for (let i = 0; i < sk.length; i++) walk(sk[i], a, depth + 1);
      return;
    }
    const kids = el.childNodes;
    for (let i = 0; i < kids.length; i++) walk(kids[i], a, depth + 1);
  }

  const root = document.body || document.documentElement;
  if (root) walk(root, 1, 0);

  let url = "";
  try { url = canvas.toDataURL("image/png"); } catch { url = ""; }
  if (!url || url.length > 1_600_000) {
    try {
      const j = canvas.toDataURL("image/jpeg", 0.85);
      if (j && j.length > 30) url = j;
    } catch { /* keep png result */ }
  }
  if (!url) throw new Error("Snapshot encoding failed");
  return url;
}
