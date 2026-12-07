// SPDX-License-Identifier: GPL-3.0-or-later
// TeXbird — Copyright (C) 2026 Franck (flomine)
//
// S'exécute dans le document de la fenêtre de composition.
// Écoute les messages du popup et insère l'image de l'équation au curseur.

(() => {
  if (window.__texbirdReady) return;
  window.__texbirdReady = true;
  let selectedEquation = null;

  let listedEquations = [];

  const EQUATION_SELECTOR = 'img[data-texbird="1"][data-latex]';
  // Conteneur centré d'une équation en bloc.
  const BLOCK_SELECTOR = 'div[data-texbird-block="1"]';
  // Texte cité ou transféré : on ne restyle pas les équations des autres.
  const QUOTE_SELECTOR = 'blockquote[type="cite"], .moz-forward-container';
  // Éléments où une équation en bloc est posée directement ; ailleurs
  // (paragraphe, titre…), l'éditeur coupe l'élément en deux.
  const FLOW_CONTAINERS = new Set(["BODY", "DIV", "BLOCKQUOTE", "LI", "TD", "TH"]);
  const SPLIT_BLOCKS = /^(P|PRE|H[1-6]|ADDRESS)$/;

  // Clic gauche ou droit : le menu contextuel ouvre aussi le popup en mode édition.
  function trackEquation(event) {
    const target = event.target instanceof Element ? event.target : null;
    selectedEquation = target?.closest(EQUATION_SELECTOR) || null;
  }
  document.addEventListener("click", trackEquation, true);
  document.addEventListener("contextmenu", trackEquation, true);
  // Dès que l'on tape ou déplace le curseur, l'équation n'est plus sélectionnée.
  // Les raccourcis (dont celui qui ouvre le popup) n'y changent rien.
  document.addEventListener("keydown", (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (["Shift", "Alt", "Control", "Meta", "ContextMenu", "F10"].includes(event.key)) return;
    selectedEquation = null;
  }, true);

  // Le nœud à remplacer : l'image, ou son conteneur centré.
  function equationBox(img) {
    const parent = img.parentElement;
    return parent?.matches(BLOCK_SELECTOR) ? parent : img;
  }

  // --- Insertion annulable --------------------------------------------------
  //
  // Toute modification passe par une seule commande insertHTML de l'éditeur :
  // Ctrl+Z l'annule d'un coup. Une modification directe du DOM échapperait à
  // l'historique d'annulation, et pourrait le corrompre.

  function selectRange(range) {
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }

  function selectNode(node) {
    const range = document.createRange();
    range.selectNode(node);
    selectRange(range);
  }

  function currentRange() {
    const selection = window.getSelection();
    if (selection.rangeCount === 0) {
      const range = document.createRange();
      range.selectNodeContents(document.body);
      range.collapse(false);
      selectRange(range);
    }
    return selection.getRangeAt(0);
  }

  // Remplace la sélection par `html` et renvoie l'image insérée. Lève une
  // erreur seulement si rien n'a été modifié : le popup tente alors son repli.
  function insertHtml(html) {
    const before = new Set(document.querySelectorAll(EQUATION_SELECTOR));
    if (!document.execCommand("insertHTML", false, html)) {
      throw new Error("The editor refused the insertion");
    }
    return [...document.querySelectorAll(EQUATION_SELECTOR)].find((i) => !before.has(i)) || null;
  }

  // Aucun contenu visible entre les deux points (un <br> final ne compte pas) ?
  function isBlank(startNode, startOffset, endNode, endOffset) {
    const range = document.createRange();
    range.setStart(startNode, startOffset);
    range.setEnd(endNode, endOffset);
    const content = range.cloneContents();
    return content.textContent.trim() === "" &&
      !content.querySelector("img, table, hr, " + BLOCK_SELECTOR + ", .moz-signature") &&
      content.querySelectorAll("br").length <= 1;
  }

  // Insère une équation en bloc, centrée sur sa propre ligne, à la place de la
  // sélection, et place le curseur sur la ligne suivante.
  function insertBlock(imgHtml) {
    const range = currentRange();
    let scope = range.endContainer;
    while (scope.parentNode && !FLOW_CONTAINERS.has(scope.nodeName) && !SPLIT_BLOCKS.test(scope.nodeName)) {
      scope = scope.parentNode;
    }
    const splits = SPLIT_BLOCKS.test(scope.nodeName);

    let html = `<div data-texbird-block="1" style="text-align: center;">${imgHtml}</div>`;
    // En fin de paragraphe ou de message, il faut une ligne pour continuer à
    // écrire ; l'éditeur ajoute lui-même le <br> qui la rend visible.
    if (isBlank(range.endContainer, range.endOffset, scope, scope.childNodes.length)) {
      html += splits ? "<p></p>" : "<div></div>";
      // Paragraphe sans autre contenu : on le remplace au lieu de le couper.
      if (splits && scope.contains(range.startContainer) &&
          isBlank(scope, 0, range.startContainer, range.startOffset)) {
        selectNode(scope);
      }
    }
    const image = insertHtml(html);
    caretAfterBlock(image);
    return image;
  }

  function caretAfterBlock(image) {
    const next = image && equationBox(image).nextSibling;
    if (!next) return;
    const range = document.createRange();
    if (next.nodeType === Node.TEXT_NODE || next.nodeName === "P" ||
        (next.nodeName === "DIV" && next.attributes.length === 0)) {
      range.setStart(next, 0);
    } else {
      range.setStartBefore(next);
    }
    range.collapse(true);
    selectRange(range);
  }

  function replaceEquation(img, imgHtml, mode) {
    const box = equationBox(img);
    if (mode === "display") {
      if (box === img) {
        selectNode(img);
        return insertBlock(imgHtml);
      }
      selectNode(img);
      const image = insertHtml(imgHtml);
      caretAfterBlock(image);
      return image;
    }
    const inParagraphs = box !== img &&
      [box.previousElementSibling, box.nextElementSibling].some((e) => e?.nodeName === "P");
    selectNode(box);
    return insertHtml(inParagraphs ? `<p>${imgHtml}</p>` : imgHtml);
  }

  // --- Toutes les équations du message --------------------------------------

  function ownEquations() {
    return [...document.querySelectorAll(EQUATION_SELECTOR)].filter((i) => !i.closest(QUOTE_SELECTOR));
  }

  // Réglages enregistrés sur l'équation (absents avant la 0.6) ; le popup les
  // valide, car un message reçu peut contenir n'importe quoi.
  function describe(img) {
    return {
      latex: img.getAttribute("data-latex"),
      mode: img.getAttribute("data-mode"),
      color: img.getAttribute("data-color"),
      size: img.getAttribute("data-size"),
      scale: img.getAttribute("data-scale"),
      background: img.getAttribute("data-background"),
      matchText: img.getAttribute("data-match") === "1",
    };
  }

  // Remplace des équations de `listedEquations` sans déplacer le curseur.
  function restyle(items) {
    const selection = window.getSelection();
    const caret = selection.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
    let count = 0;
    for (const { index, html } of items) {
      const img = listedEquations[index];
      if (!img?.isConnected) continue;
      selectNode(img);
      const image = insertHtml(html);
      if (selectedEquation === img) selectedEquation = image;
      count++;
    }
    listedEquations = [];
    if (caret) selectRange(caret);
    return count;
  }

  // --- Message en texte brut -> HTML ----------------------------------------

  function plainToHtml(fragment) {
    let text = "";
    const walk = (node) => {
      if (node.nodeType === Node.TEXT_NODE) text += node.data;
      else if (node.nodeName === "BR") text += "\n";
      else {
        const block = /^(DIV|P|PRE|BLOCKQUOTE)$/.test(node.nodeName);
        if (block && text && !text.endsWith("\n")) text += "\n";
        node.childNodes.forEach(walk);
        if (block && text && !text.endsWith("\n")) text += "\n";
      }
    };
    walk(fragment);
    const el = document.createElement("div");
    el.textContent = text;
    return el.innerHTML
      .replace(/\t/g, "    ")
      .replace(/^ | (?= )/gm, "&nbsp;")
      .replace(/\r?\n/g, "<br>");
  }

  // Corps HTML équivalent au message en texte brut, équation comprise.
  function htmlBodyWith(equationHtml) {
    const caret = currentRange();
    const before = document.createRange();
    before.setStart(document.body, 0);
    before.setEnd(caret.startContainer, caret.startOffset);
    const after = document.createRange();
    after.setStart(caret.endContainer, caret.endOffset);
    after.setEnd(document.body, document.body.childNodes.length);
    return plainToHtml(before.cloneContents()) + equationHtml + plainToHtml(after.cloneContents());
  }

  // --- Style du texte au curseur ------------------------------------------

  function cssColorToHex(value) {
    const m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(value || "");
    if (!m) return null;
    return "#" + m.slice(1, 4)
      .map((n) => Math.min(255, Number(n)).toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase();
  }

  // Taille (px) et couleur du texte autour du curseur, ou de l'équation
  // sélectionnée, pour qu'une équation en ligne s'y fonde.
  function textStyle() {
    let node = selectedEquation?.isConnected ? equationBox(selectedEquation).parentNode : null;
    if (!node) {
      const sel = window.getSelection();
      node = sel?.rangeCount ? sel.getRangeAt(0).startContainer : document.body;
    }
    if (node && node.nodeType !== Node.ELEMENT_NODE) node = node.parentElement;
    if (!(node instanceof Element)) return null;
    const style = getComputedStyle(node);
    const fontSize = parseFloat(style.fontSize);
    return {
      fontSize: Number.isFinite(fontSize) ? fontSize : null,
      color: cssColorToHex(style.color),
    };
  }

  messenger.runtime.onMessage.addListener((message) => {
    if (!message) {
      return false;
    }

    if (message.type === "texbird-get-selected-equation") {
      const equation = selectedEquation?.isConnected ? describe(selectedEquation) : null;
      let style = null;
      try {
        style = textStyle();
      } catch (e) {
        // Style indisponible : le popup garde ses propres réglages.
      }
      return Promise.resolve({
        ok: true,
        equation,
        textStyle: style,
        equationCount: ownEquations().length,
      });
    }

    if (message.type === "texbird-list-equations") {
      listedEquations = ownEquations();
      return Promise.resolve({ ok: true, equations: listedEquations.map(describe) });
    }

    try {
      switch (message.type) {
        case "texbird-insert":
          if (!message.replaceSelected) {
            if (message.mode === "display") insertBlock(message.html);
            else {
              currentRange();
              insertHtml(message.html);
            }
          } else if (selectedEquation?.isConnected) {
            selectedEquation = replaceEquation(selectedEquation, message.html, message.mode);
          } else {
            return Promise.resolve({ ok: false, error: "Selected equation is no longer available" });
          }
          return Promise.resolve({ ok: true });
        case "texbird-restyle":
          return Promise.resolve({ ok: true, count: restyle(message.items) });
        case "texbird-html-body":
          return Promise.resolve({ ok: true, body: htmlBodyWith(message.html) });
        default:
          return false;
      }
    } catch (e) {
      return Promise.resolve({ ok: false, error: String(e) });
    }
  });
})();
