// SPDX-License-Identifier: GPL-3.0-or-later
// TeXbird — Copyright (C) 2026 Franck (flomine)
"use strict";

const $ = (id) => document.getElementById(id);
let mjReady = false;
let previewTimer = null;
let previewGeneration = 0;
let editingEquation = false;
let macroCheckTimer = null;
let customMacros = "";
let macroState = { profiles: [], active: "" };
let recentEquations = [];
let userTemplates = [];

function message(key, ...substitutions) {
  return messenger.i18n.getMessage(key, substitutions.map(String));
}

function localize() {
  document.documentElement.lang = messenger.i18n.getUILanguage() || "en";
  for (const el of document.querySelectorAll("[data-i18n]")) {
    el.textContent = message(el.dataset.i18n);
  }
  for (const el of document.querySelectorAll("[data-i18n-aria-label]")) {
    el.setAttribute("aria-label", message(el.dataset.i18nAriaLabel));
  }
  for (const el of document.querySelectorAll("[data-i18n-label]")) {
    el.setAttribute("label", message(el.dataset.i18nLabel));
  }
  for (const el of document.querySelectorAll("[data-i18n-title]")) {
    el.setAttribute("title", message(el.dataset.i18nTitle));
  }
  $("version").textContent = message(
    "versionLabel",
    messenger.runtime.getManifest().version
  );
  for (const swatch of document.querySelectorAll(".color-swatch")) {
    swatch.setAttribute("aria-label", message("colorSwatch", swatch.dataset.color));
  }
}

function opts() {
  return {
    latex: $("src").value,
    display: document.querySelector('input[name="mode"]:checked').value === "display",
    color: $("color").value.trim(),
    sizePx: parseInt($("size").value, 10) || 16,
    scale: parseInt($("scale").value, 10) || 3,
  };
}

// Insertion et export ne sont possibles qu'avec un aperçu rendu.
function setRenderReady(ready) {
  for (const id of ["insert", "export-png", "export-svg"]) $(id).disabled = !ready;
}

function setStatus(msg, kind) {
  const el = $("status");
  el.textContent = msg || "";
  el.className = "status" + (kind === "info" ? " info" : "");
}

function updateColorSwatches() {
  const selectedColor = $("color").value.trim().toLowerCase();
  for (const swatch of document.querySelectorAll(".color-swatch")) {
    swatch.setAttribute(
      "aria-pressed",
      String(swatch.dataset.color.toLowerCase() === selectedColor)
    );
  }
}

async function ensureMathJax() {
  if (mjReady) return;
  await MathJax.startup.promise;
  mjReady = true;
}

// --- Réglages par défaut, équations récentes et modèles --------------------

function setMode(display) {
  const value = display ? "display" : "inline";
  document.querySelector(`input[name="mode"][value="${value}"]`).checked = true;
}

function applyDefaults(defaults) {
  setMode(defaults.mode === "display");
  $("color").value = defaults.color;
  $("size").value = defaults.size;
  $("scale").value = String(defaults.scale);
  updateColorSwatches();
}

function fillOptions(parent, values) {
  parent.replaceChildren(
    ...values.map((latex, i) => {
      const option = document.createElement("option");
      option.value = String(i);
      option.textContent = texbirdLabel(latex);
      option.title = latex;
      return option;
    })
  );
}

function renderRecent() {
  const select = $("recent");
  const placeholder = select.options[0];
  fillOptions(select, recentEquations.map((e) => e.latex));
  select.prepend(placeholder);
  select.value = "";
  select.disabled = recentEquations.length === 0;
}

function renderTemplates() {
  fillOptions($("user-templates"), userTemplates);
  $("user-templates").hidden = userTemplates.length === 0;
  fillOptions($("builtin-templates"), TEXBIRD_BUILTIN_TEMPLATES);
  $("templates").value = "";
}

async function loadSettings() {
  try {
    const settings = await loadTexbirdSettings();
    applyDefaults(settings.defaults);
    recentEquations = settings.recent;
    userTemplates = settings.templates;
  } catch (e) {
    console.error("TeXbird : lecture des réglages impossible", e);
  }
  renderRecent();
  renderTemplates();
}

function useRecent() {
  const entry = recentEquations[Number($("recent").value)];
  $("recent").value = "";
  if (!entry) return;
  $("src").value = entry.latex;
  setMode(entry.display);
  $("src").focus();
  updatePreview();
}

// Insère le modèle au curseur et place le curseur dans le premier « {} » vide.
function useTemplate() {
  const select = $("templates");
  const option = select.selectedOptions[0];
  select.value = "";
  if (!option?.value) return;
  const group = option.parentElement.id === "user-templates" ? userTemplates : TEXBIRD_BUILTIN_TEMPLATES;
  const snippet = group[Number(option.value)];
  if (!snippet) return;

  const src = $("src");
  const start = src.selectionStart;
  src.setRangeText(snippet, start, src.selectionEnd, "end");
  const hole = snippet.indexOf("{}");
  if (hole >= 0) src.setSelectionRange(start + hole + 1, start + hole + 1);
  src.focus();
  updatePreview();
}

