import { converter, formatHex, wcagContrast } from "https://esm.sh/culori@4.0.1";

const toRgb = converter("rgb");
const toOkhsl = converter("okhsl");
const toXyz = converter("xyz65");

// ─── Contrast-targeted lightness (Strom's "very correct" mode) ──
// Convert an sRGB color to its CIE XYZ D65 Y (luminance, 0-1).
function getYb(hex) {
  try {
    const xyz = toXyz(hex);
    if (!xyz || typeof xyz.y !== "number") return 1.0;
    return Math.min(Math.max(xyz.y, 0), 1);
  } catch {
    return 1.0;
  }
}

// Derive OKHsl L for a swatch at scale position x (0–1) against background Y.
// Target contrast ratio: r(x) = e^(3.04x). At x=0.5, r ≈ 4.57:1 (WCAG AA).
//
// We construct a D65 neutral gray with the target Y luminance, then convert
// to OKHsl. This avoids the article's toe-on-CIELAB chain which double-applies
// perceptual correction and over-shoots the contrast target by ~30%.
function deriveOkhslL(Yb, x) {
  const r = Math.exp(3.04 * x);
  let Yf = Yb > 0.18 ? (Yb + 0.05) / r - 0.05 : r * (Yb + 0.05) - 0.05;
  Yf = Math.min(Math.max(Yf, 0), 1);
  const xyz = { mode: "xyz65", x: Yf * 0.95047, y: Yf, z: Yf * 1.08883 };
  const okhsl = toOkhsl(xyz);
  return Math.min(Math.max(okhsl?.l ?? 0, 0), 1);
}

const DEFAULT_FAMILIES = [
  { id: "neutral", name: "neutral", baseHue: 250, sMin: 0, sMax: 20,  isNeutral: true  },
  { id: "blue",    name: "blue",    baseHue: 250, sMin: 0, sMax: 100, isNeutral: false },
  { id: "green",   name: "green",   baseHue: 145, sMin: 0, sMax: 100, isNeutral: false },
  { id: "red",     name: "red",     baseHue: 20,  sMin: 0, sMax: 100, isNeutral: false },
  { id: "yellow",  name: "yellow",  baseHue: 70,  sMin: 0, sMax: 100, isNeutral: false },
];

const state = {
  // "linear-light" · L = 1 − n   |   "linear-dark" · L = n   |   "contrast" · L derived from Yb + WCAG curve
  lightnessMethod: "linear-light",
  backgroundColor: "#ffffff",
  hueShift: 5,
  scaleSteps: [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100],
  families: DEFAULT_FAMILIES.map((f) => ({ ...f })),
};

// ─── Color generation ─────────────────────────────────────
function clamp(v, min, max) { return Math.min(Math.max(v, min), max); }

function generateOkhsl({ baseHue, sMin, sMax, hueShift, lightnessMethod, Yb, n }) {
  const h = baseHue + hueShift * (1 - n);
  const sRange = (sMax - sMin) / 100;
  const s = -4 * sRange * n * n + 4 * sRange * n + sMin / 100;
  let l;
  if (lightnessMethod === "contrast") {
    l = deriveOkhslL(Yb ?? 1.0, n);
  } else if (lightnessMethod === "linear-dark") {
    l = n;
  } else {
    l = 1 - n;
  }
  return {
    mode: "okhsl",
    h: ((h % 360) + 360) % 360,
    s: clamp(s, 0, 1),
    l: clamp(l, 0, 1),
  };
}

function generateColor(opts) {
  const okhsl = generateOkhsl(opts);
  const rgb = toRgb(okhsl);
  if (!rgb) return { hex: "#000000", okhsl };
  return { hex: formatHex(rgb), okhsl };
}

function generatePalette(family, settings) {
  const Yb = settings.lightnessMethod === "contrast" ? getYb(settings.backgroundColor) : null;
  return settings.scaleSteps.map((step) => {
    const n = step / 100;
    const hueShift = family.isNeutral ? 0 : settings.hueShift;
    const { hex, okhsl } = generateColor({
      baseHue: family.baseHue,
      sMin: family.sMin,
      sMax: family.sMax,
      hueShift,
      lightnessMethod: settings.lightnessMethod,
      Yb,
      n,
    });
    return { step, hex, okhsl };
  });
}

