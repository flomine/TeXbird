// SPDX-License-Identifier: GPL-3.0-or-later
// TeXbird — Copyright (C) 2026 Franck (flomine)
//
// Aide à la saisie dans le champ LaTeX : champs à remplir avec Tab,
// autocomplétion et palette de symboles. Chargé avant popup.js, qui lui donne
// les macros du profil actif et réagit à l'événement « input » du champ.
"use strict";

const TEXBIRD_MAX_COMPLETIONS = 8;

const editor = {
  src: document.getElementById("src"),
  list: document.getElementById("completion"),
  // Définitions TeX du profil actif, pour proposer ses macros.
  getMacros: () => "",
  // Appelé quand la saisie de champs commence ou se termine.
  onFieldsChange: () => {},
};

// --- Champs à remplir ----------------------------------------------------------

// Positions des champs en cours, dans l'ordre du texte. La saisie de champs se
// termine en arrivant au dernier, toujours à la fin du modèle. null : aucun.
let fieldStops = null;
let currentStop = 0;
let trackedSource = "";

function hasFields() {
  return fieldStops !== null;
}

function setFieldStops(stops) {
  fieldStops = stops;
  editor.onFieldsChange();
}

// Décale les champs après une modification du texte. Le curseur est toujours à
// la fin de ce qui vient d'être saisi : tout ce qui le suit est inchangé.
function trackFields() {
  const { src } = editor;
  const before = trackedSource;
  const after = src.value;
  trackedSource = after;
  if (!fieldStops) return;
  const caret = src.selectionEnd;
  const changeEnd = before.length - (after.length - caret);
  if (changeEnd < 0 || before.slice(changeEnd) !== after.slice(caret)) {
    setFieldStops(null);
    return;
  }
  let changeStart = 0;
  while (changeStart < Math.min(changeEnd, caret) && before[changeStart] === after[changeStart]) changeStart++;

  const delta = after.length - before.length;
  const contains = (s) => changeStart >= s.start && changeEnd <= s.end;
  const edited = contains(fieldStops[currentStop]) ? currentStop : fieldStops.findIndex(contains);
  if (edited >= 0) {
    currentStop = edited;
    fieldStops[edited].end += delta;
    for (const stop of fieldStops.slice(edited + 1)) {
      stop.start += delta;
      stop.end += delta;
    }
  } else if (fieldStops.some((s) => s.start < changeEnd && s.end > changeStart)) {
    setFieldStops(null);
  } else {
    for (const stop of fieldStops) {
      if (stop.start < changeEnd) continue;
      stop.start += delta;
      stop.end += delta;
    }
  }
}

// Passe au champ suivant (1) ou précédent (-1). Renvoie false s'il n'y en a pas :
// Tab garde alors son rôle habituel.
function moveToField(direction) {
  const { selectionStart: start, selectionEnd: end } = editor.src;
  const contains = (s) => start >= s.start && end <= s.end;
  if (start < fieldStops[0].start || end > fieldStops.at(-1).end) {
    setFieldStops(null);
    return false;
  }
  let next;
  if (contains(fieldStops[currentStop])) {
    next = currentStop + direction;
  } else if (direction > 0) {
    next = fieldStops.findIndex((s) => s.start >= end);
  } else {
    next = fieldStops.findLastIndex((s) => s.end <= start);
  }
  if (!fieldStops[next]) return false;
  selectField(next);
  return true;
}

function selectField(index) {
  currentStop = index;
  const { start, end } = fieldStops[index];
  editor.src.setSelectionRange(start, end);
  if (index === fieldStops.length - 1) setFieldStops(null);
}

// Remplace une partie de la source en gardant Ctrl+Z utilisable dans le champ.
function replaceSource(start, end, text) {
  const { src } = editor;
  src.focus();
  src.setSelectionRange(start, end);
  if (!document.execCommand("insertText", false, text)) {
    src.setRangeText(text, start, end, "end");
    src.dispatchEvent(new Event("input", { bubbles: true }));
  }
}

// Insère un modèle et sélectionne son premier champ. Inséré dans un champ en
// cours, ses champs prennent place avant les suivants.
function insertSnippet(start, end, snippet) {
  const { text, fields } = parseSnippet(snippet);
  replaceSource(start, end, text);
  hideCompletion();
  if (fields.length === 0) return;
  const textEnd = start + text.length;
  const stops = fields.map((f) => ({ start: start + f.start, end: start + f.end }));
  if (stops.at(-1).end !== textEnd) stops.push({ start: textEnd, end: textEnd });
  const outer = fieldStops?.[currentStop];
  if (outer && start >= outer.start && textEnd <= outer.end) {
    fieldStops.splice(currentStop, 1, ...stops);
  } else {
    currentStop = 0;
    setFieldStops(stops);
  }
  selectField(currentStop);
}

