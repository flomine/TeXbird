// SPDX-License-Identifier: GPL-3.0-or-later
// TeXbird — Copyright (C) 2026 Franck (flomine)
//
// Enregistre un compose script dans chaque fenêtre de composition.
// Il reçoit les images générées par le popup et les insère au curseur.

const COMPOSE_SCRIPT = {
  id: "texbird-compose-insert",
  js: ["compose-script.js"],
  runAt: "document_end",
};

async function registerComposeScript() {
  try {
    const existing = await messenger.scripting.compose.getRegisteredScripts();
    if (existing.some((s) => s.id === COMPOSE_SCRIPT.id)) {
      return; // déjà enregistré (persiste entre redémarrages)
    }
  } catch (e) {
    // getRegisteredScripts peut échouer sur de très vieilles versions : on tente l'enregistrement quand même.
  }
  try {
    await messenger.scripting.compose.registerScripts([COMPOSE_SCRIPT]);
  } catch (e) {
    console.error("TeXbird : échec de l'enregistrement du compose script", e);
  }
}

registerComposeScript();
messenger.runtime.onInstalled.addListener(registerComposeScript);
messenger.runtime.onStartup.addListener(registerComposeScript);

// --- Menu contextuel du corps du message -----------------------------------

const MENU_ID = "texbird-open-popup";

async function createMenus() {
  try {
    await messenger.menus.removeAll();
    messenger.menus.create({
      id: MENU_ID,
      title: messenger.i18n.getMessage("contextMenuTitle"),
      contexts: ["compose_body"],
    });
  } catch (e) {
    console.error("TeXbird : échec de la création du menu contextuel", e);
  }
}

// Le compose script mémorise l'équation sous le clic droit : le popup s'ouvre
// alors en mode remplacement, comme après un clic gauche sur l'équation.
messenger.menus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== MENU_ID) return;
  // openPopup doit être appelé directement dans le gestionnaire (action utilisateur).
  messenger.composeAction.openPopup(tab ? { windowId: tab.windowId } : undefined)
    .catch((e) => console.error("TeXbird : impossible d'ouvrir le popup", e));
});

messenger.runtime.onInstalled.addListener(createMenus);
messenger.runtime.onStartup.addListener(createMenus);

// --- Enregistrement de fichiers (export PNG/SVG, profils JSON) --------------
//
// downloads.download refuse les URL data: : le popup envoie une URL data:,
// convertie ici en URL blob:. Ce blob vit tant que la page d'arrière-plan
// vit ; or elle peut être suspendue pendant que la boîte « Enregistrer sous »
// est ouverte. Un appel d'API toutes les 10 s la garde éveillée jusqu'à la
// fin du téléchargement.

const DOWNLOAD_URL = /^data:(image\/png|image\/svg\+xml|application\/json);base64,([A-Za-z0-9+/]*={0,2})$/;
const DOWNLOAD_NAME = /^[\w-]+\.(png|svg|json)$/;
const DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000;

let pendingDownloads = 0;
let keepAliveTimer = null;

function holdBackground() {
  if (pendingDownloads++ === 0) {
    keepAliveTimer = setInterval(() => messenger.runtime.getPlatformInfo(), 10000);
  }
}

function releaseBackground() {
  if (--pendingDownloads === 0) {
    clearInterval(keepAliveTimer);
    keepAliveTimer = null;
  }
}

// Se résout avec l'état final du téléchargement `id` ("complete" ou
// "interrupted"), ou "in_progress" s'il dure plus de DOWNLOAD_TIMEOUT_MS.
function downloadFinished(id) {
  return new Promise((resolve) => {
    const done = (state) => {
      clearTimeout(timer);
      messenger.downloads.onChanged.removeListener(onChanged);
      resolve(state);
    };
    const onChanged = (delta) => {
      if (delta.id === id && ["complete", "interrupted"].includes(delta.state?.current)) {
        done(delta.state.current);
      }
    };
    const timer = setTimeout(() => done("in_progress"), DOWNLOAD_TIMEOUT_MS);
    messenger.downloads.onChanged.addListener(onChanged);
    // Le téléchargement a pu finir avant la pose de l'écouteur.
    messenger.downloads.search({ id }).then(([item]) => {
      if (item && item.state !== "in_progress") done(item.state);
    }, () => {});
  });
}