async function saveTemplate() {
  const latex = $("src").value.trim();
  if (!latex) return;
  if (userTemplates.includes(latex) || TEXBIRD_BUILTIN_TEMPLATES.includes(latex)) {
    setStatus(message("templateExists"), "info");
    return;
  }
  const updated = [...userTemplates, latex];
  try {
    await messenger.storage.local.set({ templates: updated });
    userTemplates = updated;
    renderTemplates();
    setStatus(message("templateSaved"), "info");
  } catch (e) {
    setStatus(message("templateSaveFailed", e));
  }
}

async function rememberEquation(latex, display) {
  const updated = [
    { latex, display },
    ...recentEquations.filter((e) => e.latex !== latex),
  ].slice(0, TEXBIRD_MAX_RECENT);
  try {
    await messenger.storage.local.set({ recentEquations: updated });
  } catch (e) {
    console.error("TeXbird : historique non enregistré", e);
  }
}

// --- Profils de macros ------------------------------------------------------

function renderProfiles() {
  $("macro-profile").replaceChildren(
    ...macroState.profiles.map((p) => {
      const option = document.createElement("option");
      option.value = p.name;
      option.textContent = p.name;
      return option;
    })
  );
  $("macro-profile").value = macroState.active;
}

async function loadCustomMacros() {
  try {
    macroState = await loadMacroProfiles();
  } catch (e) {
    setMacroStatus(message("macroSaveFailed", e), true);
    return;
  }
  customMacros = activeDefinitions(macroState);
  $("macro-definitions").value = customMacros;
  renderProfiles();
}

function setMacroStatus(msg, isError = false) {
  const el = $("macro-status");
  el.textContent = msg || "";
  el.classList.toggle("error", isError);
}

// Refuse de changer de profil tant que les définitions affichées n'ont pas été
// enregistrées, pour ne pas les perdre.
async function switchProfile() {
  const profile = macroState.profiles.find((p) => p.name === $("macro-profile").value);
  if (!profile) return;
  if ($("macro-definitions").value.trim() !== activeDefinitions(macroState)) {
    $("macro-profile").value = macroState.active;
    setMacroStatus(message("macroUnsavedChanges"), true);
    return;
  }
  try {
    await saveMacroProfiles(macroState.profiles, profile.name);
  } catch (e) {
    $("macro-profile").value = macroState.active;
    setMacroStatus(message("macroSaveFailed", e), true);
    return;
  }
  macroState.active = profile.name;
  $("macro-definitions").value = profile.definitions;
  setMacroStatus("");
  customMacros = profile.definitions;
  if (mjReady && customMacros && !reportMacroErrors(customMacros)) customMacros = "";
  else $("macro-definitions").setAttribute("aria-invalid", "false");
  updatePreview();
}

async function saveCustomMacros() {
  const definitions = $("macro-definitions").value;
  try {
    await ensureMathJax();
  } catch (e) {
    setMacroStatus(message("macroSaveFailed", e), true);
    return;
  }
  if (!reportMacroErrors(definitions)) return;
  const updatedMacros = definitions.trim();
  const profiles = macroState.profiles.map((p) =>
    p.name === macroState.active ? { ...p, definitions: updatedMacros } : p
  );
  try {
    await saveMacroProfiles(profiles, macroState.active);
    macroState.profiles = profiles;
    customMacros = updatedMacros;
    await updatePreview();
    setMacroStatus(message("macrosSaved"));
  } catch (e) {
    setMacroStatus(message("macroSaveFailed", e), true);
  }
}

// Affiche l'éventuelle erreur et renvoie true si les définitions sont valides.
function reportMacroErrors(text) {
  const invalid = validateMacros(text);
  $("macro-definitions").setAttribute("aria-invalid", String(Boolean(invalid)));
  if (invalid) setMacroStatus(message("macroInvalid", invalid.line, invalid.error), true);
  return !invalid;
}

function scheduleMacroCheck() {
  clearTimeout(macroCheckTimer);
  macroCheckTimer = setTimeout(() => {
    if (mjReady && reportMacroErrors($("macro-definitions").value)) setMacroStatus("");
  }, 300);
}

function applySvgColor(svg, color) {
  const elements = [svg, ...svg.querySelectorAll("*")];
  for (const element of elements) {
    for (const attribute of ["fill", "stroke", "style"]) {
      const value = element.getAttribute(attribute);
      if (value?.includes("currentColor")) {
        element.setAttribute(attribute, value.replace(/currentColor/g, color));
      }
    }
  }
}

