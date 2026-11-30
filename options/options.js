// SPDX-License-Identifier: GPL-3.0-or-later
// TeXbird — Copyright (C) 2026 Franck (flomine)
"use strict";

const $ = (id) => document.getElementById(id);
let templates = [];
let statusTimer = null;
let macroState = { profiles: [], active: "" };
let shownProfile = ""; // profil affiché dans le formulaire
let deleteConfirmTimer = null;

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
}

function flash(id, text) {
  $(id).textContent = text;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => { $(id).textContent = ""; }, 2500);
}

// --- Réglages par défaut ----------------------------------------------------

function showDefaults(defaults) {
  document.querySelector(`input[name="mode"][value="${defaults.mode}"]`).checked = true;
  $("color").value = defaults.color.toLowerCase();
  $("size").value = defaults.size;
  $("scale").value = String(defaults.scale);
  $("use-background").checked = Boolean(defaults.background);
  $("background").value = (defaults.background || "#FFFFFF").toLowerCase();
  $("background").disabled = !defaults.background;
  $("match-text").checked = defaults.matchText;
}

function readDefaults() {
  return sanitizeDefaults({
    mode: document.querySelector('input[name="mode"]:checked')?.value,
    color: $("color").value,
    size: $("size").value,
    scale: $("scale").value,
    background: $("use-background").checked ? $("background").value : null,
    matchText: $("match-text").checked,
  });
}

async function saveDefaults() {
  $("background").disabled = !$("use-background").checked;
  if (!$("size").checkValidity()) return;
  try {
    await messenger.storage.local.set({ defaults: readDefaults() });
    flash("defaults-status", message("optionsSaved"));
  } catch (e) {
    flash("defaults-status", message("optionsSaveFailed", e));
  }
}

async function resetDefaults() {
  showDefaults(TEXBIRD_DEFAULTS);
  try {
    await messenger.storage.local.remove("defaults");
    flash("defaults-status", message("optionsSaved"));
  } catch (e) {
    flash("defaults-status", message("optionsSaveFailed", e));
  }
}

// --- Modèles ------------------------------------------------------------------

function renderTemplates() {
  $("no-templates").hidden = templates.length > 0;
  $("template-list").replaceChildren(
    ...templates.map((latex, i) => {
      const item = document.createElement("li");
      const code = document.createElement("code");
      code.textContent = latex;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = message("deleteTemplate");
      remove.addEventListener("click", () => deleteTemplate(i));
      item.append(code, remove);
      return item;
    })
  );
}

async function deleteTemplate(index) {
  const updated = templates.filter((_, i) => i !== index);
  try {
    await messenger.storage.local.set({ templates: updated });
    templates = updated;
    renderTemplates();
  } catch (e) {
    console.error("TeXbird : suppression du modèle impossible", e);
  }
}

// --- Profils de macros ------------------------------------------------------

function setProfileStatus(text, isError = false) {
  $("profile-status").textContent = text || "";
  $("profile-status").classList.toggle("error", isError);
}

function currentProfile() {
  return macroState.profiles.find((p) => p.name === shownProfile);
}

// Le formulaire contient-il des modifications non enregistrées ?
function profileFormDirty() {
  const profile = currentProfile();
  if (!profile) return false;
  return normalizeProfileName($("profile-name").value) !== profile.name ||
    $("profile-definitions").value.trim() !== profile.definitions;
}

function refuseIfDirty() {
  if (!profileFormDirty()) return false;
  $("profile-select").value = shownProfile;
  setProfileStatus(message("macroUnsavedChanges"), true);
  return true;
}

function renderProfiles() {
  $("profile-select").replaceChildren(
    ...macroState.profiles.map((p) => {
      const option = document.createElement("option");
      option.value = p.name;
      option.textContent = p.name;
      return option;
    })
  );
  $("profile-select").value = macroState.active;
  shownProfile = macroState.active;
  const profile = currentProfile();
  $("profile-name").value = profile?.name ?? "";
  $("profile-definitions").value = profile?.definitions ?? "";
  $("profile-name").setAttribute("aria-invalid", "false");
  $("profile-definitions").setAttribute("aria-invalid", "false");
  $("new-profile").disabled = macroState.profiles.length >= TEXBIRD_MAX_PROFILES;
  resetDeleteButton();
}