// ─── Contrast utilities ───────────────────────────────────
function pickReadableText(hex) {
  const onWhite = wcagContrast(hex, "#ffffff") ?? 1;
  const onBlack = wcagContrast(hex, "#000000") ?? 1;
  return onBlack > onWhite ? "#000000" : "#ffffff";
}

function contrastBadge(hex) {
  const onWhite = wcagContrast(hex, "#ffffff") ?? 1;
  const onBlack = wcagContrast(hex, "#000000") ?? 1;
  const best = Math.max(onWhite, onBlack);
  if (best >= 7) return { label: "AAA", ratio: best };
  if (best >= 4.5) return { label: "AA", ratio: best };
  if (best >= 3) return { label: "AA·LG", ratio: best };
  return null;
}

// ─── Render: header (scale steps) ─────────────────────────
function renderHeaderSteps() {
  const el = document.getElementById("paletteHeaderSteps");
  el.style.gridTemplateColumns = `repeat(${state.scaleSteps.length}, minmax(0, 1fr))`;
  el.innerHTML = state.scaleSteps
    .map((s) => `<div class="palette-header-step">${s}</div>`)
    .join("");
}

// ─── Render: family cards ─────────────────────────────────
function renderFamilies() {
  const list = document.getElementById("familyList");
  list.innerHTML = "";
  state.families.forEach((family, idx) => {
    const previewHex = generateColor({
      baseHue: family.baseHue,
      sMin: family.sMin,
      sMax: family.sMax,
      hueShift: family.isNeutral ? 0 : state.hueShift,
      lightnessMethod: state.lightnessMethod,
      Yb: state.lightnessMethod === "contrast" ? getYb(state.backgroundColor) : null,
      n: 0.5,
    }).hex;

    const card = document.createElement("div");
    card.className = "family-card family-grid";
    card.innerHTML = `
      <span class="family-card-swatch" style="background: ${previewHex};"></span>
      <input class="family-card-name" data-key="name" value="${escapeAttr(family.name)}" aria-label="Family name" />
      <input class="family-card-num" type="number" data-key="baseHue" value="${family.baseHue}" min="0" max="360" step="1" aria-label="Hue" />
      <input class="family-card-num" type="number" data-key="sMin"    value="${family.sMin}"    min="0" max="100" step="1" aria-label="Saturation min" />
      <input class="family-card-num" type="number" data-key="sMax"    value="${family.sMax}"    min="0" max="100" step="1" aria-label="Saturation max" />
      <button type="button" class="family-toggle ${family.isNeutral ? "active" : ""}" data-key="isNeutral" aria-pressed="${family.isNeutral}" title="Neutral (no hue shift)">N</button>
      <button type="button" class="family-remove" data-action="remove" aria-label="Remove family" title="Remove">×</button>
    `;
    card.querySelectorAll("input[data-key]").forEach((input) => {
      input.addEventListener("input", (e) => {
        const key = e.target.dataset.key;
        let value = e.target.value;
        if (e.target.type === "number") value = Number(value);
        state.families[idx][key] = value;
        renderFamilyPreview(idx);
        renderPalette();
      });
    });
    const neutralToggle = card.querySelector("[data-key='isNeutral']");
    neutralToggle.addEventListener("click", () => {
      state.families[idx].isNeutral = !state.families[idx].isNeutral;
      neutralToggle.classList.toggle("active", state.families[idx].isNeutral);
      neutralToggle.setAttribute("aria-pressed", String(state.families[idx].isNeutral));
      renderFamilyPreview(idx);
      renderPalette();
    });
    card.querySelector("[data-action='remove']").addEventListener("click", () => {
      state.families.splice(idx, 1);
      renderFamilies();
      renderPalette();
    });
    list.appendChild(card);
  });
}

function renderFamilyPreview(idx) {
  const family = state.families[idx];
  const cards = document.querySelectorAll(".family-card");
  const card = cards[idx];
  if (!card) return;
  const swatch = card.querySelector(".family-card-swatch");
  const previewHex = generateColor({
    baseHue: family.baseHue,
    sMin: family.sMin,
    sMax: family.sMax,
    hueShift: family.isNeutral ? 0 : state.hueShift,
    lightnessMode: state.lightnessMode,
    n: 0.5,
  }).hex;
  swatch.style.background = previewHex;
}