// --- Aperçu ---------------------------------------------------------------

async function updatePreview() {
  clearTimeout(previewTimer);
  // Un rendu plus récent a pu démarrer pendant l'attente de MathJax.
  const generation = ++previewGeneration;
  const { latex, display, color, sizePx } = opts();
  const prev = $("preview");
  prev.textContent = "";
  setStatus("");
  setRenderReady(false);
  if (!/^#[0-9a-f]{6}$/i.test(color)) {
    setStatus(message("invalidColor"));
    return;
  }
  if (!latex.trim()) return;

  try {
    await ensureMathJax();
  } catch (e) {
    setStatus(message("mathjaxStartError", e));
    return;
  }
  if (generation !== previewGeneration) return;

  let container;
  try {
    clearDefinedMacros();
    if (customMacros) MathJax.tex2mml(customMacros);
    MathJax.texReset();
    container = MathJax.tex2svg(latex, { display });
  } catch (e) {
    setStatus(message("renderError", e));
    return;
  }
  container.style.fontSize = sizePx + "px";
  container.style.color = color;
  prev.appendChild(container);

  const svg = container.querySelector("svg");
  if (!svg) {
    setStatus(message("noPreview"));
    return;
  }
  applySvgColor(svg, color);
  // MathJax rend les erreurs de syntaxe en rouge dans le SVG ; on laisse
  // l'utilisateur les voir, mais on prévient et on autorise quand même l'insertion.
  if (svg.querySelector('[data-mml-node="merror"]')) {
    setStatus(message("syntaxWarning"), "info");
  }
  setRenderReady(true);
}

function schedulePreview() {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(updatePreview, 220);
}

// --- Rasterisation SVG -> PNG --------------------------------------------

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(message("svgImageUnreadable")));
    img.src = src;
  });
}

// SVG autonome : dimensions en px et couleur écrite en dur (une image SVG
// n'hérite pas du currentColor de son ancien conteneur HTML).
function standaloneSvg(svg, color, cssW, cssH, title) {
  const clone = svg.cloneNode(true);
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("width", cssW + "px");
  clone.setAttribute("height", cssH + "px");
  clone.style.color = color;
  clone.style.verticalAlign = "";
  applySvgColor(clone, color);
  if (title) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", "title");
    el.textContent = title;
    clone.prepend(el);
  }
  return new XMLSerializer().serializeToString(clone);
}

async function svgToPng(svg, color, scale, cssW, cssH) {
  const xml = standaloneSvg(svg, color, cssW, cssH);
  const blob = new Blob([xml], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImage(url);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(cssW * scale));
    canvas.height = Math.max(1, Math.round(cssH * scale));
    const ctx = canvas.getContext("2d");
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, cssW, cssH);
    return canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

function previewSize(svg) {
  const rect = svg.getBoundingClientRect();
  return {
    rect,
    cssW: Math.max(1, Math.round(rect.width)),
    cssH: Math.max(1, Math.round(rect.height)),
  };
}

// --- Export en fichier ----------------------------------------------------

async function exportEquation(format) {
  const svg = $("preview").querySelector("svg");
  if (!svg || $(`export-${format}`).disabled) return;
  const { latex, color, scale } = opts();
  const { cssW, cssH } = previewSize(svg);
  try {
    const url = format === "png"
      ? await svgToPng(svg, color, scale, cssW, cssH)
      : textToDataUrl(
        '<?xml version="1.0" encoding="UTF-8"?>\n' + standaloneSvg(svg, color, cssW, cssH, latex),
        "image/svg+xml"
      );
    // La boîte « Enregistrer sous » peut fermer le popup avant la réponse.
    const result = await texbirdSaveFile(url, `equation.${format}`);
    if (result.ok) setStatus(message("fileSaved"), "info");
  } catch (e) {
    setStatus(message("exportFailed", e.message || e));
  }
}

// --- Insertion dans la composition ---------------------------------------

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

async function getComposeTab() {
  const tabs = await messenger.tabs.query({ active: true, currentWindow: true });
  return tabs && tabs[0];
}

async function loadSelectedEquation() {
  const tab = await getComposeTab();
  if (!tab) return;

  try {
    const response = await messenger.tabs.sendMessage(tab.id, {
      type: "texbird-get-selected-equation",
    });
    if (response?.ok && typeof response.latex === "string") {
      editingEquation = true;
      $("src").value = response.latex;
      if (response.mode === "display" || response.mode === "inline") {
        setMode(response.mode === "display");
      }
      $("insert-hint").textContent = message("replaceHint");
      $("insert").textContent = message("replaceButton");
    }
  } catch (e) {
    // The compose script may be unavailable in an already-open window.
  }
}

