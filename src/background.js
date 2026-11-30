import { getDataSource, createPage, updatePage, findPageByUrl, sourceBlock, bookmarkBlock, textRT, stripImages } from "./notion.js";
import { extractPage, isHttp } from "./page.js";
import { getSettings, AUTO_FORM } from "./settings.js";
import { getForms, readElementsInTab, buildProperties, urlProperty, pageExtras, imageBlock, matchesUrl, pageUrl } from "./forms.js";
import { cleanUrl } from "./url.js";

const msg = (key) => chrome.i18n.getMessage(key);
// Toolbar badge colours (Chrome draws the badge, so these cannot come from the panel's CSS).
const BADGE = { busy: "#787774", error: "#d44c47", saved: "#448361" };

// The toolbar icon is handled here (not by Chrome's automatic "open the panel"): only then does the click
// grant activeTab, so the panel can read the current page even when no site is allowed permanently.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(console.error);

/* ---------- state kept in memory ----------
   chrome.sidePanel.open() only works synchronously inside the click, so what the click should do
   must be known without waiting for storage. */
const cache = { settings: null, forms: [], defaultFormId: AUTO_FORM };
async function loadCache() {
  const [settings, forms, { defaultFormId }] = await Promise.all([getSettings(), getForms(), chrome.storage.local.get("defaultFormId")]);
  Object.assign(cache, { settings, forms, defaultFormId: defaultFormId ?? AUTO_FORM });
}
loadCache();
chrome.storage.onChanged.addListener((c) => { if (c.settings || c.forms || c.defaultFormId) loadCache(); });

// Windows with an open panel: the panel keeps a port open while it is shown.
const openPanels = new Set();
chrome.runtime.onConnect.addListener((port) => {
  const m = port.name.match(/^panel:(\d+)$/);
  if (!m) return;
  const windowId = Number(m[1]);
  openPanels.add(windowId);
  port.onDisconnect.addListener(() => openPanels.delete(windowId));
});

function openPanel(tab) {
  chrome.sidePanel.open({ windowId: tab.windowId }); // must run synchronously inside the user gesture
  chrome.runtime.sendMessage({ type: "snip-refresh", tabId: tab.id }).catch(() => {}); // panel already open
}

// Chrome's own close (Chrome 141+), else the panel closes itself.
function closePanel(tab) {
  const viaMessage = () => chrome.runtime.sendMessage({ type: "snip-close", windowId: tab.windowId }).catch(() => {});
  if (chrome.sidePanel.close) chrome.sidePanel.close({ windowId: tab.windowId }).catch(viaMessage);
  else viaMessage();
  openPanels.delete(tab.windowId);
}

// Second click with "open" behaviour: the open panel saves what it shows; if it shows no form,
// save in the background with the form for this site.
async function saveFromIcon(tab) {
  const handled = await chrome.runtime.sendMessage({ type: "snip-save", windowId: tab.windowId }).catch(() => false);
  if (handled) return;
  const form = formFor(tab.url);
  if (form) runQuickSave({ menuItemId: "quick-save" }, tab, form);
  else chrome.runtime.sendMessage({ type: "snip-toast", text: msg("toastNoForm") }).catch(() => {});
}

// The form for quick saving: the chosen default, or (automatic) the one whose website matches the page.
function formFor(url) {
  const id = cache.defaultFormId;
  if (id && id !== AUTO_FORM) return cache.forms.find((f) => f.id === id) || null;
  if (id === "") return null;
  return cache.forms.find((f) => f.target && matchesUrl(f.urlPattern, url)) || null;
}

function onIconClick(tab) {
  const action = cache.settings?.iconClick || "toggle";
  if (action === "quick") {
    const form = formFor(tab.url);
    if (form) return void runQuickSave({ menuItemId: "quick-save" }, tab, form);
    return openPanel(tab); // no form for this site: show the panel instead
  }
  if (openPanels.has(tab.windowId)) {
    if (action === "toggle") return closePanel(tab);
    if (action === "open") return void saveFromIcon(tab);
  }
  openPanel(tab);
}

chrome.action.onClicked.addListener(onIconClick);

chrome.runtime.onInstalled.addListener(({ reason }) => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: "open-panel", title: msg("menuOpenPanel"), contexts: ["page", "selection", "link", "image"] });
    chrome.contextMenus.create({ id: "save-selection", title: msg("menuSaveSelection"), contexts: ["selection"] });
    chrome.contextMenus.create({ id: "save-page", title: msg("menuSavePage"), contexts: ["page"] });
    chrome.contextMenus.create({ id: "save-link", title: msg("menuSaveLink"), contexts: ["link"] });
  });
  if (reason === "install") chrome.runtime.openOptionsPage();
});

chrome.commands.onCommand.addListener((command, tab) => {
  if (!tab) return;
  if (command === "open-panel") {
    if (openPanels.has(tab.windowId)) closePanel(tab); else openPanel(tab);
  } else if (command === "quick-save") {
    const form = formFor(tab.url);
    if (form) runQuickSave({ menuItemId: "quick-save" }, tab, form);
    else openPanel(tab);
  }
});

function badge(tabId, text, color) {
  chrome.action.setBadgeText({ tabId, text });
  if (color) chrome.action.setBadgeBackgroundColor({ tabId, color });
}

