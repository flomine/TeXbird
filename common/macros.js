// SPDX-License-Identifier: GPL-3.0-or-later
// TeXbird — Copyright (C) 2026 Franck (flomine)
//
// Profils de macros TeX (storage.local) et validation des définitions,
// partagés entre le popup et la page d'options. La validation demande MathJax.
"use strict";

const TEXBIRD_PROFILE_NAME_MAX = 40;
const TEXBIRD_MAX_PROFILES = 50;
const TEXBIRD_PROFILES_FORMAT = "texbird-macro-profiles";
const TEXBIRD_IMPORT_MAX_BYTES = 1024 * 1024;

function normalizeProfileName(name) {
  return typeof name === "string" ? name.replace(/\s+/g, " ").trim() : "";
}

function sameProfileName(a, b) {
  return normalizeProfileName(a).toLowerCase() === normalizeProfileName(b).toLowerCase();
}

function isValidProfileName(name) {
  const n = normalizeProfileName(name);
  return n.length > 0 && n.length <= TEXBIRD_PROFILE_NAME_MAX;
}

// Garde les entrées bien formées, sans doublon de nom (la première l'emporte).
function sanitizeProfiles(value) {
  if (!Array.isArray(value)) return [];
  const profiles = [];
  for (const p of value) {
    if (!p || !isValidProfileName(p.name) || typeof p.definitions !== "string") continue;
    if (profiles.some((q) => sameProfileName(q.name, p.name))) continue;
    profiles.push({ name: normalizeProfileName(p.name), definitions: p.definitions.trim() });
    if (profiles.length >= TEXBIRD_MAX_PROFILES) break;
  }
  return profiles;
}

// Lit les profils. Les versions ≤ 0.3 gardaient une seule chaîne
// `customMacros` : elle devient le profil par défaut.
async function loadMacroProfiles() {
  const stored = await messenger.storage.local.get([
    "macroProfiles",
    "activeMacroProfile",
    "customMacros",
  ]);
  let profiles = sanitizeProfiles(stored.macroProfiles);
  if (profiles.length === 0) {
    profiles = [{
      name: messenger.i18n.getMessage("defaultProfileName") || "Default",
      definitions: typeof stored.customMacros === "string" ? stored.customMacros.trim() : "",
    }];
  }
  const active =
    profiles.find((p) => sameProfileName(p.name, stored.activeMacroProfile))?.name ??
    profiles[0].name;
  return { profiles, active };
}

async function saveMacroProfiles(profiles, active) {
  await messenger.storage.local.set({ macroProfiles: profiles, activeMacroProfile: active });
  await messenger.storage.local.remove("customMacros");
}

function activeDefinitions(state) {
  return state.profiles.find((p) => p.name === state.active)?.definitions ?? "";
}

// --- Import / export JSON ---------------------------------------------------

function exportProfilesJson(profiles) {
  return JSON.stringify({ format: TEXBIRD_PROFILES_FORMAT, version: 1, profiles }, null, 2) + "\n";
}

// Renvoie la liste des profils du fichier (forme brute, à valider), ou lève
// une erreur si le fichier n'est pas un export TeXbird.
function parseProfilesJson(text) {
  const data = JSON.parse(text);
  const list = Array.isArray(data)
    ? data
    : data && data.format === TEXBIRD_PROFILES_FORMAT && Array.isArray(data.profiles)
      ? data.profiles
      : null;
  if (!list) throw new Error("not a TeXbird macro profile export");
  return list;
}

// --- Validation des macros (MathJax requis) ----------------------------------

// MathJax 3 garde les \newcommand, \def, etc. d'un rendu à l'autre et
// texReset() ne les efface pas : on vide ces tables avant chaque rendu.
function clearDefinedMacros() {
  const { handlers } = MathJax.startup.document.inputJax[0].parseOptions;
  for (const name of ["new-Command", "new-Delimiter", "new-Environment"]) {
    handlers.retrieve(name)?.map.clear();
  }
}

// Rend `source` seul et renvoie "" s'il ne contient que des définitions
// (aucune sortie visible), sinon un message d'erreur.
function definitionError(source) {
  clearDefinedMacros();
  MathJax.texReset();
  let mml;
  try {
    mml = MathJax.tex2mml(source);
  } catch (e) {
    return e.message || String(e);
  }
  const math = new DOMParser().parseFromString(mml, "application/xml").documentElement;
  const merror = math.getElementsByTagName("merror")[0];
  if (merror) return merror.getAttribute("data-mjx-error") || merror.textContent;
  const hasOutput =
    math.textContent.trim() !== "" ||
    [...math.getElementsByTagName("*")].some((el) => el.localName !== "mrow");
  return hasOutput ? messenger.i18n.getMessage("macroUnexpectedOutput") : "";
}

function braceDepth(line) {
  let depth = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "\\") i++;
    else if (ch === "%") break;
    else if (ch === "{") depth++;
    else if (ch === "}") depth--;
  }
  return depth;
}

// Renvoie null si tout est valide, sinon { line, error } avec la ligne où
// commence la définition fautive. Une définition peut s'étendre sur plusieurs
// lignes et utiliser les précédentes : on valide des préfixes cumulés, coupés
// là où toutes les accolades sont refermées.
function validateMacros(text) {
  const lines = text.split(/\r?\n/);
  let depth = 0;
  let validLines = 0;
  for (let i = 0; i < lines.length; i++) {
    depth += braceDepth(lines[i]);
    if (depth > 0) continue;
    const error = definitionError(lines.slice(0, i + 1).join("\n"));
    if (error) return { line: validLines + 1, error };
    validLines = i + 1;
    depth = 0;
  }
  if (validLines === lines.length) return null;
  const error = definitionError(text);
  return error ? { line: validLines + 1, error } : null;
}

// --- Noms définis par des macros, pour l'autocomplétion -----------------------

// Renvoie { macro, environment } : nom -> nombre d'arguments obligatoires.
function definedNames(definitions) {
  const names = { macro: new Map(), environment: new Map() };
  const parameters = String.raw`\s*(?:\[(\d)\])?\s*(\[)?`;
  const rules = [
    ["macro", String.raw`\\(?:new|renew|provide)command\*?\s*\{?\s*\\([A-Za-z]+)\s*\}?` + parameters],
    ["environment", String.raw`\\(?:re)?newenvironment\*?\s*\{([A-Za-z]+\*?)\}` + parameters],
    ["macro", String.raw`\\DeclareMathOperator\*?\s*\{?\s*\\([A-Za-z]+)`],
    ["macro", String.raw`\\let\s*\\([A-Za-z]+)`],
  ];
  for (const [kind, pattern] of rules) {
    for (const [, name, count, optional] of definitions.matchAll(new RegExp(pattern, "g"))) {
      names[kind].set(name, Math.max(0, Number(count ?? 0) - (count && optional ? 1 : 0)));
    }
  }
  for (const [, name, args] of definitions.matchAll(/\\def\s*\\([A-Za-z]+)((?:#\d)*)/g)) {
    names.macro.set(name, args.length / 2);
  }
  return names;
}
