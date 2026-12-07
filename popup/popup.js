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
// Réglages par défaut enregistrés, pour savoir si ceux du popup en diffèrent.
let savedDefaults = TEXBIRD_DEFAULTS;
let recentEquations = [];
let userTemplates = [];
// Taille et couleur du texte au curseur dans la fenêtre de composition.
let caretStyle = null;
// Taille et couleur choisies avant « Assortir au texte », rétablies ensuite.
let manualStyle = null;
// Dernière image générée pour l'aperçu, réutilisée par l'insertion et l'export.
let rendered = null;
// "html" ; "plain-new" : texte brut, à rouvrir en HTML ; "plain-other" : réponse,
// transfert ou brouillon en texte brut, où l'insertion est impossible.
let messageFormat = "html";
// L'équation contient des erreurs et l'utilisateur a déjà demandé l'insertion.
let confirmingErrors = false;
let equationCount = 0;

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
  for (const el of document.querySelectorAll("[data-i18n-placeholder]")) {
    el.setAttribute("placeholder", message(el.dataset.i18nPlaceholder));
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
    matchText: $("match-text").checked && !$("match-text").disabled,
  };
}

// Insertion et export ne sont possibles qu'avec un aperçu rendu.
function setRenderReady(ready) {
  for (const id of ["export-png", "export-svg"]) $(id).disabled = !ready;
  $("insert").disabled = !ready || messageFormat === "plain-other";
}