// --- Autocomplétion --------------------------------------------------------------

let completion = null; // { items, selected, start, end, typed }
let mathJaxNames = null;

// Commandes et environnements connus de MathJax, avec leur caractère s'ils en
// ont un. La première table qui définit un nom l'emporte, comme au rendu.
function readMathJaxNames() {
  const names = { macro: new Map(), environment: new Map() };
  const { handlers } = MathJax.startup.document.inputJax[0].parseOptions;
  for (const [kind, found] of Object.entries(names)) {
    for (const { item } of handlers.get(kind)._configuration) {
      // Macros définies par l'utilisateur : lues dans le profil actif.
      if (!item.map || /^new-/.test(item.name)) continue;
      for (const [key, symbol] of item.map) {
        const name = key.replace(/^\\/, "");
        if (!/^[A-Za-z]+\*?$/.test(name) || (kind === "macro" && name.endsWith("*"))) continue;
        if (!found.has(name)) found.set(name, typeof symbol.char === "string" ? symbol.char : "");
      }
    }
  }
  return names;
}

function knownNames(kind) {
  if (!mathJaxNames) {
    try {
      mathJaxNames = readMathJaxNames();
    } catch (e) {
      // MathJax démarre encore : les commandes courantes suffisent.
      const common = kind === "macro" ? TEXBIRD_COMMON_COMMANDS : TEXBIRD_COMMON_ENVIRONMENTS;
      return new Map(common.map((name) => [name, ""]));
    }
  }
  return mathJaxNames[kind];
}

// Nom en cours de saisie juste avant le curseur, ou null.
function typedName() {
  const { value, selectionStart: caret, selectionEnd } = editor.src;
  if (caret !== selectionEnd || /[A-Za-z]/.test(value[caret] ?? "")) return null;
  const before = value.slice(0, caret);
  const match = /(\\+)begin\{([A-Za-z]*\*?)$/.exec(before) ?? /(\\+)([A-Za-z]+)$/.exec(before);
  // Un nombre pair de « \ » est un saut de ligne, pas une commande.
  if (!match || match[1].length % 2 === 0) return null;
  const typed = match[2];
  return {
    kind: match[0].includes("{") ? "environment" : "macro",
    typed,
    start: caret - typed.length,
    end: caret,
  };
}

function findCompletions(kind, typed) {
  const common = kind === "macro" ? TEXBIRD_COMMON_COMMANDS : TEXBIRD_COMMON_ENVIRONMENTS;
  const own = definedNames(editor.getMacros())[kind];
  const names = new Map([...knownNames(kind), ...[...own.keys()].map((name) => [name, ""])]);
  const lower = typed.toLowerCase();
  const items = [];
  for (const [name, char] of names) {
    if (!name.toLowerCase().startsWith(lower)) continue;
    const rank = common.indexOf(name);
    items.push({
      kind,
      name,
      char,
      args: own.get(name) ?? (kind === "macro" ? TEXBIRD_COMMAND_ARGS : TEXBIRD_ENVIRONMENT_ARGS)[name] ?? 0,
      // Nom exact, même casse, macros de l'utilisateur, courantes, puis les autres.
      order: [name !== typed, !name.startsWith(typed), !own.has(name), rank < 0, rank, name.length].map(Number),
    });
  }
  items.sort((a, b) => {
    const i = a.order.findIndex((n, k) => n !== b.order[k]);
    return i < 0 ? a.name.localeCompare(b.name) : a.order[i] - b.order[i];
  });
  return items.slice(0, TEXBIRD_MAX_COMPLETIONS);
}

// Rien à compléter : le nom est déjà entier et n'attend pas d'argument.
function isComplete(item, typed) {
  return item.kind === "macro" && item.name === typed && item.args === 0 && item.name !== "begin";
}

function updateCompletion() {
  const context = typedName();
  const items = context ? findCompletions(context.kind, context.typed) : [];
  if (items.length === 0 || (items.length === 1 && isComplete(items[0], context.typed))) {
    hideCompletion();
    return;
  }
  completion = { ...context, items, selected: 0 };
  editor.list.replaceChildren(
    ...items.map((item, i) => {
      const option = document.createElement("li");
      option.id = `completion-${i}`;
      option.setAttribute("role", "option");
      const char = document.createElement("span");
      char.className = "completion-char";
      char.textContent = item.char;
      const name = document.createElement("code");
      name.textContent = (item.kind === "macro" ? "\\" : "") + item.name;
      option.append(name, char);
      // Le champ garde le focus pendant le clic.
      option.addEventListener("mousedown", (e) => e.preventDefault());
      option.addEventListener("click", () => acceptCompletion(i));
      return option;
    })
  );
  editor.list.hidden = false;
  selectCompletion(0);
}

function selectCompletion(index) {
  completion.selected = (index + completion.items.length) % completion.items.length;
  [...editor.list.children].forEach((option, i) => {
    option.setAttribute("aria-selected", String(i === completion.selected));
  });
  editor.src.setAttribute("aria-activedescendant", `completion-${completion.selected}`);
}

function hideCompletion() {
  completion = null;
  editor.list.hidden = true;
  editor.src.removeAttribute("aria-activedescendant");
}

function acceptCompletion(index) {
  const { items, start, end } = completion;
  const { kind, name, args } = items[index];
  const next = editor.src.value[end];
  if (kind === "environment") {
    // « \begin{…} » déjà fermé : on ne remplace que le nom.
    insertSnippet(start, end, next === "}" ? name : `${name}}${"{}".repeat(args)} #{} \\end{${name}}`);
  } else if (name === "begin") {
    replaceSource(start, end, next === "{" ? name : "begin{");
    updateCompletion();
  } else {
    insertSnippet(start, end, next === "{" ? name : name + "{}".repeat(args));
  }
}

// Renvoie true si la touche a été utilisée par la liste.
function completionKey(e) {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    selectCompletion(completion.selected + (e.key === "ArrowDown" ? 1 : -1));
    return true;
  }
  if (e.key === "Enter" || (e.key === "Tab" && !e.shiftKey)) {
    const item = completion.items[completion.selected];
    if (!isComplete(item, completion.typed)) {
      acceptCompletion(completion.selected);
      return true;
    }
    // Nom déjà entier : Entrée va à la ligne, Tab passe au champ suivant.
    hideCompletion();
    return e.key === "Tab" && !hasFields();
  }
  if (["ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown", "Tab"].includes(e.key)) hideCompletion();
  return false;
}

