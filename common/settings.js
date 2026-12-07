// SPDX-License-Identifier: GPL-3.0-or-later
// TeXbird — Copyright (C) 2026 Franck (flomine)
//
// Réglages partagés entre le popup et la page d'options (storage.local).
"use strict";

const TEXBIRD_DEFAULTS = Object.freeze({
  mode: "display",
  color: "#000000",
  size: 16,
  scale: 3,
  background: null, // null : fond transparent
  matchText: false, // en ligne : taille et couleur du texte au curseur
});

const TEXBIRD_SCALES = [2, 3, 4];
const TEXBIRD_SIZE_MIN = 8;
const TEXBIRD_SIZE_MAX = 72;
const TEXBIRD_MAX_RECENT = 10;
const TEXBIRD_TEMPLATE_NAME_MAX = 60;

const TEXBIRD_HEX_COLOR = /^#[0-9a-f]{6}$/i;

function sanitizeDefaults(value) {
  const v = value && typeof value === "object" ? value : {};
  const size = Number.parseInt(v.size, 10);
  const scale = Number.parseInt(v.scale, 10);
  return {
    mode: v.mode === "inline" ? "inline" : "display",
    color: TEXBIRD_HEX_COLOR.test(v.color) ? v.color.toUpperCase() : TEXBIRD_DEFAULTS.color,
    size: size >= TEXBIRD_SIZE_MIN && size <= TEXBIRD_SIZE_MAX ? size : TEXBIRD_DEFAULTS.size,
    scale: TEXBIRD_SCALES.includes(scale) ? scale : TEXBIRD_DEFAULTS.scale,
    background: TEXBIRD_HEX_COLOR.test(v.background) ? v.background.toUpperCase() : null,
    matchText: v.matchText === true,
  };
}

// Réglages lus sur une équation du message (attributs data-*), ou null si elle
// n'en porte pas (insérée avant la 0.6).
function sanitizeEquationStyle(value) {
  if (!TEXBIRD_HEX_COLOR.test(value?.color ?? "")) return null;
  const { color, size, scale, background, matchText } = sanitizeDefaults(value);
  return { color, size, scale, background, matchText };
}

function sanitizeRecent(value) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((e) => e && typeof e.latex === "string" && e.latex.trim())
    .map((e) => ({ latex: e.latex, display: e.display !== false }))
    .slice(0, TEXBIRD_MAX_RECENT);
}

function normalizeTemplateName(name) {
  return typeof name === "string"
    ? name.replace(/\s+/g, " ").trim().slice(0, TEXBIRD_TEMPLATE_NAME_MAX)
    : "";
}

function sanitizeTemplates(value) {
  if (!Array.isArray(value)) return [];
  return value
    // Jusqu'à la 0.7, un modèle était une simple chaîne, sans nom.
    .map((t) => (typeof t === "string" ? { name: "", latex: t } : t))
    .filter((t) => t && typeof t.latex === "string" && t.latex.trim())
    .map((t) => ({ name: normalizeTemplateName(t.name), latex: t.latex }));
}

async function loadTexbirdSettings() {
  const stored = await messenger.storage.local.get([
    "defaults",
    "recentEquations",
    "templates",
  ]);
  return {
    defaults: sanitizeDefaults(stored.defaults),
    recent: sanitizeRecent(stored.recentEquations),
    templates: sanitizeTemplates(stored.templates),
  };
}

// Libellé d'une option de liste : une seule ligne, tronquée.
function texbirdLabel(latex, max = 60) {
  const line = latex.replace(/\s+/g, " ").trim();
  return line.length > max ? line.slice(0, max - 1) + "…" : line;
}