function resetDeleteButton() {
  clearTimeout(deleteConfirmTimer);
  $("delete-profile").textContent = message("deleteProfile");
  delete $("delete-profile").dataset.confirm;
  $("delete-profile").disabled = macroState.profiles.length <= 1;
}

// Enregistre l'état ; en cas d'échec, l'état en mémoire n'est pas modifié.
async function commitProfiles(profiles, active) {
  try {
    await saveMacroProfiles(profiles, active);
  } catch (e) {
    setProfileStatus(message("optionsSaveFailed", e), true);
    return false;
  }
  macroState = { profiles, active };
  renderProfiles();
  return true;
}

async function selectProfile() {
  if (refuseIfDirty()) return;
  if (await commitProfiles(macroState.profiles, $("profile-select").value)) setProfileStatus("");
}

async function mathJaxReady() {
  try {
    await MathJax.startup.promise;
    return true;
  } catch (e) {
    setProfileStatus(message("mathjaxStartError", e), true);
    return false;
  }
}

async function saveProfile() {
  const name = normalizeProfileName($("profile-name").value);
  const definitions = $("profile-definitions").value.trim();
  let nameError = "";
  if (!isValidProfileName(name)) nameError = message("profileNameInvalid");
  else if (macroState.profiles.some((p) => p.name !== shownProfile && sameProfileName(p.name, name))) {
    nameError = message("profileNameTaken");
  }
  $("profile-name").setAttribute("aria-invalid", String(Boolean(nameError)));
  if (nameError) {
    setProfileStatus(nameError, true);
    return;
  }
  if (!(await mathJaxReady())) return;
  const invalid = validateMacros(definitions);
  $("profile-definitions").setAttribute("aria-invalid", String(Boolean(invalid)));
  if (invalid) {
    setProfileStatus(message("macroInvalid", invalid.line, invalid.error), true);
    return;
  }
  // Le profil affiché a pu être supprimé depuis le popup : on le recrée.
  const profiles = currentProfile()
    ? macroState.profiles.map((p) => (p.name === shownProfile ? { name, definitions } : p))
    : [...macroState.profiles, { name, definitions }];
  if (await commitProfiles(profiles, name)) setProfileStatus(message("profileSaved"));
}

async function newProfile() {
  if (macroState.profiles.length >= TEXBIRD_MAX_PROFILES || refuseIfDirty()) return;
  let n = macroState.profiles.length + 1;
  while (macroState.profiles.some((p) => sameProfileName(p.name, message("profileNumbered", n)))) n++;
  const name = message("profileNumbered", n);
  if (await commitProfiles([...macroState.profiles, { name, definitions: "" }], name)) {
    setProfileStatus("");
    $("profile-name").select();
  }
}

// Premier clic : demande confirmation ; second clic dans les 4 s : supprime.
async function deleteProfile() {
  const button = $("delete-profile");
  if (macroState.profiles.length <= 1) return;
  if (!button.dataset.confirm) {
    button.dataset.confirm = "1";
    button.textContent = message("confirmDeleteProfile");
    deleteConfirmTimer = setTimeout(resetDeleteButton, 4000);
    return;
  }
  const profiles = macroState.profiles.filter((p) => p.name !== shownProfile);
  if (profiles.length === 0) return;
  if (await commitProfiles(profiles, profiles[0].name)) setProfileStatus("");
}

async function exportProfiles() {
  try {
    const url = textToDataUrl(exportProfilesJson(macroState.profiles), "application/json");
    const result = await texbirdSaveFile(url, "texbird-macros.json");
    if (result.ok) setProfileStatus(message("fileSaved"));
  } catch (e) {
    setProfileStatus(message("exportFailed", e.message || e), true);
  }
}