function updateInsertLabels() {
  let button = editingEquation ? "replaceButton" : "insertButton";
  if (messageFormat === "plain-new") button = "switchToHtmlButton";
  if (confirmingErrors) button = editingEquation ? "replaceAnywayButton" : "insertAnywayButton";
  $("insert").textContent = message(button);
  let hint = editingEquation ? "replaceHint" : "insertHint";
  if (hasFields()) hint = "fieldHint";
  $("insert-hint").textContent = message(hint);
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

// Réglages affichés, au format des réglages par défaut, ou null si l'un d'eux
// est invalide. Avec « Assortir au texte », ce sont ceux d'avant l'assortiment.
function shownDefaults() {
  const { color, size } = manualStyle ?? { color: $("color").value, size: $("size").value };
  const { display, scale, background } = opts();
  const shown = {
    mode: display ? "display" : "inline",
    color: color.trim().toUpperCase(),
    size: Number(size),
    scale,
    background,
    matchText: $("match-text").checked,
  };
  return sameDefaults(shown, sanitizeDefaults(shown)) ? shown : null;
}

function sameDefaults(a, b) {
  return Object.keys(TEXBIRD_DEFAULTS).every((key) => a[key] === b[key]);
}

// Le bouton n'est actif que s'il y a quelque chose à enregistrer.
function updateKeepDefaults() {
  const shown = shownDefaults();
  $("keep-defaults").disabled = !shown || sameDefaults(shown, savedDefaults);
}

async function keepDefaults() {
  const shown = shownDefaults();
  if (!shown) return;
  try {
    await messenger.storage.local.set({ defaults: shown });
    savedDefaults = shown;
    updateKeepDefaults();
    setStatus(message("keepDefaultsDone"), "info");
  } catch (e) {
    setStatus(message("optionsSaveFailed", e));
  }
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

// Une option par entrée { name, latex } ; sans nom, la source sert de libellé.
function fillOptions(parent, entries) {
  parent.replaceChildren(
    ...entries.map(({ name, latex }, i) => {
      const option = document.createElement("option");
      option.value = String(i);
      option.textContent = name || texbirdLabel(latex);
      option.title = latex;
      return option;
    })
  );
}

function renderRecent() {
  const select = $("recent");
  const placeholder = select.options[0];
  fillOptions(select, recentEquations.map((e) => ({ latex: e.latex })));
  select.prepend(placeholder);
  select.value = "";
  select.disabled = recentEquations.length === 0;
}

function renderTemplates() {
  const plain = (t) => ({ name: t.name, latex: parseSnippet(t.latex).text });
  fillOptions($("user-templates"), userTemplates.map(plain));
  $("user-templates").hidden = userTemplates.length === 0;
  fillOptions(
    $("builtin-templates"),
    TEXBIRD_BUILTIN_TEMPLATES.map((t) => plain({ name: message("template" + t.id), latex: t.latex }))
  );
  $("templates").value = "";
}

async function loadSettings() {
  try {
    const settings = await loadTexbirdSettings();
    savedDefaults = settings.defaults;
    applyDefaults(savedDefaults);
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
  setSource(entry.latex);
  keepDraft(entry.latex);
  setMode(entry.display);
  $("src").focus();
  updatePreview();
}

// Insère le modèle au curseur et sélectionne son premier champ.
function useTemplate() {
  const select = $("templates");
  const option = select.selectedOptions[0];
  select.value = "";
  if (!option?.value) return;
  const group = option.parentElement.id === "user-templates" ? userTemplates : TEXBIRD_BUILTIN_TEMPLATES;
  const template = group[Number(option.value)];
  if (template) insertSnippet($("src").selectionStart, $("src").selectionEnd, template.latex);
}

function toggleTemplateForm(show) {
  $("template-form").hidden = !show;
  $("save-template").setAttribute("aria-expanded", String(show));
  $("template-name").value = "";
  $(show ? "template-name" : "src").focus();
}

function askTemplateName() {
  const show = $("template-form").hidden;
  const latex = $("src").value.trim();
  if (show && !latex) return;
  if (show && [...userTemplates, ...TEXBIRD_BUILTIN_TEMPLATES].some((t) => parseSnippet(t.latex).text === latex)) {
    setStatus(message("templateExists"), "info");
    return;
  }
  toggleTemplateForm(show);
}

async function saveTemplate() {
  const latex = $("src").value.trim();
  if (!latex) return;
  try {
    // Relus : la page d'options a pu les modifier entre-temps.
    const { templates } = await loadTexbirdSettings();
    const updated = [...templates, { name: normalizeTemplateName($("template-name").value), latex }];
    await messenger.storage.local.set({ templates: updated });
    userTemplates = updated;
    renderTemplates();
    toggleTemplateForm(false);
    setStatus(message("templateSaved"), "info");
  } catch (e) {
    setStatus(message("templateSaveFailed", e));
  }
}

// --- Équation en cours ------------------------------------------------------
//
// Échap ou un clic ailleurs ferme le popup sans prévenir la page. La nouvelle
// équation est gardée en mémoire, jamais sur le disque, et reprise à la
// prochaine ouverture dans la même fenêtre de rédaction.

async function keepDraft(latex) {
  if (editingEquation) return;
  try {
    const tab = await getComposeTab();
    if (tab && latex.trim()) await messenger.storage.session.set({ draft: { tabId: tab.id, latex } });
    else await messenger.storage.session.remove("draft");
  } catch (e) {
    console.error("TeXbird : équation en cours non gardée", e);
  }
}

async function restoreDraft() {
  if (editingEquation) return;
  try {
    const { draft } = await messenger.storage.session.get("draft");
    const tab = await getComposeTab();
    if (draft && draft.tabId === tab?.id) setSource(draft.latex);
  } catch (e) {
    console.error("TeXbird : équation en cours illisible", e);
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

// Rend l'équation avec les macros actives (MathJax doit être prêt).
function renderTex(latex, { display, color, sizePx }) {
  clearDefinedMacros();
  if (customMacros) MathJax.tex2mml(customMacros);
  MathJax.texReset();
  const container = MathJax.tex2svg(latex, { display });
  container.style.fontSize = sizePx + "px";
  container.style.color = color;
  const svg = container.querySelector("svg");
  if (svg) {
    styleErrors(svg);
    applySvgColor(svg, color);
  }
  return { container, svg };
}

// Source fautive en rouge. Sans la feuille de style de MathJax, absente ici et
// dans l'image, son fond serait un rectangle noir qui la cache.
function styleErrors(svg) {
  for (const error of svg.querySelectorAll('[data-mml-node="merror"]')) {
    error.setAttribute("fill", "#D32F2F");
    error.setAttribute("stroke", "#D32F2F");
    for (const rect of error.querySelectorAll("rect[data-background]")) rect.remove();
  }
}

// Message de la première erreur LaTeX du rendu, ou "".
function texError(svg) {
  const error = svg.querySelector('[data-mml-node="merror"]');
  return error ? error.getAttribute("data-mjx-error") || "?" : "";
}

async function updatePreview() {
  clearTimeout(previewTimer);
  previewTimer = null;
  // Un rendu plus récent a pu démarrer pendant l'attente de MathJax.
  const generation = ++previewGeneration;
  const settings = opts();
  const { latex, color, background } = settings;
  const prev = $("preview");
  prev.textContent = "";
  prev.style.background = background || "";
  rendered = null;
  confirmingErrors = false;
  updateInsertLabels();
  updateKeepDefaults();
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

  let container, svg;
  try {
    ({ container, svg } = renderTex(latex, settings));
  } catch (e) {
    setStatus(message("renderError", e));
    return;
  }
  prev.appendChild(container);
  if (!svg) {
    setStatus(message("noPreview"));
    return;
  }
  // L'erreur reste visible dans l'aperçu ; l'insertion demandera confirmation.
  const error = texError(svg);
  if (error) setStatus(message("syntaxWarning", error), "info");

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

async function renderImage(svg, { latex, display, color, sizePx, scale, background, matchText }) {
  const box = imageBox(svg, display, sizePx, background);
  const png = await svgToPng(svg, color, scale, box);
  return {
    svg,
    error: texError(svg),
    latex,
    display,
    color,
    sizePx,
    scale,
    background,
    matchText,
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

// Image HTML de l'équation, avec ses réglages pour pouvoir la modifier plus tard.
function imageHtml(image) {
  const attributes = {
    src: image.png,
    alt: image.latex,
    "data-latex": image.latex,
    "data-texbird": "1",
    "data-mode": image.display ? "display" : "inline",
    "data-color": image.color.toUpperCase(),
    "data-size": image.sizePx,
    "data-scale": image.scale,
    ...(image.background && { "data-background": image.background }),
    ...(image.matchText && { "data-match": "1" }),
    width: image.box.width,
    height: image.box.height,
    style: `vertical-align: ${image.vAlign};`,
  };
  return `<img ${Object.entries(attributes).map(([k, v]) => `${k}="${escapeHtml(v)}"`).join(" ")}>`;
}

// Même image, dans le conteneur centré des équations en bloc.
function equationHtml(image) {
  const img = imageHtml(image);
  return image.display
    ? `<div data-texbird-block="1" style="text-align: center;">${img}</div>`
    : img;
}

async function loadMessageFormat() {
  const tab = await getComposeTab();
  if (!tab) return;
  try {
    const details = await messenger.compose.getComposeDetails(tab.id);
    if (!details.isPlainText) return;
    messageFormat = details.type === "new" ? "plain-new" : "plain-other";
  } catch (e) {
    return; // Hors d'une fenêtre de rédaction.
  }
  $("plain-text-notice").textContent = message(
    messageFormat === "plain-new" ? "plainTextSwitch" : "plainTextMessage"
  );
  $("plain-text-notice").hidden = false;
}

async function loadSelectedEquation() {
  const tab = await getComposeTab();
  if (!tab) return;

  try {
    const response = await messenger.tabs.sendMessage(tab.id, {
      type: "texbird-get-selected-equation",
    });
    const equation = response?.equation;
    if (typeof equation?.latex === "string") {
      editingEquation = true;
      setSource(equation.latex);
      const style = sanitizeEquationStyle(equation);
      const mode = ["display", "inline"].includes(equation.mode) ? equation.mode : null;
      if (style) applyDefaults({ ...style, mode: mode ?? (isDisplay() ? "display" : "inline") });
      else if (mode) setMode(mode === "display");
    }
    caretStyle = readCaretStyle(response?.textStyle);
    applyMatch();
    showEquationCount(response?.equationCount);
  } catch (e) {
    // The compose script may be unavailable in an already-open window.
  }
}

async function insertIntoCompose(image) {
  const tab = await getComposeTab();
  if (!tab) return false;

  if (messageFormat === "plain-new") return reopenAsHtml(tab, image);

  // 1) Voie principale : le compose script insère au curseur.
  try {
    const resp = await messenger.tabs.sendMessage(tab.id, {
      type: "texbird-insert",
      html: imageHtml(image),
      mode: image.display ? "display" : "inline",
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
    const html = equationHtml(image);
    let body = details.body || "";
    if (/<\/body>/i.test(body)) {
      // Fonction : « $& » et consorts dans le LaTeX ne doivent pas être interprétés.
      body = body.replace(/<\/body>/i, (end) => html + end);
    } else {
      body += html;
    }
    await messenger.compose.setComposeDetails(tab.id, { body });
    return true;
  } catch (e) {
    console.error("TeXbird : insertion impossible", e);
    return false;
  }
}

// Message en texte brut : une copie en HTML, équation comprise, le remplace.
async function reopenAsHtml(tab, image) {
  try {
    const html = equationHtml(image);
    let body;
    try {
      body = (await messenger.tabs.sendMessage(tab.id, { type: "texbird-html-body", html }))?.body;
    } catch (e) {
      // Pas de compose script : l'équation ira à la fin du message.
    }
    if (typeof body !== "string") {
      const { plainTextBody } = await messenger.compose.getComposeDetails(tab.id);
      body = escapeHtml(plainTextBody || "").replace(/\r?\n/g, "<br>") + html;
    }
    const response = await messenger.runtime.sendMessage({
      type: "texbird-reopen-html",
      tabId: tab.id,
      body,
    });
    return Boolean(response?.ok);
  } catch (e) {
    console.error("TeXbird : passage en HTML impossible", e);
    return false;
  }
}

async function doInsert() {
  // Ctrl+Entrée pendant la frappe : on rend d'abord le texte en cours.
  if (previewTimer) await updatePreview();
  if ($("insert").disabled || !rendered) return;
  const image = rendered;

  if (image.error && !confirmingErrors) {
    confirmingErrors = true;
    updateInsertLabels();
    setStatus(message("confirmErrors", image.error));
    return;
  }

  $("insert").disabled = true;
  // L'historique d'abord : ouvrir la copie en HTML ferme le popup.
  if (messageFormat === "plain-new") await rememberEquation(image.latex, image.display);
  if (await insertIntoCompose(image)) {
    if (messageFormat !== "plain-new") await rememberEquation(image.latex, image.display);
    await keepDraft("");
    window.close();
  } else {
    setStatus(message("insertFailure"));
    $("insert").disabled = false;
  }
}

// --- Restyler toutes les équations du message ------------------------------

function showEquationCount(count) {
  equationCount = Number.isInteger(count) ? count : 0;
  $("restyle").hidden = equationCount === 0;
  $("restyle").textContent = message("restyleButton", equationCount);
}

// Applique la couleur et la taille du popup à chaque équation ; type,
// résolution et fond restent les siens. Une équation qui ne se rend pas sans
// erreur (macro d'un autre profil, par exemple) n'est pas modifiée.
async function restyleAll() {
  const { color, sizePx, scale } = opts();
  if (!TEXBIRD_HEX_COLOR.test(color)) {
    setStatus(message("invalidColor"));
    return;
  }
  $("restyle").disabled = true;
  try {
    await ensureMathJax();
    const tab = await getComposeTab();
    const { equations } = await messenger.tabs.sendMessage(tab.id, { type: "texbird-list-equations" });
    const items = [];
    for (const [index, equation] of equations.entries()) {
      const style = sanitizeEquationStyle(equation);
      const settings = {
        latex: equation.latex,
        display: equation.mode !== "inline",
        color,
        sizePx,
        scale: style?.scale ?? scale,
        background: style?.background ?? null,
        matchText: false,
      };
      try {
        const { container, svg } = renderTex(equation.latex, settings);
        if (!svg || texError(svg)) continue;
        $("offscreen").replaceChildren(container);
        items.push({ index, html: imageHtml(await renderImage(svg, settings)) });
      } catch (e) {
        console.error("TeXbird : équation non restylée", e);
      }
    }
    const response = await messenger.tabs.sendMessage(tab.id, { type: "texbird-restyle", items });
    if (!response?.ok) throw new Error(response?.error || "no response");
    const skipped = equations.length - response.count;
    const report = [message("restyleDone", response.count)];
    if (skipped) report.push(message("restyleSkipped", skipped));
    setStatus(report.join(" "), skipped ? "" : "info");
  } catch (e) {
    setStatus(message("restyleFailed", e.message || e));
  } finally {
    $("offscreen").replaceChildren();
    $("restyle").disabled = false;
  }
}

// --- Écouteurs ------------------------------------------------------------

$("src").addEventListener("input", () => {
  keepDraft($("src").value);
  schedulePreview();
});
editor.getMacros = () => customMacros;
editor.onFieldsChange = updateInsertLabels;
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
$("restyle").addEventListener("click", restyleAll);
$("keep-defaults").addEventListener("click", keepDefaults);
// « change » n'arrive qu'en quittant le champ, trop tard pour un clic sur le bouton.
$("size").addEventListener("input", updateKeepDefaults);
$("export-png").addEventListener("click", () => exportEquation("png"));
$("export-svg").addEventListener("click", () => exportEquation("svg"));
$("macro-profile").addEventListener("change", switchProfile);
$("recent").addEventListener("change", useRecent);
$("templates").addEventListener("change", useTemplate);
$("save-template").addEventListener("click", askTemplateName);
$("template-form").addEventListener("submit", (e) => {
  e.preventDefault();
  saveTemplate();
});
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
    // Touche maintenue : la répétition ne doit pas valider la confirmation.
    if (!e.repeat) doInsert();
  }
});

// Démarrage (le script est en fin de body : le DOM est prêt).
(async () => {
  localize();
  setupPalette((id) => message("symbols" + id));
  await loadSettings();
  await loadCustomMacros();
  await loadMessageFormat();
  await loadSelectedEquation();
  await restoreDraft();
  updateInsertLabels();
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
