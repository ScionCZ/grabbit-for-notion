import { notion } from "../src/notion.js";
import { getSettings, setSetting, AUTO_FORM } from "../src/settings.js";
import { initTheme } from "../src/theme.js";
import { getForms } from "../src/forms.js";
import { t, localize } from "../src/i18n.js";

const $ = (s) => document.querySelector(s);
const ALL_URLS = { origins: ["<all_urls>"] };

function status(node, text, kind = "") {
  node.className = "status " + kind;
  node.textContent = text;
}

localize(document);
initTheme();
document.title = t("extName");

/* ---------- tabs: Access | Behaviour | Appearance | Guide (the hash picks one, e.g. #guide) ---------- */

const TABS = ["access", "behaviour", "appearance", "guide"];
function showTab(name) {
  if (!TABS.includes(name)) name = "access";
  for (const tab of TABS) {
    $("#pane-" + tab).hidden = tab !== name;
    document.querySelector(`[data-tab="${tab}"]`).setAttribute("aria-selected", String(tab === name));
  }
  history.replaceState(null, "", "#" + name);
}
document.querySelectorAll("[data-tab]").forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));
showTab(location.hash.slice(1));
window.addEventListener("hashchange", () => showTab(location.hash.slice(1)));
/* ---------- token ---------- */

const store = await chrome.storage.local.get(["token", "defaultFormId"]);
$("#token").value = store.token || "";

$("#toggleToken").onclick = () => {
  const input = $("#token");
  input.type = input.type === "password" ? "text" : "password";
  $("#toggleToken").textContent = t(input.type === "password" ? "optShow" : "optHide");
};

async function testToken() {
  const token = $("#token").value.trim();
  const s = $("#tokenStatus");
  if (!token) {
    await chrome.storage.local.remove("token");
    return status(s, t("errNoToken"), "error");
  }
  status(s, t("loading"), "busy");
  try {
    const me = await notion("/users/me", { token });
    await chrome.storage.local.set({ token });
    status(s, "✓ " + t("optConnected", [me.bot?.workspace_name || me.name || "Notion"]), "ok");
  } catch (e) {
    status(s, e.message, "error");
  }
}
$("#test").onclick = testToken;
$("#token").onkeydown = (e) => e.key === "Enter" && testToken();

/* ---------- access to pages ---------- */

// Access is optional: all sites, or only the sites listed here ("*://*.amazon.de/*").
const siteName = (origin) => origin.replace(/^\*:\/\/\*\./, "").replace(/^[a-z*]+:\/\//, "").replace(/\/\*$/, "");
const toPattern = (input) => {
  const host = input.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/[/?#].*$/, "")
    .replace(/^\*\./, "").replace(/^www\./, "");
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? `*://*.${host}/*` : null;
};

async function renderPerm() {
  const { origins = [] } = await chrome.permissions.getAll();
  const sites = origins.filter((o) => o !== "<all_urls>" && !o.includes("api.notion.com"));
  const all = origins.includes("<all_urls>");
  $("#permState").textContent = all ? "✓ " + t("optPagesOn") : sites.length ? t("optPagesSome", [String(sites.length)]) : t("optPagesOff");
  $("#permBtn").textContent = all ? t("optPagesRevoke") : t("permAllSites");
  $("#permBtn").onclick = async () => {
    if (all) await chrome.permissions.remove(ALL_URLS);
    else await chrome.permissions.request(ALL_URLS);
    renderPerm();
  };
  $("#siteList").replaceChildren(...sites.map((o) => {
    const li = document.createElement("li");
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = siteName(o);
    const rm = document.createElement("button");
    rm.type = "button";
    rm.className = "secondary sm";
    rm.textContent = t("remove");
    rm.onclick = async () => { await chrome.permissions.remove({ origins: [o] }); renderPerm(); };
    li.append(name, rm);
    return li;
  }));
  $("#siteInput").closest(".row").hidden = all;
  // Optional "tabs" permission ("Recognise sites"): the panel can see which site a tab is.
  const recognise = await chrome.permissions.contains({ permissions: ["tabs"] });
  $("#recogniseState").textContent = recognise ? "✓ " + t("on") : t("off");
  $("#recogniseBtn").textContent = recognise ? t("optPagesRevoke") : t("permGrant");
  $("#recogniseBtn").onclick = async () => {
    if (recognise) await chrome.permissions.remove({ permissions: ["tabs"] });
    else await chrome.permissions.request({ permissions: ["tabs"] });
    renderPerm();
  };
}

async function addSite() {
  const pattern = toPattern($("#siteInput").value);
  const s = $("#siteStatus");
  if (!pattern) return status(s, t("optSiteInvalid"), "error");
  status(s, "");
  if (await chrome.permissions.request({ origins: [pattern] })) $("#siteInput").value = "";
  renderPerm();
}
$("#siteAdd").onclick = addSite;
$("#siteInput").onkeydown = (e) => e.key === "Enter" && addSite();
chrome.permissions.onAdded.addListener(renderPerm);
chrome.permissions.onRemoved.addListener(renderPerm);
renderPerm();

/* ---------- behaviour ---------- */

// Form for the right-click menu, the "quick save" shortcut and (if chosen) the toolbar icon.
async function renderDefaultForm() {
  const forms = await getForms();
  const { defaultFormId = AUTO_FORM } = await chrome.storage.local.get("defaultFormId");
  const sel = $("#defaultForm");
  sel.replaceChildren(new Option(t("optFormAuto"), AUTO_FORM), new Option(t("optNone"), ""),
    ...forms.map((f) => new Option(f.name || t("untitled"), f.id)));
  sel.value = defaultFormId === AUTO_FORM || defaultFormId === "" || forms.some((f) => f.id === defaultFormId) ? defaultFormId : AUTO_FORM;
  sel.onchange = () => chrome.storage.local.set({ defaultFormId: sel.value });
}
renderDefaultForm();
chrome.storage.onChanged.addListener((c) => c.forms && renderDefaultForm());

const settings = await getSettings();

const after = $("#afterSave");
after.replaceChildren(...["stay", "close", "open"].map((a) => new Option(t("btn_save_" + a), a)));
after.value = settings.afterSave;
after.onchange = () => setSetting("afterSave", after.value);

for (const name of ["iconClick", "theme"]) {
  for (const radio of document.querySelectorAll(`input[name="${name}"]`)) {
    radio.checked = settings[name] === radio.value;
    radio.onchange = () => radio.checked && setSetting(name, radio.value);
  }
}

for (const box of document.querySelectorAll("[data-setting]")) {
  box.checked = !!settings[box.dataset.setting];
  box.onchange = () => setSetting(box.dataset.setting, box.checked);
}

// Keyboard shortcuts are set by Chrome itself; show them and link to its page.
async function renderShortcuts() {
  const commands = await chrome.commands.getAll();
  $("#shortcuts").replaceChildren(...commands.filter((c) => c.description).map((c) => {
    const li = document.createElement("li");
    const name = document.createElement("span");
    name.textContent = c.description;
    const key = document.createElement("kbd");
    key.textContent = c.shortcut || t("optNoShortcut");
    if (!c.shortcut) key.className = "unset";
    li.append(name, key);
    return li;
  }));
}
renderShortcuts();
window.addEventListener("focus", renderShortcuts); // back from Chrome's shortcuts page
$("#editShortcuts").onclick = () => chrome.tabs.create({ url: "chrome://extensions/shortcuts" });