// Fusionne le fichier : un profil du même nom est remplacé, les autres sont
// ajoutés. Les profils dont les définitions sont invalides sont ignorés.
async function importProfiles(file) {
  let entries;
  try {
    if (file.size > TEXBIRD_IMPORT_MAX_BYTES) throw new Error("file too large");
    entries = sanitizeProfiles(parseProfilesJson(await file.text()));
  } catch (e) {
    setProfileStatus(message("importInvalidFile"), true);
    return;
  }
  if (!(await mathJaxReady())) return;

  const profiles = [...macroState.profiles];
  const skipped = [];
  let imported = 0;
  for (const entry of entries) {
    if (validateMacros(entry.definitions)) {
      skipped.push(entry.name);
      continue;
    }
    const index = profiles.findIndex((p) => sameProfileName(p.name, entry.name));
    if (index >= 0) profiles[index] = { ...entry, name: profiles[index].name };
    else if (profiles.length < TEXBIRD_MAX_PROFILES) profiles.push(entry);
    else {
      skipped.push(entry.name);
      continue;
    }
    imported++;
  }
  const active = profiles.some((p) => p.name === macroState.active) ? macroState.active : profiles[0].name;
  if (!(await commitProfiles(profiles, active))) return;
  const report = [message("profilesImported", imported)];
  if (skipped.length) report.push(message("profilesSkipped", skipped.join(", ")));
  setProfileStatus(report.join(" "), skipped.length > 0);
}

// Profils modifiés ailleurs (popup ouvert en même temps) : on recharge, sauf
// si le formulaire contient des modifications, qu'on laisse en place.
async function reloadProfiles() {
  let state;
  try {
    state = await loadMacroProfiles();
  } catch (e) {
    return;
  }
  if (JSON.stringify(state) === JSON.stringify(macroState)) return;
  const dirty = profileFormDirty();
  macroState = state;
  if (!dirty) renderProfiles();
}

// --- Historique -------------------------------------------------------------

function renderRecentCount(count) {
  $("recent-count").textContent = message("recentCount", count);
  $("clear-recent").disabled = count === 0;
}

async function clearRecent() {
  try {
    await messenger.storage.local.remove("recentEquations");
    renderRecentCount(0);
  } catch (e) {
    console.error("TeXbird : effacement de l'historique impossible", e);
  }
}

// --- Raccourci clavier --------------------------------------------------------

async function showShortcut() {
  let shortcut = "";
  try {
    const commands = await messenger.commands.getAll();
    shortcut = commands.find((c) => c.name === "_execute_compose_action")?.shortcut || "";
  } catch (e) {
    // commands indisponible : on affiche le texte sans raccourci.
  }
  $("shortcut-help").textContent = shortcut
    ? message("shortcutHelp", shortcut)
    : message("shortcutUnset");
}

// --- Démarrage ----------------------------------------------------------------

(async () => {
  localize();
  showShortcut();
  const settings = await loadTexbirdSettings();
  showDefaults(settings.defaults);
  templates = settings.templates;
  renderTemplates();
  renderRecentCount(settings.recent.length);
  try {
    macroState = await loadMacroProfiles();
  } catch (e) {
    setProfileStatus(message("optionsSaveFailed", e), true);
  }
  renderProfiles();

  $("defaults-form").addEventListener("change", saveDefaults);
  $("defaults-form").addEventListener("submit", (e) => e.preventDefault());
  $("reset-defaults").addEventListener("click", resetDefaults);
  $("clear-recent").addEventListener("click", clearRecent);
  messenger.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && ("macroProfiles" in changes || "activeMacroProfile" in changes)) {
      reloadProfiles();
    }
  });
  $("profile-select").addEventListener("change", selectProfile);
  $("save-profile").addEventListener("click", saveProfile);
  $("new-profile").addEventListener("click", newProfile);
  $("delete-profile").addEventListener("click", deleteProfile);
  $("export-profiles").addEventListener("click", exportProfiles);
  $("import-profiles").addEventListener("click", () => {
    if (!refuseIfDirty()) $("import-file").click();
  });
  $("import-file").addEventListener("change", () => {
    const file = $("import-file").files[0];
    $("import-file").value = "";
    if (file) importProfiles(file);
  });
})();