// ─── Render: palette rows ─────────────────────────────────
function renderPalette() {
  renderHeaderSteps();
  const rows = document.getElementById("paletteRows");
  rows.innerHTML = "";
  const stepCount = state.scaleSteps.length;

  state.families.forEach((family) => {
    const palette = generatePalette(family, state);
    const row = document.createElement("div");
    row.className = "palette-row";
    row.innerHTML = `
      <div class="palette-row-label">
        <div class="palette-row-label-name">${escapeAttr(family.name)}</div>
        <div class="palette-row-label-meta">
          <span>h ${family.baseHue}°</span>
          <span>s ${family.sMin}–${family.sMax}%</span>
        </div>
      </div>
      <div class="palette-row-swatches" style="grid-template-columns: repeat(${stepCount}, minmax(0, 1fr));"></div>
    `;
    const swatches = row.querySelector(".palette-row-swatches");
    palette.forEach(({ step, hex, okhsl }) => {
      const text = pickReadableText(hex);
      const badge = contrastBadge(hex);
      const okhslStr = formatOkhsl(okhsl);

      const sw = document.createElement("button");
      sw.className = "swatch";
      sw.style.background = hex;
      sw.style.color = text;
      sw.setAttribute("aria-label", `${family.name} ${step} — ${hex}, click to copy`);
      sw.title = `${family.name}.${step}\n${hex}\n${okhslStr}${badge ? `\nBest contrast ${badge.ratio.toFixed(2)}:1 (${badge.label})` : ""}`;
      sw.innerHTML = `
        <div class="swatch-top">
          <span class="swatch-step">${step}</span>
          ${badge ? `<span class="swatch-badges"><span class="swatch-badge">${badge.label}</span></span>` : ""}
        </div>
        <div class="swatch-bottom">
          <span class="swatch-hex">${hex}</span>
          <span class="swatch-okhsl">${okhslStr}</span>
        </div>
      `;
      sw.addEventListener("click", () => copyToClipboard(hex, `Copied ${hex}`));
      swatches.appendChild(sw);
    });
    rows.appendChild(row);
  });
}

function formatOkhsl(c) {
  if (!c) return "";
  const h = Math.round(c.h ?? 0);
  const s = Math.round((c.s ?? 0) * 100);
  const l = Math.round((c.l ?? 0) * 100);
  return `${h} ${s} ${l}`;
}

function escapeAttr(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]);
}

// ─── Clipboard / toast ────────────────────────────────────
function copyToClipboard(text, message = "Copied") {
  navigator.clipboard.writeText(text).then(() => showToast(message));
}

let toastTimer;
function showToast(message) {
  let t = document.querySelector(".toast");
  if (!t) {
    t = document.createElement("div");
    t.className = "toast";
    t.setAttribute("role", "status");
    t.setAttribute("aria-live", "polite");
    document.body.appendChild(t);
  }
  t.textContent = message;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 1600);
}

// ─── Exports ──────────────────────────────────────────────
function buildPaletteData() {
  const data = {};
  state.families.forEach((family) => {
    data[family.name] = generatePalette(family, state);
  });
  return data;
}

function exportTokensStudio() {
  const data = buildPaletteData();
  const out = { global: { color: {} } };
  for (const [name, swatches] of Object.entries(data)) {
    out.global.color[name] = {};
    for (const { step, hex } of swatches) {
      out.global.color[name][String(step)] = { value: hex, type: "color" };
    }
  }
  return JSON.stringify(out, null, 2);
}

function exportCss() {
  const data = buildPaletteData();
  const lines = [":root {"];
  for (const [name, swatches] of Object.entries(data)) {
    for (const { step, hex } of swatches) {
      lines.push(`  --color-${name}-${step}: ${hex};`);
    }
  }
  lines.push("}");
  return lines.join("\n");
}

function exportJson() {
  const data = buildPaletteData();
  const out = {};
  for (const [name, swatches] of Object.entries(data)) {
    out[name] = {};
    for (const { step, hex } of swatches) out[name][step] = hex;
  }
  return JSON.stringify(out, null, 2);
}

const EXPORTERS = {
  "tokens-studio": { fn: exportTokensStudio, filename: "tokens.json", mime: "application/json" },
  "css":           { fn: exportCss,           filename: "palette.css", mime: "text/css" },
  "json":          { fn: exportJson,          filename: "palette.json", mime: "application/json" },
};

let activeExportFormat = "tokens-studio";

function refreshExportOutput() {
  document.getElementById("exportOutput").textContent = EXPORTERS[activeExportFormat].fn();
}

