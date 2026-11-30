// SPDX-License-Identifier: GPL-3.0-or-later
// TeXbird — Copyright (C) 2026 Franck (flomine)
//
// Enregistrement de fichiers (PNG, SVG, JSON) via la page d'arrière-plan :
// le popup se ferme quand la boîte « Enregistrer sous » prend le focus.
"use strict";

function textToDataUrl(text, mime) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

// Résout { ok: true } une fois le fichier enregistré, { canceled: true } si
// l'utilisateur annule ; lève une erreur sinon.
async function texbirdSaveFile(url, filename) {
  const response = await messenger.runtime.sendMessage({
    type: "texbird-download",
    url,
    filename,
  });
  if (response?.ok || response?.canceled) return response;
  throw new Error(response?.error || "download failed");
}
