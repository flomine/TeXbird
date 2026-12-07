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
// Taille et couleur du texte au curseur dans la fenêtre de composition.
let caretStyle = null;
// Taille et couleur choisies avant « Assortir au texte », rétablies ensuite.
let manualStyle = null;
// Dernière image générée pour l'aperçu, réutilisée par l'insertion et l'export.
let rendered = null;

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

function isDisplay() {
  return document.querySelector('input[name="mode"]:checked').value === "display";
}

function opts() {
  return {
    latex: $("src").value,
    display: isDisplay(),
    color: $("color").value.trim(),
    sizePx: parseInt($("size").value, 10) || 16,
    scale: parseInt($("scale").value, 10) || 3,
    background: $("use-background").checked ? $("background").value.trim().toUpperCase() : null,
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

// Chaque champ de couleur ("color", "background") a ses pastilles dans
// #<id>-swatches.
function swatchesOf(id) {
  return $(id + "-swatches").querySelectorAll(".color-swatch");
}

function updateColorSwatches(id) {
  const selectedColor = $(id).value.trim().toLowerCase();
  for (const swatch of swatchesOf(id)) {
    swatch.setAttribute(
      "aria-pressed",
      String(swatch.dataset.color.toLowerCase() === selectedColor)
    );
  }
}

function setColorDisabled(id, disabled) {
  $(id).disabled = disabled;
  for (const swatch of swatchesOf(id)) swatch.disabled = disabled;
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
  applyMatch();
}

function applyDefaults(defaults) {
  $("color").value = defaults.color;
  $("size").value = defaults.size;
  $("scale").value = String(defaults.scale);
  $("use-background").checked = Boolean(defaults.background);
  $("background").value = defaults.background || "#FFFFFF";
  setColorDisabled("background", !defaults.background);
  $("match-text").checked = defaults.matchText;
  setMode(defaults.mode === "display");
  updateColorSwatches("color");
  updateColorSwatches("background");
}

// --- Assortir une équation en ligne au texte qui l'entoure -----------------

function readCaretStyle(style) {
  const size = Math.round(Number(style?.fontSize));
  const color = typeof style?.color === "string" && TEXBIRD_HEX_COLOR.test(style.color)
    ? style.color.toUpperCase()
    : null;
  const result = {
    size: size > 0 ? Math.min(TEXBIRD_SIZE_MAX, Math.max(TEXBIRD_SIZE_MIN, size)) : null,
    color,
  };
  return result.size || result.color ? result : null;
}

// En mode en ligne avec « Assortir au texte », la taille et la couleur du
// texte au curseur remplacent celles du popup, qui sont alors verrouillées.
function applyMatch() {
  const enabled = Boolean(caretStyle) && !isDisplay();
  $("match-text").disabled = !enabled;
  const style = enabled && $("match-text").checked ? caretStyle : null;
  if (style && !manualStyle) {
    manualStyle = { color: $("color").value, size: $("size").value };
  } else if (!style && manualStyle) {
    $("color").value = manualStyle.color;
    $("size").value = manualStyle.size;
    manualStyle = null;
  }
  if (style?.color) $("color").value = style.color;
  if (style?.size) $("size").value = style.size;
  setColorDisabled("color", Boolean(style?.color));
  $("size").disabled = Boolean(style?.size);
  updateColorSwatches("color");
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

// Source fautive en rouge. Sans la feuille de style de MathJax, absente ici et
// dans l'image, son fond serait un rectangle noir qui la cache.
function styleErrors(svg) {
  for (const error of svg.querySelectorAll('[data-mml-node="merror"]')) {
    error.setAttribute("fill", "#D32F2F");
    error.setAttribute("stroke", "#D32F2F");
    for (const rect of error.querySelectorAll("rect[data-background]")) rect.remove();
  }
}

async function updatePreview() {
  clearTimeout(previewTimer);
  previewTimer = null;
  // Un rendu plus récent a pu démarrer pendant l'attente de MathJax.
  const generation = ++previewGeneration;
  const settings = opts();
  const { latex, display, color, sizePx, background } = settings;
  const prev = $("preview");
  prev.textContent = "";
  prev.style.background = background || "";
  rendered = null;
  showImageInfo(null);
  setStatus("");
  setRenderReady(false);
  if (!TEXBIRD_HEX_COLOR.test(color) || (background !== null && !TEXBIRD_HEX_COLOR.test(background))) {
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
  styleErrors(svg);
  applySvgColor(svg, color);
  // Les erreurs de syntaxe sont en rouge dans le SVG ; on laisse
  // l'utilisateur les voir, mais on prévient et on autorise quand même l'insertion.
  if (svg.querySelector('[data-mml-node="merror"]')) {
    setStatus(message("syntaxWarning"), "info");
  }

  let image;
  try {
    image = await renderImage(svg, settings);
  } catch (e) {
    if (generation === previewGeneration) setStatus(message("generationFailure", e.message || e));
    return;
  }
  if (generation !== previewGeneration) return;
  rendered = image;
  showImageInfo(image);
  setRenderReady(true);
}

// Dimensions affichées dans le message et poids du PNG, avant l'insertion.
function showImageInfo(image) {
  const el = $("image-info");
  if (!image) {
    el.textContent = "";
    el.removeAttribute("title");
    return;
  }
  const { box, png, scale } = image;
  const kb = ((png.length - png.indexOf(",") - 1) * 3) / 4 / 1024;
  const format = new Intl.NumberFormat(messenger.i18n.getUILanguage() || undefined, {
    maximumFractionDigits: kb < 10 ? 1 : 0,
  });
  el.textContent = message("imageInfo", box.width, box.height, format.format(kb));
  el.title = message(
    "imageInfoTitle",
    Math.max(1, Math.round(box.width * scale)),
    Math.max(1, Math.round(box.height * scale))
  );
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

const SVG_NS = "http://www.w3.org/2000/svg";

// Taille de l'image en px CSS. Avec un fond, une marge l'entoure pour que
// l'équation ne touche pas les bords.
function imageBox(svg, display, sizePx, background) {
  const rect = svg.getBoundingClientRect();
  const w = Math.max(1, Math.round(rect.width));
  const h = Math.max(1, Math.round(rect.height));
  const pad = background ? Math.max(1, Math.round(sizePx * (display ? 0.25 : 0.15))) : 0;
  return { w, h, pad, background, rectHeight: rect.height, width: w + 2 * pad, height: h + 2 * pad };
}

// SVG autonome : dimensions en px et couleur écrite en dur (une image SVG
// n'hérite pas du currentColor de son ancien conteneur HTML). Avec un fond,
// l'équation est imbriquée dans un SVG qui porte le rectangle de fond.
function standaloneSvg(svg, color, box, title) {
  const clone = svg.cloneNode(true);
  clone.setAttribute("width", box.w + "px");
  clone.setAttribute("height", box.h + "px");
  clone.style.color = color;
  clone.style.verticalAlign = "";
  applySvgColor(clone, color);
  let root = clone;
  if (box.background) {
    root = document.createElementNS(SVG_NS, "svg");
    root.setAttribute("width", box.width + "px");
    root.setAttribute("height", box.height + "px");
    root.setAttribute("viewBox", `0 0 ${box.width} ${box.height}`);
    const rect = document.createElementNS(SVG_NS, "rect");
    rect.setAttribute("width", box.width);
    rect.setAttribute("height", box.height);
    rect.setAttribute("fill", box.background);
    clone.setAttribute("x", box.pad);
    clone.setAttribute("y", box.pad);
    root.append(rect, clone);
  }
  root.setAttribute("xmlns", SVG_NS);
  if (title) {
    const el = document.createElementNS(SVG_NS, "title");
    el.textContent = title;
    root.prepend(el);
  }
  return new XMLSerializer().serializeToString(root);
}

async function svgToPng(svg, color, scale, box) {
  const xml = standaloneSvg(svg, color, box);
  const blob = new Blob([xml], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImage(url);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(box.width * scale));
    canvas.height = Math.max(1, Math.round(box.height * scale));
    const ctx = canvas.getContext("2d");
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, box.width, box.height);
    return canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

// En ligne, MathJax pose la ligne de base avec vertical-align en ex (négatif =
// profondeur sous la ligne de base) ; on le convertit en px pour l'image, en
// tenant compte de la marge du fond sous l'équation.
function inlineVerticalAlign(svg, box) {
  const offsetEx = parseFloat(svg.style.verticalAlign);
  const heightEx = parseFloat(svg.getAttribute("height"));
  if (!Number.isFinite(offsetEx) || !(heightEx > 0)) return "middle";
  return Math.round((offsetEx * box.rectHeight) / heightEx - box.pad) + "px";
}

async function renderImage(svg, { latex, display, color, sizePx, scale, background }) {
  const box = imageBox(svg, display, sizePx, background);
  const png = await svgToPng(svg, color, scale, box);
  return {
    svg,
    latex,
    display,
    color,
    scale,
    box,
    png,
    vAlign: display ? "middle" : inlineVerticalAlign(svg, box),
  };
}

// --- Export en fichier ----------------------------------------------------

async function exportEquation(format) {
  if (!rendered || $(`export-${format}`).disabled) return;
  const { svg, latex, color, box, png } = rendered;
  try {
    const url = format === "png"
      ? png
      : textToDataUrl(
        '<?xml version="1.0" encoding="UTF-8"?>\n' + standaloneSvg(svg, color, box, latex),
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
    caretStyle = readCaretStyle(response?.textStyle);
    applyMatch();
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
    let imgHtml =
      `<img src="${data.src}" alt="${escapeHtml(data.alt)}" ` +
      `data-latex="${escapeHtml(data.latex)}" data-texbird="1" ` +
      `data-mode="${data.mode}" ` +
      `width="${data.width}" height="${data.height}" ` +
      `style="vertical-align:${escapeHtml(data.vAlign)}">`;
    if (data.mode === "display") {
      imgHtml = `<div data-texbird-block="1" style="text-align:center">${imgHtml}</div>`;
    }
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

async function doInsert() {
  // Ctrl+Entrée pendant la frappe : on rend d'abord le texte en cours.
  if (previewTimer) await updatePreview();
  if ($("insert").disabled || !rendered) return;
  const { latex, display, box, png, vAlign } = rendered;

  $("insert").disabled = true;
  const data = {
    src: png,
    width: box.width,
    height: box.height,
    alt: latex,
    latex,
    mode: display ? "display" : "inline",
    vAlign,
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
$("match-text").addEventListener("change", () => {
  applyMatch();
  updatePreview();
});
$("use-background").addEventListener("change", () => {
  setColorDisabled("background", !$("use-background").checked);
  updatePreview();
});
// Avant l'écouteur générique ci-dessous, qui relance l'aperçu.
for (const radio of document.querySelectorAll('input[name="mode"]')) {
  radio.addEventListener("change", applyMatch);
}
for (const id of ["color", "background"]) {
  $(id).addEventListener("input", () => {
    updateColorSwatches(id);
    updatePreview();
  });
  for (const swatch of swatchesOf(id)) {
    swatch.addEventListener("click", () => {
      $(id).value = swatch.dataset.color;
      updateColorSwatches(id);
      updatePreview();
    });
  }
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