function downloadExport() {
  const { fn, filename, mime } = EXPORTERS[activeExportFormat];
  const blob = new Blob([fn()], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

// ─── Wiring ───────────────────────────────────────────────
function wireGlobalControls() {
  const methodEl = document.getElementById("lightnessMethod");
  const bgField = document.getElementById("backgroundField");
  const bgColor = document.getElementById("bgColor");
  const bgHex = document.getElementById("bgHex");

  const syncBackgroundFieldVisibility = () => {
    bgField.hidden = state.lightnessMethod !== "contrast";
  };

  methodEl.addEventListener("change", (e) => {
    state.lightnessMethod = e.target.value;
    syncBackgroundFieldVisibility();
    renderFamilies();
    renderPalette();
  });

  bgColor.addEventListener("input", (e) => {
    state.backgroundColor = e.target.value;
    bgHex.value = e.target.value;
    renderFamilies();
    renderPalette();
  });

  bgHex.addEventListener("change", (e) => {
    const v = e.target.value.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(v)) {
      state.backgroundColor = v.toLowerCase();
      bgColor.value = state.backgroundColor;
      renderFamilies();
      renderPalette();
    } else {
      e.target.value = state.backgroundColor; // revert
    }
  });

  syncBackgroundFieldVisibility();

  document.getElementById("hueShift").addEventListener("input", (e) => {
    state.hueShift = Number(e.target.value) || 0;
    renderPalette();
  });
  document.getElementById("scaleSteps").addEventListener("change", (e) => {
    const parsed = e.target.value
      .split(",")
      .map((v) => Number(v.trim()))
      .filter((v) => !Number.isNaN(v));
    if (parsed.length > 0) {
      state.scaleSteps = parsed;
      renderPalette();
    }
  });
  document.getElementById("addFamily").addEventListener("click", () => {
    const id = `family-${Date.now()}`;
    state.families.push({ id, name: "new", baseHue: 200, sMin: 0, sMax: 100, isNeutral: false });
    renderFamilies();
    renderPalette();
  });
}

function wireExport() {
  const dialog = document.getElementById("exportDialog");
  document.getElementById("exportBtn").addEventListener("click", () => {
    refreshExportOutput();
    dialog.showModal();
  });
  document.getElementById("closeExport").addEventListener("click", () => dialog.close());
  document.querySelectorAll(".tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      activeExportFormat = btn.dataset.format;
      refreshExportOutput();
    });
  });
  document.getElementById("copyExport").addEventListener("click", () => {
    copyToClipboard(EXPORTERS[activeExportFormat].fn(), "Copied to clipboard");
  });
  document.getElementById("downloadExport").addEventListener("click", downloadExport);
}

// ─── Tooltips (position: fixed, escape sidebar clipping) ──
function wireTooltips() {
  document.querySelectorAll(".info-btn[data-tooltip]").forEach((btn) => {
    const tip = document.getElementById(btn.dataset.tooltip);
    if (!tip) return;
    btn.setAttribute("aria-describedby", tip.id);

    const position = () => {
      const r = btn.getBoundingClientRect();
      const tipW = tip.offsetWidth || 280;
      const margin = 8;
      let left = r.left - 10;
      if (left + tipW + margin > window.innerWidth) {
        left = Math.max(margin, window.innerWidth - tipW - margin);
      }
      const top = r.bottom + 6;
      tip.style.left = `${left}px`;
      tip.style.top = `${top}px`;
    };

    const show = () => { position(); tip.classList.add("visible"); };
    const hide = () => tip.classList.remove("visible");

    btn.addEventListener("mouseenter", show);
    btn.addEventListener("mouseleave", hide);
    btn.addEventListener("focus", show);
    btn.addEventListener("blur", hide);
    btn.addEventListener("keydown", (e) => { if (e.key === "Escape") hide(); });
    // Let users hover the tooltip itself without it disappearing
    tip.addEventListener("mouseenter", () => tip.classList.add("visible"));
    tip.addEventListener("mouseleave", hide);
    window.addEventListener("scroll", () => { if (tip.classList.contains("visible")) position(); }, true);
    window.addEventListener("resize", () => { if (tip.classList.contains("visible")) position(); });
  });
}

function init() {
  wireGlobalControls();
  wireExport();
  wireTooltips();
  renderFamilies();
  renderPalette();
}

init();