async function insertIntoCompose(data) {
  const tab = await getComposeTab();
  if (!tab) return false;

  // 1) Voie principale : le compose script insère au curseur.
  try {
    const resp = await messenger.tabs.sendMessage(tab.id, {
      type: "texbird-insert",
      data,
      replaceSelected: editingEquation,
    });
    if (resp && resp.ok) return true;
  } catch (e) {
    // Pas de compose script (fenêtre ouverte avant l'installation) -> repli.
  }
  if (editingEquation) return false;

  // 2) Repli : on ajoute l'image en fin de corps via l'API compose.
  try {
    const details = await messenger.compose.getComposeDetails(tab.id);
    if (details.isPlainText) {
      setStatus(message("plainTextMessage"));
      return false;
    }
    const imgHtml =
      `<img src="${data.src}" alt="${escapeHtml(data.alt)}" ` +
      `data-latex="${escapeHtml(data.latex)}" data-texbird="1" ` +
      `data-mode="${data.mode}" ` +
      `width="${data.width}" height="${data.height}" style="vertical-align:middle">`;
    let body = details.body || "";
    if (/<\/body>/i.test(body)) {
      body = body.replace(/<\/body>/i, imgHtml + "</body>");
    } else {
      body += imgHtml;
    }
    await messenger.compose.setComposeDetails(tab.id, { body });
    return true;
  } catch (e) {
    console.error("TeXbird : insertion impossible", e);
    return false;
  }
}

// En ligne, MathJax pose la ligne de base avec vertical-align en ex (négatif =
// profondeur sous la ligne de base) ; on le convertit en px pour l'image.
function inlineVerticalAlign(svg, rect) {
  const offsetEx = parseFloat(svg.style.verticalAlign);
  const heightEx = parseFloat(svg.getAttribute("height"));
  if (!Number.isFinite(offsetEx) || !(heightEx > 0)) return "middle";
  return Math.round((offsetEx * rect.height) / heightEx) + "px";
}

async function doInsert() {
  if ($("insert").disabled) return;
  const { latex, display, color, scale } = opts();
  const svg = $("preview").querySelector("svg");
  if (!svg) return;

  const { rect, cssW, cssH } = previewSize(svg);

  $("insert").disabled = true;
  setStatus(message("generatingImage"), "info");

  let png;
  try {
    png = await svgToPng(svg, color, scale, cssW, cssH);
  } catch (e) {
    setStatus(message("generationFailure", e));
    $("insert").disabled = false;
    return;
  }

  const data = {
    src: png,
    width: cssW,
    height: cssH,
    alt: latex,
    latex,
    mode: display ? "display" : "inline",
    vAlign: display ? "middle" : inlineVerticalAlign(svg, rect),
  };

  const ok = await insertIntoCompose(data);
  if (ok) {
    await rememberEquation(latex, display);
    window.close();
  } else {
    setStatus(message("insertFailure"));
    $("insert").disabled = false;
  }
}

// --- Écouteurs ------------------------------------------------------------

$("src").addEventListener("input", schedulePreview);
$("macro-definitions").addEventListener("input", scheduleMacroCheck);
$("save-macros").addEventListener("click", saveCustomMacros);
$("color").addEventListener("input", () => {
  updateColorSwatches();
  updatePreview();
});
for (const swatch of document.querySelectorAll(".color-swatch")) {
  swatch.addEventListener("click", () => {
    $("color").value = swatch.dataset.color;
    updateColorSwatches();
    updatePreview();
  });
}
for (const el of document.querySelectorAll(
  'input[name="mode"], #size, #scale'
)) {
  el.addEventListener("change", updatePreview);
}
$("insert").addEventListener("click", doInsert);
$("export-png").addEventListener("click", () => exportEquation("png"));
$("export-svg").addEventListener("click", () => exportEquation("svg"));
$("macro-profile").addEventListener("change", switchProfile);
$("recent").addEventListener("change", useRecent);
$("templates").addEventListener("change", useTemplate);
$("save-template").addEventListener("click", saveTemplate);
for (const id of ["open-options", "manage-profiles"]) {
  $(id).addEventListener("click", async (e) => {
    e.preventDefault();
    await messenger.runtime.openOptionsPage();
    window.close();
  });
}
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
    e.preventDefault();
    doInsert();
  }
});

// Démarrage (le script est en fin de body : le DOM est prêt).
(async () => {
  localize();
  await loadSettings();
  await loadCustomMacros();
  await loadSelectedEquation();
  $("src").focus();
  setStatus(message("mathjaxLoading"), "info");
  try {
    await ensureMathJax();
    setStatus("");
    // Macros enregistrées par une version antérieure sans validation.
    if (customMacros && !reportMacroErrors(customMacros)) customMacros = "";
  } catch (e) {
    setStatus(message("mathjaxStartError", e));
  }
  updatePreview();
})();