function dataUrlToBlob(dataUrl) {
  const [, type, base64] = DOWNLOAD_URL.exec(dataUrl);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type });
}

async function saveFile(dataUrl, filename) {
  const url = URL.createObjectURL(dataUrlToBlob(dataUrl));
  holdBackground();
  try {
    const id = await messenger.downloads.download({
      url,
      filename,
      saveAs: true,
      conflictAction: "uniquify",
    });
    const state = await downloadFinished(id);
    if (state !== "interrupted") return { ok: true };
    const [item] = await messenger.downloads.search({ id });
    return { ok: false, error: item?.error || "download interrupted" };
  } catch (e) {
    return /cancel/i.test(e?.message)
      ? { ok: false, canceled: true }
      : { ok: false, error: e?.message || String(e) };
  } finally {
    URL.revokeObjectURL(url);
    releaseBackground();
  }
}

messenger.runtime.onMessage.addListener((msg) => {
  if (msg?.type !== "texbird-download") return undefined;
  if (typeof msg.url !== "string" || !DOWNLOAD_URL.test(msg.url) ||
      typeof msg.filename !== "string" || !DOWNLOAD_NAME.test(msg.filename)) {
    return Promise.resolve({ ok: false, error: "unsupported file" });
  }
  return saveFile(msg.url, msg.filename);
});

// --- Passage d'un message en texte brut au HTML -------------------------------
//
// Thunderbird ne sait pas changer le format d'une fenêtre de rédaction ouverte :
// on en ouvre une copie en HTML, puis on ferme l'originale. C'est fait ici car
// le popup se ferme dès que la nouvelle fenêtre prend le focus.

const COPIED_DETAILS = [
  "identityId", "from", "to", "cc", "bcc", "replyTo", "followupTo", "newsgroups", "subject",
  "customHeaders", "priority", "returnReceipt", "deliveryStatusNotification",
  "attachVCard", "attachPublicPGPKey", "selectedEncryptionTechnology",
  "additionalFccFolderId", "overrideDefaultFccFolderId",
];

async function reopenAsHtml(tabId, body) {
  const source = await messenger.compose.getComposeDetails(tabId);
  // Une réponse copiée perdrait son lien avec le message d'origine.
  if (!source.isPlainText || source.type !== "new") throw new Error("unsupported message");
  const details = { isPlainText: false, body };
  for (const key of COPIED_DETAILS) {
    if (source[key] !== undefined && source[key] !== null) details[key] = source[key];
  }
  const attachments = await messenger.compose.listAttachments(tabId);
  details.attachments = attachments.map(({ id, name }) => ({ id, name }));

  const copy = await messenger.compose.beginNew(details);
  // Ne ferme l'original que si la copie est complète.
  const check = await messenger.compose.getComposeDetails(copy.id);
  const copied = await messenger.compose.listAttachments(copy.id);
  if (check.isPlainText || !check.body.includes("data-texbird") || copied.length !== attachments.length) {
    throw new Error("incomplete copy");
  }
  // La copie doit proposer l'enregistrement à la fermeture, pas l'original.
  await messenger.compose.setComposeDetails(copy.id, { isModified: true });
  await messenger.compose.setComposeDetails(tabId, { isModified: false });
  await messenger.tabs.remove(tabId);
}

messenger.runtime.onMessage.addListener((msg) => {
  if (msg?.type !== "texbird-reopen-html") return undefined;
  return reopenAsHtml(msg.tabId, msg.body).then(
    () => ({ ok: true }),
    (e) => {
      console.error("TeXbird : passage en HTML impossible", e);
      return { ok: false, error: e?.message || String(e) };
    }
  );
});