editor.src.addEventListener("input", () => {
  trackFields();
  updateCompletion();
});
editor.src.addEventListener("keydown", (e) => {
  if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
  if ((completion && completionKey(e)) || (e.key === "Tab" && hasFields() && moveToField(e.shiftKey ? -1 : 1))) {
    e.preventDefault();
  }
});
editor.src.addEventListener("click", hideCompletion);
editor.src.addEventListener("blur", hideCompletion);

// Remplace toute la source (équation récente, modifiée ou restaurée).
function setSource(latex) {
  editor.src.value = latex;
  trackedSource = latex;
  if (hasFields()) setFieldStops(null);
  hideCompletion();
}

// --- Palette de symboles -----------------------------------------------------------

function showSymbols(category) {
  for (const tab of document.getElementById("palette-tabs").children) {
    tab.setAttribute("aria-pressed", String(tab.dataset.category === category.id));
  }
  document.getElementById("palette-symbols").replaceChildren(
    ...category.symbols.map(({ char, latex }) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = char;
      button.title = latex;
      button.setAttribute("aria-label", latex);
      button.addEventListener("click", () => {
        const { value, selectionStart, selectionEnd } = editor.src;
        // L'espace évite que la lettre suivante se colle au nom de la commande.
        const space = /^\s/.test(value.slice(selectionEnd)) ? "" : " ";
        insertSnippet(selectionStart, selectionEnd, latex + space);
      });
      return button;
    })
  );
}

function setupPalette(label) {
  document.getElementById("palette-tabs").replaceChildren(
    ...TEXBIRD_SYMBOLS.map((category) => {
      const tab = document.createElement("button");
      tab.type = "button";
      tab.dataset.category = category.id;
      tab.textContent = category.icon;
      tab.title = label(category.id);
      tab.setAttribute("aria-label", tab.title);
      tab.addEventListener("click", () => showSymbols(category));
      return tab;
    })
  );
  showSymbols(TEXBIRD_SYMBOLS[0]);
  const toggle = document.getElementById("toggle-palette");
  toggle.addEventListener("click", () => {
    const palette = document.getElementById("palette");
    palette.hidden = !palette.hidden;
    toggle.setAttribute("aria-expanded", String(!palette.hidden));
    editor.src.focus();
  });
}