const textParagraphs = (text) =>
  text.split(/\n{2,}/).map((s) => s.trim()).filter(Boolean).slice(0, 100)
    .map((s) => ({ object: "block", type: "paragraph", paragraph: { rich_text: textRT(s) } }));

// Saves with a form, without opening the panel.
async function quickSave(info, tab, form) {
  const { token } = await chrome.storage.local.get("token");
  if (!token || !form?.target) {
    chrome.runtime.openOptionsPage();
    return;
  }
  badge(tab.id, "…", BADGE.busy);
  const settings = await getSettings();
  const page = await extractPage(tab);
  let meta = page.meta;
  let blocks;
  if (info.menuItemId === "save-link") {
    meta = { ...meta, title: info.selectionText || info.linkUrl, url: info.linkUrl, description: "", image: null };
    blocks = [bookmarkBlock(info.linkUrl)];
  } else {
    let mode = info.menuItemId === "save-selection" ? "selection" : form.clip;
    if (mode === "selection" && !page.selection?.length && !info.selectionText) mode = "page";
    if (mode === "bookmark") blocks = isHttp(meta.url) ? [bookmarkBlock(meta.url)] : [];
    else if (mode === "none") blocks = [];
    else {
      blocks = mode === "selection"
        ? page.selection || textParagraphs(info.selectionText || "") // e.g. a selection inside an iframe
        : page.article;
      if (!blocks?.length) {
        if (info.menuItemId === "quick-save") blocks = []; // shop pages have no article: save the properties
        else throw new Error(msg("errNothingToSave"));
      }
      if (!settings.images) blocks = stripImages(blocks);
      if (blocks.length && settings.sourceLink && isHttp(meta.url)) blocks.unshift(sourceBlock(meta));
    }
  }

  const schema = form.target.type === "data_source"
    ? (await getDataSource(form.target.id)).properties
    : { title: { type: "title" } };
  const elements = info.menuItemId === "save-link" ? {} : await readElementsInTab(tab.id, form);
  const ctx = { meta, selectionText: info.selectionText || page.selectionText || "", elements };
  const properties = buildProperties(form, schema, ctx);
  const extras = info.menuItemId === "save-link" ? {} : pageExtras(form, ctx);

  const urlProp = form.detectExisting && form.target.type === "data_source" && urlProperty(form, schema);
  const existing = urlProp && isHttp(meta.url) ? await findPageByUrl(form.target.id, urlProp, pageUrl(meta)) : null;
  let saved;
  if (existing) saved = await updatePage(existing.id, properties, { icon: extras.icon, cover: extras.cover });
  else {
    if (extras.imageInContent) blocks.unshift(imageBlock(extras.imageUrl));
    saved = await createPage({ target: form.target, properties, blocks, cover: extras.cover, icon: extras.icon });
  }
  if (info.menuItemId !== "save-link") await markSaved(tab.id, meta.url, saved?.url);
  chrome.runtime.sendMessage({ type: "snip-toast", text: `✓ ${msg("savedTo")} ${form.name}` }).catch(() => {});
}

function runQuickSave(info, tab, form) {
  return quickSave(info, tab, form)
    .catch((e) => {
      console.error(e);
      chrome.runtime.sendMessage({ type: "snip-toast", text: e.message, error: true }).catch(() => {});
      badge(tab.id, "!", BADGE.error);
      chrome.action.setTitle({ tabId: tab.id, title: e.message });
    })
    .then(() => setTimeout(() => refreshSaved(tab.id, tab.url), 5000)); // an error badge goes back to the saved state
}

/* ---------- "saved" indicator ----------
   Pages saved from this browser are remembered (address → Notion page, last 1000), and the toolbar icon
   shows a green ✓ on them. */
const savedKey = (u) => (/^https?:\/\//i.test(u || "") ? cleanUrl(u) : null);

async function markSaved(tabId, url, notionUrl) {
  const key = savedKey(url);
  if (!key) return;
  const { saved = {} } = await chrome.storage.local.get("saved");
  delete saved[key];
  saved[key] = notionUrl || true;
  const keys = Object.keys(saved);
  for (const k of keys.slice(0, Math.max(0, keys.length - 1000))) delete saved[k];
  await chrome.storage.local.set({ saved });
  if (tabId) showSaved(tabId, true);
}

function showSaved(tabId, yes) {
  chrome.action.setBadgeText({ tabId, text: yes ? "✓" : "" }).catch(() => {});
  if (yes) chrome.action.setBadgeBackgroundColor({ tabId, color: BADGE.saved }).catch(() => {});
  chrome.action.setTitle({ tabId, title: yes ? msg("alreadySaved") : msg("actionTitle") }).catch(() => {});
}

async function refreshSaved(tabId, url) {
  const key = savedKey(url);
  if (!key) return;
  const { saved = {} } = await chrome.storage.local.get("saved");
  showSaved(tabId, !!saved[key]);
}

// The address is known for tabs Grabbit may read (or with the "tabs" permission).
chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.status === "complete" && tab.url) refreshSaved(tabId, tab.url);
});

// The panel reports its own saves.
chrome.runtime.onMessage.addListener((m, sender) => {
  if (m.type === "snip-saved") markSaved(m.tabId, m.url, m.notionUrl);
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "open-panel") {
    openPanel(tab);
    return;
  }
  const form = formFor(tab.url);
  if (!form) {
    // Nothing to save with: show the panel so a form can be picked or created.
    openPanel(tab);
    return;
  }
  runQuickSave(info, tab, form);
});
