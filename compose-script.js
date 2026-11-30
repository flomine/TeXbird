// SPDX-License-Identifier: GPL-3.0-or-later
// TeXbird — Copyright (C) 2026 Franck (flomine)
//
// S'exécute dans le document de la fenêtre de composition.
// Écoute les messages du popup et insère l'image de l'équation au curseur.

(() => {
  if (window.__texbirdReady) return;
  window.__texbirdReady = true;
  let selectedEquation = null;

  // Conteneur centré d'une équation en bloc.
  const BLOCK_SELECTOR = 'div[data-texbird-block="1"]';
  // Éléments qui peuvent contenir un <div> : une équation en bloc y est posée
  // directement ; ailleurs (paragraphe, span…), on coupe l'élément en deux.
  const FLOW_CONTAINERS = new Set(["BODY", "DIV", "BLOCKQUOTE", "LI", "TD", "TH"]);

  // Clic gauche ou droit : le menu contextuel ouvre aussi le popup en mode édition.
  function trackEquation(event) {
    const target = event.target instanceof Element ? event.target : null;
    selectedEquation = target?.closest('img[data-texbird="1"][data-latex]') || null;
  }
  document.addEventListener("click", trackEquation, true);
  document.addEventListener("contextmenu", trackEquation, true);

  function buildImg(data) {
    const img = document.createElement("img");
    img.src = data.src;
    img.alt = data.alt || "";
    // On conserve la source LaTeX : accessibilité + ré-édition future possible.
    img.setAttribute("data-latex", data.latex || "");
    img.setAttribute("data-texbird", "1");
    if (data.mode) img.setAttribute("data-mode", data.mode);
    if (data.width) img.setAttribute("width", data.width);
    if (data.height) img.setAttribute("height", data.height);
    img.style.verticalAlign = data.vAlign || "middle";
    return img;
  }

  // Une équation en bloc est centrée sur sa propre ligne.
  function buildNode(data) {
    const img = buildImg(data);
    if (data.mode !== "display") return img;
    const block = document.createElement("div");
    block.setAttribute("data-texbird-block", "1");
    block.style.textAlign = "center";
    block.append(img);
    return block;
  }

  // Le nœud à remplacer : l'image, ou son conteneur centré.
  function equationBox(img) {
    const parent = img.parentElement;
    return parent?.matches(BLOCK_SELECTOR) ? parent : img;
  }

  function isEmpty(node) {
    if (node.nodeType === Node.TEXT_NODE) return node.data === "";
    return node.nodeType === Node.ELEMENT_NODE &&
      node.textContent === "" && !node.querySelector("img, br");
  }

  // Pose un bloc au point `range` (replié) et renvoie le nœud devant lequel
  // placer le curseur. Si le point est dans un paragraphe ou un élément en
  // ligne, celui-ci est coupé : le bloc s'insère entre les deux moitiés.
  function insertBlock(block, range) {
    let host = range.startContainer;
    if (host.nodeType !== Node.ELEMENT_NODE) host = host.parentNode;
    let child = null;
    while (host && !FLOW_CONTAINERS.has(host.nodeName) && host.parentNode) {
      child = host;
      host = host.parentNode;
    }
    if (!child && range.startContainer.nodeType === Node.TEXT_NODE) {
      child = range.startContainer;
    }

    if (!child) {
      range.insertNode(block);
    } else {
      // Moitié droite de `child`, extraite avec ses éléments parents clonés.
      const tail = document.createRange();
      tail.setStart(range.startContainer, range.startOffset);
      tail.setEndAfter(child);
      const rest = tail.extractContents();
      child.after(block);
      block.after(rest);
      if (isEmpty(child)) child.remove();
      const next = block.nextSibling;
      if (next && isEmpty(next)) {
        if (next.nodeName === "P") next.append(document.createElement("br"));
        else next.remove();
      }
    }

    // Toujours une ligne après le bloc, pour pouvoir continuer à écrire.
    if (!block.nextSibling) block.after(document.createElement("br"));
    return block.nextSibling;
  }

  function placeCaret(setPosition) {
    const range = document.createRange();
    setPosition(range);
    range.collapse(true);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }

  function insertAtRange(node, range) {
    if (node.nodeName === "DIV") {
      const next = insertBlock(node, range);
      placeCaret((r) => {
        if (next.nodeName === "P") r.setStart(next, 0);
        else r.setStartBefore(next);
      });
    } else {
      range.insertNode(node);
      placeCaret((r) => r.setStartAfter(node));
    }
  }

  function insertAtCaret(node) {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      const range = sel.getRangeAt(0);
      range.deleteContents();
      insertAtRange(node, range);
    } else {
      document.body.appendChild(node);
    }
  }

  function replaceEquation(img, node) {
    const box = equationBox(img);
    const range = document.createRange();
    range.setStartBefore(box);
    range.collapse(true);
    box.remove();
    insertAtRange(node, range);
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
      const connected = Boolean(selectedEquation?.isConnected);
      const latex = connected ? selectedEquation.getAttribute("data-latex") : null;
      const mode = connected ? selectedEquation.getAttribute("data-mode") : null;
      let style = null;
      try {
        style = textStyle();
      } catch (e) {
        // Style indisponible : le popup garde ses propres réglages.
      }
      return Promise.resolve({ ok: true, latex, mode, textStyle: style });
    }

    if (message.type !== "texbird-insert") return false;

    try {
      const node = buildNode(message.data);
      const image = node.nodeName === "IMG" ? node : node.querySelector("img");
      if (message.replaceSelected) {
        if (!selectedEquation?.isConnected) {
          return Promise.resolve({ ok: false, error: "Selected equation is no longer available" });
        }
        replaceEquation(selectedEquation, node);
        selectedEquation = image;
      } else {
        insertAtCaret(node);
      }
      return Promise.resolve({ ok: true });
    } catch (e) {
      return Promise.resolve({ ok: false, error: String(e) });
    }
  });
})();
