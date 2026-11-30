import { searchTargets, getDataSource, createPage, updatePage, findPageByUrl, sourceBlock, bookmarkBlock, noteBlock, stripImages } from "../src/notion.js";
import { extractPage, isHttp } from "../src/page.js";
import { getSettings, setSetting } from "../src/settings.js";
import { initTheme } from "../src/theme.js";
import { t, localize } from "../src/i18n.js";
import { el, makeField, makeInput, EDITABLE, TYPE_ICON, pageIcon, normalizeName } from "../src/fields.js";
import { svg, formIcon, FORM_ICONS } from "../src/icons.js";
import {
  getForms, setForms, saveForm, deleteForm, newId, matchesUrl, sourcesFor, defaultMappings, orderedEntries, COLORS,
  readElementsInTab, resolveRaw, serialize, urlProperty, pageExtras, imageBlock, CLIP_MODES, pageUrl
} from "../src/forms.js";

const $ = (s, r = document) => r.querySelector(s);
const ALL_URLS = { origins: ["<all_urls>"] };
// Display form of Notion names (setting "normalizeNames").
const nm = (s) => (S.settings?.normalizeNames ? normalizeName(s) : s ?? "");

const S = {
  view: "home",        // home | clip | edit
  tab: null,
  page: null,          // result of extract.js
  elements: {},        // picked elements read from the current page
  settings: null,
  form: null,          // form being clipped or edited (a copy while editing)
  snip: null,          // clip view only: page icon and image for this one save ({ pageIcon, image })
  schema: null,
  fields: [],          // clip view inputs
  existing: null,      // page found by URL (detect existing)
  picking: null,       // property name, "__image" (form) or "__snipImage" (this save) waiting for a pick
  mode: null,
  modeChosen: false,   // the user picked the clip mode by hand
  open: new Set(),     // expanded rows
  overrides: null,     // clip values kept across a re-render
  noteDraft: ""
};

/* ---------- shell ---------- */

// replaceChildren() would print null/false as text: drop them.
const fill = (node, ...kids) => node.replaceChildren(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
const muted = (text) => el("span", { class: "faint" }, text);
// Updates the value shown in an input's row without re-rendering the view: a re-render while a field
// loses focus would replace the button the user is clicking (e.g. "Save form") and swallow the click.
const setRowValue = (node, ...content) => {
  const v = node.closest(".rc")?.querySelector(".rc-value");
  if (v) fill(v, ...content);
};
const isEmptyRaw = (v) => v === undefined || v === null || v === "" || v === false || (Array.isArray(v) && !v.length);
const sameRaw = (a, b) => (isEmptyRaw(a) && isEmptyRaw(b)) || JSON.stringify(a) === JSON.stringify(b);

function setStatus(text, kind = "") {
  const s = $("#status");
  s.className = "status " + kind;
  s.textContent = text;
  s.title = text;
}

function setHeader(title, back, onEdit) {
  $("#heading").textContent = title || t("extName");
  $("#back").hidden = !back;
  $("#logo").hidden = !!back;
  $("#editBtn").hidden = !onEdit;
  $("#editBtn").onclick = onEdit || null;
}

function setActions(...buttons) {
  fill($("#actions"), ...buttons);
  $("#footer").hidden = !buttons.filter(Boolean).length;
}

// "*://*.amazon.de/*" covers amazon.de and all its subdomains.
const sitePattern = (host) => `*://*.${host.replace(/^www\./, "")}/*`;

// Short message at the bottom of the panel, optionally with an action such as Undo.
let toastTimer;
function toast(message, actionLabel, onAction) {
  const box = $("#toast");
  clearTimeout(toastTimer);
  fill(box, el("span", {}, message),
    actionLabel ? el("button", { type: "button", class: "toast-action", onclick: () => { box.hidden = true; onAction(); } }, actionLabel) : null);
  box.hidden = false;
  toastTimer = setTimeout(() => (box.hidden = true), actionLabel ? 7000 : 3500);
}

// Button with a main action and an arrow that opens more actions (used for access and saving).
function splitButton({ label, onMain, items, menuLabel, id, variant = "primary", icon }) {
  const menu = el("div", { class: "split-menu", role: "menu", hidden: true });
  const kind = variant === "dashed" ? "secondary dashed" : variant; // dashed = secondary with a dashed border
  const caret = el("button", { type: "button", class: kind + " split-caret", "aria-haspopup": "menu", "aria-expanded": "false",
    title: menuLabel, "aria-label": menuLabel }, svg("chevronDown", "sm"));
  const wrap = el("div", { class: "split split-" + variant });
  const outside = (e) => { if (!e.composedPath().includes(wrap)) closeMenu(); };
  function closeMenu() {
    menu.hidden = true;
    caret.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", outside);
  }
  caret.onclick = () => {
    if (!menu.hidden) return closeMenu();
    fill(menu, ...items.map((it) => el("button", { type: "button", role: it.checked === undefined ? "menuitem" : "menuitemradio",
        "aria-checked": it.checked === undefined ? undefined : String(it.checked), class: "split-item",
        onclick: () => { closeMenu(); it.onClick(); } },
      el("span", {}, it.label), it.checked ? svg("check", "sm") : null)));
    menu.hidden = false;
    caret.setAttribute("aria-expanded", "true");
    document.addEventListener("pointerdown", outside);
  };
  fill(wrap, menu, el("button", { type: "button", class: kind + " split-main", id, onclick: onMain }, icon || null, label), caret);
  return wrap;
}

// Header pill with the access state of the current site:
//   green  – allowed permanently;
//   yellow – readable only now, because the Grabbit icon was clicked on this tab (Chrome's one-time access);
//   orange – not readable.
// Unless allowed, a bar below the header (pushing the content down) offers to allow the site; it stays until
// the site is allowed.
async function renderBanners() {
  const pill = $("#siteState");
  const pop = $("#banners");
  let url = null;
  try { url = new URL(S.tab?.url || ""); } catch {}
  const unknown = !url && !!S.tab && !!S.page?.restricted; // Chrome hides the address of tabs we can't read
  if (!unknown && (!url || !/^https?:$/.test(url.protocol))) { pill.hidden = true; return pop.replaceChildren(); }

  const host = url ? url.hostname.replace(/^www\./, "") : "";
  const allowed = !!url && await chrome.permissions.contains({ origins: [`${url.origin}/*`] });
  const temporary = !allowed && !unknown && !!S.page && !S.page.restricted;
  const state = allowed ? "ok" : temporary ? "temp" : "warn";
  pill.hidden = false;
  pill.className = "site-state " + state;
  fill(pill, svg(allowed ? "check" : "alert", "sm"), el("span", {}, unknown ? t("siteUnknown") : host));
  if (allowed) {
    pill.title = (await chrome.permissions.contains(ALL_URLS)) ? t("siteAllowedAll") : t("siteAllowed", [host]);
    pill.onclick = () => chrome.tabs.create({ url: chrome.runtime.getURL("options/options.html#access") });
    return pop.replaceChildren();
  }
  const text = unknown ? t("permUnknown") : temporary ? t("permTemp", [host]) : t("permBannerSite", [host]);
  pill.title = text;
  pill.onclick = () => pop.querySelector(".split-main")?.focus();

  const grant = async (request, label) => {
    if (!(await chrome.permissions.request(request))) return;
    await refreshPage(); render(); renderBanners();
    if (request.origins) {
      toast(t("toastAllowed", [label]), t("undo"), async () => {
        await chrome.permissions.remove({ origins: request.origins });
        await refreshPage(); render(); renderBanners();
        toast(t("toastUndone"));
      });
    }
  };
  const button = unknown
    ? splitButton({
        label: t("permAllSites"), menuLabel: t("permMore"),
        onMain: () => grant(ALL_URLS, t("allSitesLower")),
        items: [{ label: t("permRecognize"), onClick: () => grant({ permissions: ["tabs"] }) }]
      })
    : splitButton({
        label: t("permThisSite"), menuLabel: t("permMore"),
        onMain: () => grant({ origins: [sitePattern(host)] }, host),
        items: [{ label: t("permAllSites"), onClick: () => grant(ALL_URLS, t("allSitesLower")) }]
      });
  fill(pop, el("div", { class: "site-pop " + state }, el("span", { class: "site-pop-text" }, text), button));
  // Point the bar's arrow at the pill.
  requestAnimationFrame(() => {
    const p = pill.getBoundingClientRect();
    const b = pop.getBoundingClientRect();
    pop.style.setProperty("--arrow-x", Math.max(16, p.left + p.width / 2 - b.left) + "px");
  });
}
// The form as it applies right now: in the clip view with this save's own icon and image.
const effForm = () => (S.view === "clip" && S.snip ? { ...S.form, ...S.snip } : S.form);

async function refreshPage() {
  [S.tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!S.tab) return;
  S.page = await extractPage(S.tab);
  S.elements = S.form ? await readElementsInTab(S.tab.id, effForm()) : {};
  chrome.scripting.executeScript({ target: { tabId: S.tab.id }, files: ["src/selwatch.js"] }).catch(() => {});
}

function render() {
  if (S.view === "clip") {
    keepValues();
    return renderClip();
  }
  if (S.view === "edit") return renderEditor();
  return renderHome();
}

function go(view, form) {
  if (S.picking) stopPicking();
  S.view = view;
  S.form = form ?? null;
  S.snip = view === "clip" && form ? structuredClone({ pageIcon: form.pageIcon, image: form.image }) : null;
  S.schema = null;
  S.existing = null;
  S.fields = [];
  S.mode = null;
  S.modeChosen = false;
  S.open = new Set();
  S.focusName = view === "edit" && !!form?.isNew;
  S.editStart = view === "edit" ? "pending" : null; // set after the first render, to notice unsaved changes
  setStatus("");
  if (S.form && S.tab) {
    readElementsInTab(S.tab.id, effForm()).then((els) => { S.elements = els; render(); });
  }
  $("#view").scrollTop = 0;
  render();
}

const ctx = () => ({
  meta: S.page?.meta || {},
  selectionText: S.page?.selectionText || "",
  elements: S.elements
});

const iconEl = (target) => target?.type === "page" && !target.icon ? el("span", { class: "ico" }, "📄")
  : target?.icon ? pageIcon(target.icon) : el("span", { class: "ico muted" }, "▦");

async function loadSchema(target) {
  return target.type === "data_source" ? (await getDataSource(target.id)).properties : { title: { type: "title" } };
}

function toggleOpen(key) {
  S.open.has(key) ? S.open.delete(key) : S.open.add(key);
  render();
}

// A row: label on the left, value on the right; with a body it expands in place.
// "extra" sits at the end of the row, outside the expand button (e.g. a reset link).
function rowCard(key, { icon, label, value, body, right, extra }) {
  const open = !!body && S.open.has(key);
  const parts = [icon ? el("span", { class: "rc-icon" }, icon) : null, el("span", { class: "rc-label" }, label), el("span", { class: "rc-value" }, value)];
  const main = body
    ? el("button", { type: "button", class: "rc-main", "aria-expanded": String(open), onclick: () => toggleOpen(key) },
        ...parts, el("span", { class: "rc-chev" }, svg("chevron")))
    : el("div", { class: "rc-main" }, ...parts);
  return el("div", { class: "rc" + (open ? " open" : "") },
    el("div", { class: "rc-head" }, main, extra, right),
    open ? el("div", { class: "rc-body" }, body()) : null);
}

function optionChips(options, current, onSelect) {
  return el("div", { class: "chipset" }, ...options.map((o) =>
    el("button", { type: "button", class: "opt" + (o.cls ? " " + o.cls : "") + (o.value === current ? " on" : ""),
      disabled: o.disabled, onclick: () => onSelect(o.value) }, o.icon || null, o.label)));
}

const switchEl = (on, onToggle, disabled) =>
  el("button", { type: "button", role: "switch", "aria-checked": String(!!on), class: "switch" + (on ? " on" : ""),
    disabled, onclick: onToggle });

const sectionHead = (text) => el("div", { class: "section-head" }, el("h2", {}, text));

// A changed value keeps the label of where its form value comes from, turns red and gets a reset button
// whose tooltip says what the value goes back to.
const changedBadge = (label, backTo, onReset) => el("span", { class: "badge warn changed" },
  label,
  el("button", { type: "button", class: "reset-btn", title: t("resetTo", [backTo]), "aria-label": t("resetTo", [backTo]),
    onclick: (e) => { e.stopPropagation(); onReset(); } }, svg("reset", "sm")));

// Label of a page icon / image setting ("Website icon", "Main image", "From page").
const cfgLabel = (prefix, cfg) => (cfg.source === "element" ? t("badgeElement") : t(prefix + cfg.source));

// Where a field's form value comes from, as a short label.
const sourceLabel = (m) => !m ? t("emptyValue") : m.source === "static" ? t("badgeStatic")
  : m.source === "element" ? t("badgeElement") : t("src_" + m.source);

function rawText(prop, raw) {
  if (isEmptyRaw(raw)) return t("emptyValue");
  if (prop?.type === "checkbox") return "✓";
  if (prop?.type === "relation") return raw.map((r) => r.title || t("untitled")).join(", ");
  if (prop?.type === "people") return t("peopleCount", [String(raw.length)]);
  return Array.isArray(raw) ? raw.join(", ") : String(raw).slice(0, 80);
}

/* ---------- home: list of forms ---------- */

async function renderHome() {
  setHeader(t("extName"), false);
  const view = $("#view");
  const { token } = await chrome.storage.local.get("token");
  if (!token) {
    setActions();
    fill(view, el("section", { class: "empty" },
      el("p", {}, t("onboardingText")),
      el("button", { type: "button", class: "primary", onclick: () => chrome.runtime.openOptionsPage() }, t("openSettings"))));
    return;
  }
  const forms = await getForms();
  const url = S.page?.meta?.url;
  const { collapsedGroups = [] } = await chrome.storage.local.get("collapsedGroups");
  if (S.view !== "home") return; // the user moved on while this was loading

  const card = (f) => {
    const match = matchesUrl(f.urlPattern, url);
    return el("div", { class: "form-card fr" + (match ? " match" : ""), "data-name": f.id, tabindex: 0, role: "button",
        onclick: () => go("clip", f), onkeydown: (e) => e.key === "Enter" && e.target === e.currentTarget && go("clip", f) },
      el("button", { type: "button", class: "handle", title: t("dragToMove"), "aria-label": t("dragToMove") + ": " + (f.name || ""),
        onclick: (e) => e.stopPropagation() }, svg("grip")),
      formIcon(f, "lg"),
      el("span", { class: "form-text" }, el("span", { class: "form-name" }, f.name || t("untitled"))),
      match ? el("span", { class: "badge" }, t("thisSite")) : null,
      el("button", { type: "button", class: "ghost icon edit", title: t("editForm"), "aria-label": t("editForm"),
        onclick: (e) => { e.stopPropagation(); go("edit", structuredClone(f)); } }, svg("pencil")),
      el("span", { class: "chev" }, svg("chevron")));
  };

  // Forms without a group first, then one folder per group. Groups are kept in storage ("groups"), so an
  // empty group stays until it is deleted; groups only named in forms are added after them.
  const { groups: savedGroups = [] } = await chrome.storage.local.get("groups");
  if (S.view !== "home") return;
  const groups = [...savedGroups];
  for (const f of forms) if (f.group && !groups.includes(f.group)) groups.push(f.group);

  const listOf = (group, items) => el("div", { class: "cards drag-list", "data-group": group },
    ...items.map(card),
    el("div", { class: "drop-hint" }, t(group ? "dropIntoGroup" : "dropOutOfGroup")));
  const loose = listOf("", forms.filter((f) => !f.group));
  if (!groups.length) loose.classList.add("solo");
  const lists = [loose];

  const groupSection = (g) => {
    const items = forms.filter((f) => f.group === g);
    const list = listOf(g, items);
    lists.push(list);
    const nameEl = el("span", { class: "group-name" }, g);
    const stop = (fn) => (e) => { e.preventDefault(); e.stopPropagation(); fn(); };
    const rename = () => {
      const input = el("input", { type: "text", class: "group-rename", value: g, "aria-label": t("renameGroup") });
      const done = async (save) => {
        const name = input.value.trim();
        if (save && name && name !== g) await renameGroup(g, name);
        else render();
      };
      input.onkeydown = (e) => { if (e.key === "Enter") done(true); if (e.key === "Escape") done(false); };
      input.onblur = () => done(true);
      input.onclick = (e) => { e.preventDefault(); e.stopPropagation(); };
      nameEl.replaceWith(input);
      input.focus();
      input.select();
    };
    return el("details", { class: "form-group fr", "data-name": g, open: !collapsedGroups.includes(g),
        ontoggle: async (e) => {
          const { collapsedGroups: cg = [] } = await chrome.storage.local.get("collapsedGroups");
          chrome.storage.local.set({ collapsedGroups: e.target.open ? cg.filter((x) => x !== g) : [...new Set([...cg, g])] });
        } },
      el("summary", {},
        el("button", { type: "button", class: "handle", title: t("dragToMove"), "aria-label": t("dragToMove") + ": " + g,
          onclick: (e) => { e.preventDefault(); e.stopPropagation(); } }, svg("grip")),
        svg("chevron", "sm"), svg("folder", "folder"), nameEl,
        el("span", { class: "group-acts" },
          el("button", { type: "button", class: "ghost icon sm", title: t("renameGroup"), "aria-label": t("renameGroup"), onclick: stop(rename) }, svg("pencil")),
          el("button", { type: "button", class: "ghost icon sm", title: t("deleteGroup"), "aria-label": t("deleteGroup"), onclick: stop(() => deleteGroup(g)) }, svg("x"))),
        el("span", { class: "faint small count" }, String(items.length))),
      list);
  };
  const sections = groups.map(groupSection);

  // After a drag: the list a form sits in decides its group; the lists in order give the form order.
  const saveOrder = async () => {
    const byId = new Map(forms.map((f) => [f.id, f]));
    const next = [];
    for (const l of lists) {
      for (const row of l.querySelectorAll(":scope > .fr")) {
        const f = byId.get(row.dataset.name);
        if (f) { f.group = l.dataset.group || ""; next.push(f); }
      }
    }
    await setForms(next);
  };
  sortable(lists, saveOrder);

  // Groups can be reordered too (by the handle in their header).
  const groupsList = el("div", { class: "drag-list groups-list" }, ...sections);
  sortable([groupsList], () => chrome.storage.local.set({
    groups: [...groupsList.querySelectorAll(":scope > .form-group")].map((d) => d.dataset.name)
  }));

  // New group: an inline name field below the list.
  const newGroupRow = S.open.has("newGroup") ? (() => {
    const input = el("input", { type: "text", placeholder: t("groupPlaceholder"), "aria-label": t("newGroup") });
    const done = async (save) => {
      S.open.delete("newGroup");
      const name = input.value.trim();
      if (save && name) {
        const { groups: gs = [] } = await chrome.storage.local.get("groups");
        if (!gs.includes(name)) await chrome.storage.local.set({ groups: [...gs, name] });
      }
      render();
    };
    input.onkeydown = (e) => { if (e.key === "Enter") done(true); if (e.key === "Escape") done(false); };
    setTimeout(() => input.focus());
    return el("div", { class: "row new-group" }, svg("folder", "folder"), input,
      el("button", { type: "button", class: "secondary sm", onclick: () => done(true) }, t("create")));
  })() : null;

  fill(view,
    sectionHead(t("formsTitle")),
    forms.length || groups.length ? [loose, groupsList] : el("p", { class: "empty-text" }, t("noForms")),
    newGroupRow,
    el("div", { class: "home-actions" },
      splitButton({
        variant: "dashed", icon: svg("plus"), label: t("newForm"), menuLabel: t("moreCreate"),
        onMain: () => go("edit", newDraft()),
        items: [{ label: t("newGroup"), onClick: () => { S.open.add("newGroup"); render(); } }]
      })));
  setActions();
}

async function renameGroup(from, to) {
  const forms = await getForms();
  forms.forEach((f) => { if (f.group === from) f.group = to; });
  const { groups = [], collapsedGroups = [] } = await chrome.storage.local.get(["groups", "collapsedGroups"]);
  await chrome.storage.local.set({
    forms,
    groups: [...new Set(groups.map((g) => (g === from ? to : g)).concat(groups.includes(from) ? [] : [to]))],
    collapsedGroups: collapsedGroups.map((g) => (g === from ? to : g))
  });
  render();
}

// Deleting a group keeps its forms (they move out of the group); Undo puts them back.
async function deleteGroup(name) {
  const forms = await getForms();
  const members = forms.filter((f) => f.group === name).map((f) => f.id);
  forms.forEach((f) => { if (f.group === name) f.group = ""; });
  const { groups = [] } = await chrome.storage.local.get("groups");
  const at = groups.indexOf(name);
  await chrome.storage.local.set({ forms, groups: groups.filter((g) => g !== name) });
  render();
  toast(t("toastGroupDeleted", [name]), t("undo"), async () => {
    const fs = await getForms();
    fs.forEach((f) => { if (members.includes(f.id)) f.group = name; });
    const { groups: gs = [] } = await chrome.storage.local.get("groups");
    gs.splice(at < 0 ? gs.length : at, 0, name);
    await chrome.storage.local.set({ forms: fs, groups: [...new Set(gs)] });
    render();
  });
}
function newDraft() {
  return {
    id: newId(), name: "", icon: "doc", color: "default", target: null, urlPattern: "", clip: "page", detectExisting: false,
    fields: {}, order: [], hidden: [], pageIcon: { source: "favicon" }, image: { source: "image", placement: "cover" }, isNew: true
  };
}

/* ---------- page icon and image rows (form settings and this save) ---------- */

// cfg: object holding pageIcon/image (the form, or this save); changed(): re-render after a change.
function iconBody(cfg, pickKey, changed) {
  const parts = [optionChips([
    ...["none", "favicon", "form", "emoji"].map((s) => ({ value: s, label: t("icon_" + s) })),
    { value: "element", label: t("src_element"), icon: svg("pick", "sm"), cls: "pick" }
  ], cfg.pageIcon.source, (v) => {
    if (v === "element") return startPicking(pickKey);
    cfg.pageIcon = { ...cfg.pageIcon, source: v };
    changed();
  })];
  if (S.picking === pickKey) parts.push(pickWait());
  else if (cfg.pageIcon.source === "element") {
    parts.push(el("div", { class: "pick-info" }, el("code", { title: cfg.pageIcon.selector }, cfg.pageIcon.selector),
      el("button", { type: "button", class: "ghost", onclick: () => startPicking(pickKey) }, t("pickAgain"))));
  }
  if (cfg.pageIcon.source === "emoji") {
    const input = el("input", { type: "text", class: "emoji-input", value: cfg.pageIcon.emoji || "", placeholder: "🙂", maxlength: 8, "aria-label": t("icon_emoji") });
    input.oninput = () => {
      cfg.pageIcon.emoji = input.value.trim();
      setRowValue(input, el("span", { class: "pv-icon" }, cfg.pageIcon.emoji));
    };
    parts.push(input);
  }
  return parts;
}

function imageBody(cfg, pickKey, changed) {
  const x = pageExtras({ pageIcon: { source: "none" }, image: cfg.image }, ctx());
  const parts = [optionChips([
    { value: "none", label: t("img_none") },
    { value: "image", label: t("img_image") },
    { value: "element", label: t("src_element"), icon: svg("pick", "sm"), cls: "pick" }
  ], cfg.image.source, (v) => {
    if (v === "element") return startPicking(pickKey);
    cfg.image = { ...cfg.image, source: v };
    changed();
  })];
  if (S.picking === pickKey) parts.push(pickWait());
  else if (cfg.image.source === "element") {
    parts.push(el("div", { class: "pick-info" }, el("code", { title: cfg.image.selector }, cfg.image.selector),
      x.imageUrl ? el("img", { class: "pv-thumb", src: x.imageUrl, alt: "" }) : muted(t("elementMissing")),
      el("button", { type: "button", class: "ghost", onclick: () => startPicking(pickKey) }, t("pickAgain"))));
  }
  if (cfg.image.source !== "none") {
    parts.push(el("div", { class: "body-label" }, t("imagePlacement")),
      optionChips(["cover", "content", "both"].map((p) => ({ value: p, label: t("placement_" + p) })),
        cfg.image.placement || "cover", (v) => { cfg.image.placement = v; changed(); }));
  }
  return parts;
}

// Clip view rows (this save only): a preview of the icon / image on the right.
function pageIconRow(key, cfg, iconForm, pickKey, changed, extra) {
  const x = pageExtras({ ...iconForm, pageIcon: cfg.pageIcon, image: { source: "none" } }, ctx());
  const value = x.icon?.type === "emoji" ? el("span", { class: "pv-icon" }, x.icon.emoji)
    : x.icon ? el("img", { class: "pv-icon", src: x.icon.external.url, alt: "" })
    : muted(cfg.pageIcon.source === "element" ? t("elementMissing") : t("icon_" + cfg.pageIcon.source));
  return rowCard(key, { label: t("pageIcon"), value, extra, body: () => iconBody(cfg, pickKey, changed) });
}

function imageRow(key, cfg, pickKey, changed, extra) {
  const x = pageExtras({ pageIcon: { source: "none" }, image: cfg.image }, ctx());
  const placement = cfg.image.placement || "cover";
  return rowCard(key, {
    label: t("pageImage"), extra,
    value: x.imageUrl ? [el("img", { class: "pv-thumb", src: x.imageUrl, alt: "" }), el("span", {}, t("placement_" + placement))]
      : muted(cfg.image.source === "none" ? t("img_none") : t("emptyHere")),
    body: () => imageBody(cfg, pickKey, changed)
  });
}

// Page icon and image are listed among the properties (same row, handle, clear and hide buttons).
const PAGE_KEYS = ["__pageIcon", "__pageImage"];
const isPageKey = (k) => PAGE_KEYS.includes(k);

// All rows in the form's order: page icon, page image and the properties.
function orderedKeys(schema, form) {
  const valid = (n) => isPageKey(n) || n in schema;
  const order = (form.order || []).filter(valid);
  const rest = [...PAGE_KEYS, ...orderedEntries(schema, { order: [] }).map(([n]) => n)].filter((n) => !order.includes(n));
  return [...order, ...rest];
}
/* ---------- clip: apply a form to the current page ---------- */

function availableModes() {
  const p = S.page;
  return {
    page: !!p?.article?.length,
    selection: !!p?.selection?.length,
    bookmark: isHttp(p?.meta?.url),
    none: true
  };
}

async function renderClip() {
  const f = S.form;
  setHeader(f.name || t("untitled"), true, () => go("edit", structuredClone(f)));
  const view = $("#view");
  if (!f.target) return go("edit", structuredClone(f));
  if (!S.schema) {
    fill(view, el("p", { class: "hint busy" }, t("loading")));
    try {
      S.schema = await loadSchema(f.target);
    } catch (e) {
      fill(view, el("p", { class: "hint error" }, e.message));
      return;
    }
    const urlProp = f.detectExisting && f.target.type === "data_source" && urlProperty(f, S.schema);
    if (urlProp && isHttp(S.page?.meta?.url)) {
      findPageByUrl(f.target.id, urlProp, pageUrl(S.page.meta))
        .then((p) => { if (p && S.view === "clip" && S.form === f) { S.existing = p; render(); } })
        .catch(() => {});
    }
  }
  S.snip ??= structuredClone({ pageIcon: f.pageIcon || { source: "none" }, image: f.image || { source: "none" } });

  const avail = availableModes();
  if (!S.mode || !avail[S.mode]) S.mode = avail[f.clip] ? f.clip : avail.page ? "page" : "none";
  // What goes into the page: a dropdown like the other fields; unavailable modes say why.
  const modeSel = el("select", { id: "clipMode" }, ...CLIP_MODES.map((m) =>
    el("option", { value: m, disabled: !avail[m] }, t("clip_" + m) + (avail[m] ? "" : " · " + t("unavail_" + m)))));
  modeSel.value = S.mode;
  modeSel.onchange = () => { S.mode = modeSel.value; S.modeChosen = true; render(); };
  const count = S.mode === "page" ? S.page.article.length : S.mode === "selection" ? S.page.selection.length : 0;
  const hint = S.page?.restricted ? t("hintRestricted") : t("hint_" + S.mode, [String(count)]);

  S.fields = [];
  const visibleBox = el("div", { class: "fields" });
  const hiddenBox = el("div", { class: "fields" });
  const hiddenSet = new Set(f.hidden || []);
  const readonly = [];

  // This save's own page icon and image (start from the form; changes stay here).
  const snipChanged = () => render();
  const formIconCfg = f.pageIcon || { source: "none" };
  const formImageCfg = f.image || { source: "none" };
  const pageRow = (key) => {
    if (key === "__pageIcon") {
      const changed = JSON.stringify(S.snip.pageIcon) !== JSON.stringify(formIconCfg);
      return pageIconRow("snipIcon", S.snip, f, "__snipIcon", snipChanged,
        changed ? changedBadge(cfgLabel("icon_", formIconCfg), cfgLabel("icon_", formIconCfg),
          () => { S.snip.pageIcon = structuredClone(formIconCfg); refreshSnipElements(); }) : null);
    }
    const changed = JSON.stringify(S.snip.image) !== JSON.stringify(formImageCfg);
    return imageRow("snipImage", S.snip, "__snipImage", snipChanged,
      changed ? changedBadge(cfgLabel("img_", formImageCfg), cfgLabel("img_", formImageCfg),
        () => { S.snip.image = structuredClone(formImageCfg); refreshSnipElements(); }) : null);
  };

  // Rows in the form's order; page icon and image sit among the properties.
  for (const name of orderedKeys(S.schema, f)) {
    const box = hiddenSet.has(name) ? hiddenBox : visibleBox;
    if (isPageKey(name)) { box.append(pageRow(name)); continue; }
    const prop = S.schema[name];
    if (!EDITABLE.has(prop.type)) { readonly.push(name); continue; }
    const original = resolveRaw(prop, f.fields?.[name], ctx());
    const raw = S.overrides && name in S.overrides ? S.overrides[name] : original;
    box.append(clipField(name, prop, raw, original).el);
  }
  const hiddenCount = hiddenBox.childElementCount;
  const note = el("textarea", { id: "note", rows: 2, placeholder: t("notePlaceholder"), class: "autogrow" });
  note.value = S.noteDraft;
  S.noteDraft = "";

  fill(view,
    el("div", { class: "clip-target" }, iconEl(f.target), el("span", { class: "name" }, nm(f.target.title) || t("untitled"))),
    S.existing ? el("div", { class: "banner info" }, t("existingFound", [S.existing.title || t("untitled")])) : null,
    el("div", { class: "field mode-field" }, el("label", { for: "clipMode" }, t("clipAction")), modeSel),
    el("p", { class: "hint" }, hint),
    sectionHead(t("pageTitle")),
    visibleBox.childElementCount ? visibleBox : null,
    hiddenCount ? el("details", { class: "hidden-fields" },
      el("summary", {}, svg("chevron", "sm"), t("hiddenFields", [String(hiddenCount)])), hiddenBox) : null,
    readonly.length ? el("p", { class: "readonly-note" }, t("readOnly", [readonly.map(nm).join(", ")])) : null,
    S.mode !== "none" ? el("div", { class: "field note-field" }, el("label", { for: "note" }, t("note")), note) : null
  );
  for (const img of view.querySelectorAll("img.pv-icon, img.pv-thumb")) img.onerror = () => img.remove();
  setActions(saveButton(note));
}

// Split button: the main part saves with the chosen after-save action; the arrow picks the action.
function saveButton(note) {
  const verb = S.existing ? "update" : "save";
  const action = S.settings.afterSave || "stay";
  return splitButton({
    id: "save", label: t(`btn_${verb}_${action}`), menuLabel: t("afterSaveMenu"),
    onMain: () => clipSave(note),
    items: ["stay", "close", "open"].map((a) => ({
      label: t(`btn_${verb}_${a}`), checked: a === action,
      onClick: async () => { await setSetting("afterSave", a); S.settings.afterSave = a; setActions(saveButton(note)); }
    }))
  });
}
// One editable field of the clip view. Its badge says where the value came from, or, once the user
// changed it, offers to go back to the form's value.
function clipField(name, prop, raw, original) {
  const f = S.form;
  const m = f.fields?.[name];
  const missing = m?.source === "element" && !S.elements[m.selector];
  let field;
  const sourceBadge = () => (m?.source === "element"
    ? el("span", { class: "badge" + (missing ? " warn" : "") }, missing ? t("elementMissing") : t("badgeElement"))
    : m?.source === "selection" ? el("span", { class: "badge" }, t("src_selection")) : null);
  const updateBadge = () => {
    const label = field.el.querySelector("label");
    label.querySelector(".badge")?.remove();
    const b = sameRaw(field.raw(), original) ? sourceBadge() : changedBadge(sourceLabel(m), rawText(prop, original), reset);
    if (b) label.append(b);
  };
  const reset = () => {
    const fresh = clipField(name, prop, original, original);
    field.el.replaceWith(fresh.el);
  };
  field = makeField(name, prop, raw, { label: nm(name), typeIcon: S.settings.typeIcons, onChange: () => updateBadge() });
  field.original = original;
  const i = S.fields.findIndex((x) => x.name === name);
  if (i > -1) S.fields[i] = field; else S.fields.push(field);
  updateBadge();
  return field;
}

// Keeps what the user typed when the clip view re-renders (mode switch, new selection, this save's image…).
function keepValues(exceptSource) {
  if (!S.fields.length) return;
  S.overrides = {};
  for (const fl of S.fields) {
    if (exceptSource && S.form.fields?.[fl.name]?.source === exceptSource) continue;
    // Only what the user changed: untouched fields take the fresh value from the page (e.g. when the form
    // was opened before the page had been read).
    if (!sameRaw(fl.raw(), fl.original)) S.overrides[fl.name] = fl.raw();
  }
  S.noteDraft = $("#note")?.value || "";
  queueMicrotask(() => (S.overrides = null));
}

function refreshSnipElements() {
  readElementsInTab(S.tab.id, effForm()).then((els) => { S.elements = els; render(); });
}

function buildBlocks(noteText, extras) {
  const meta = S.page.meta;
  let blocks = [];
  if (S.mode === "bookmark") blocks = [bookmarkBlock(meta.url)];
  else if (S.mode === "page" || S.mode === "selection") {
    blocks = structuredClone(S.mode === "selection" ? S.page.selection : S.page.article);
    if (!S.settings.images) blocks = stripImages(blocks);
    if (S.settings.sourceLink && isHttp(meta.url)) blocks.unshift(sourceBlock(meta));
  }
  if (extras.imageInContent) blocks.unshift(imageBlock(extras.imageUrl));
  if (noteText) blocks.unshift(noteBlock(noteText));
  return blocks;
}

async function clipSave(note) {
  const btn = $("#save");
  btn.disabled = true;
  setStatus(t("saving"), "busy");
  try {
    const properties = {};
    for (const f of S.fields) {
      const v = serialize(f.type, f.raw());
      if (v !== undefined) properties[f.name] = v;
    }
    const extras = pageExtras(effForm(), ctx());
    let page;
    if (S.existing) {
      page = await updatePage(S.existing.id, properties, { icon: extras.icon, cover: extras.cover });
    } else {
      page = await createPage({
        target: S.form.target, properties, blocks: buildBlocks(note.value.trim(), extras),
        cover: extras.cover, icon: extras.icon
      });
    }
    setStatus("✓ " + (S.existing ? t("updated") : t("saved")), "ok");
    // Green ✓ on the toolbar icon for this page (now and when it is opened again).
    chrome.runtime.sendMessage({ type: "snip-saved", tabId: S.tab?.id, url: S.tab?.url || S.page?.meta?.url, notionUrl: page.url }).catch(() => {});
    const action = S.settings.afterSave || "stay";
    if (action === "open") chrome.tabs.create({ url: page.url });
    if (action === "close") { setTimeout(() => window.close(), 600); return; }
    setActions(
      el("button", { type: "button", class: "secondary", onclick: () => go("home") }, t("done")),
      el("button", { type: "button", class: "primary", onclick: () => chrome.tabs.create({ url: page.url }) }, t("openInNotion")));
  } catch (e) {
    console.error(e);
    setStatus(e.message, "error");
    btn.disabled = false;
  }
}

/* ---------- editor ---------- */

function targetPicker(onPick, autofocus = true) {
  const list = el("ul", { class: "list" });
  const input = el("input", { type: "search", autocomplete: "off", placeholder: t("searchTargets") });
  let seq = 0;
  let timer;
  const load = async () => {
    const my = ++seq;
    fill(list, el("li", { class: "muted" }, t("loading")));
    try {
      const items = await searchTargets(input.value.trim());
      if (my !== seq) return;
      const item = (it) => el("li", { onclick: () => onPick(it) }, iconEl(it), el("span", { class: "name" }, nm(it.title) || t("untitled")));
      const dbs = items.filter((i) => i.type === "data_source");
      const pages = items.filter((i) => i.type === "page");
      fill(list, ...(items.length ? [
        dbs.length ? el("li", { class: "list-head" }, t("kindDatabases")) : null, ...dbs.map(item),
        pages.length ? el("li", { class: "list-head" }, t("kindPages")) : null, ...pages.map(item)
      ] : [el("li", { class: "muted" }, t("noTargets"))]));
    } catch (e) {
      if (my === seq) fill(list, el("li", { class: "error" }, e.message));
    }
  };
  input.oninput = () => { clearTimeout(timer); timer = setTimeout(load, 250); };
  load();
  if (autofocus) setTimeout(() => input.focus());
  return el("div", { class: "picker" }, input, list);
}

function previewText(prop, m) {
  if (!m || m.source === "static") return "";
  const raw = resolveRaw(prop, m, ctx());
  if (raw === undefined) return m.source === "element" ? t("elementMissing") : t("emptyHere");
  if (Array.isArray(raw)) return raw.join(", ");
  return String(raw).replace(/\s+/g, " ").slice(0, 120);
}


// Right side of a property row: a fixed value as plain text, a page source as a blue badge.
function valueLabel(prop, m) {
  if (!m) return muted(t("emptyValue"));
  if (m.source === "static") return el("span", { class: "static-val" }, rawText(prop, m.value));
  if (m.source === "element") {
    const v = previewText(prop, m);
    const missing = resolveRaw(prop, m, ctx()) === undefined;
    return el("span", { class: "badge" + (missing ? " warn" : "") }, missing ? t("elementMissing") : t("badgeElement"));
  }
  return el("span", { class: "badge" }, t("src_" + m.source));
}

const normalizePattern = (s) => s.split(/[\s,]+/).filter(Boolean)
  .map((p) => p.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/$/, "")).join(", ");

async function renderEditor() {
  const f = S.form;
  setHeader(f.isNew ? t("newForm") : t("editForm"), true);
  const view = $("#view");
  f.hidden ??= [];
  f.order ??= [];
  f.color ??= "default";
  f.pageIcon ??= { source: "none" };
  f.image ??= { source: "none", placement: "cover" };

  if (f.target && !S.schema) {
    fill(view, el("p", { class: "hint busy" }, t("loading")));
    try {
      S.schema = await loadSchema(f.target);
    } catch (e) {
      S.schema = null;
      f.target = null;
      setStatus(e.message, "error");
    }
  }
  if (S.editStart === "pending") S.editStart = JSON.stringify(f);

  // Icon and name read as one title, like a Notion page; the icon opens the icon picker.
  const name = el("input", { type: "text", class: "name-input", value: f.name, placeholder: t("formNamePlaceholder"), "aria-label": t("formName") });
  name.oninput = () => (f.name = name.value);
  // A new form starts with its name: keep the focus there across re-renders until the user clicks elsewhere.
  if (S.focusName) setTimeout(() => { if (S.focusName && name.isConnected) name.focus(); });
  view.onpointerdown = (e) => { if (!e.target.closest(".name-input")) S.focusName = false; };
  const appearanceOpen = S.open.has("appearance");
  const headIcon = el("button", { type: "button", class: "head-icon", title: t("iconAndColor"), "aria-label": t("iconAndColor"),
    "aria-expanded": String(appearanceOpen), onclick: () => toggleOpen("appearance") }, formIcon(f));
  const head = el("div", { class: "form-head" }, headIcon, name, appearanceOpen ? iconPicker(f, headIcon) : null);

  if (!f.target && !S.open.size) S.open.add("target");
  const canDetect = f.target?.type === "data_source" && S.schema && urlProperty(f, S.schema);

  // Groups to offer: the saved ones (also empty) and any named in forms.
  const { groups: savedGroups = [] } = await chrome.storage.local.get("groups");
  const allGroups = [...new Set([...savedGroups, ...(await getForms()).map((x) => x.group).filter(Boolean)])];
  const settings = el("div", { class: "group" },
    rowCard("target", {
      icon: svg("database"), label: t("saveTo"),
      value: f.target ? [iconEl(f.target), el("span", {}, nm(f.target.title) || t("untitled"))] : muted(t("choose")),
      body: () => targetPicker(async (it) => {
        f.target = it;
        S.schema = null;
        try {
          S.schema = await loadSchema(it);
          f.fields = defaultMappings(S.schema);
          f.order = [];
          f.hidden = [];
          if (!f.name) f.name = nm(it.title) || "";
        } catch (e) { setStatus(e.message, "error"); }
        S.open.delete("target");
        render();
      }, !S.form.isNew)
    }),
    rowCard("site", {
      icon: svg("globe"), label: t("formSite"), value: f.urlPattern || muted(t("anySite")),
      body: () => {
        const host = (() => { try { return new URL(S.page?.meta?.url).hostname.replace(/^www\./, ""); } catch { return ""; } })();
        const input = el("input", { type: "text", value: f.urlPattern || "", placeholder: "amazon.de" });
        input.oninput = () => (f.urlPattern = input.value.trim());
        input.onchange = () => { f.urlPattern = normalizePattern(input.value); setRowValue(input, f.urlPattern || muted(t("anySite"))); };
        return [el("div", { class: "row" }, input,
            host && isHttp(S.page?.meta?.url) ? el("button", { type: "button", class: "secondary sm",
              onclick: () => { f.urlPattern = host; render(); } }, host) : null),
          el("p", { class: "hint" }, t("formSiteHint"))];
      }
    }),
    rowCard("group", {
      icon: svg("folder"), label: t("formGroup"), value: f.group || muted(t("noGroup")),
      body: () => {
        const input = el("input", { type: "text", value: f.group || "", placeholder: t("groupPlaceholder"), "aria-label": t("formGroup") });
        input.oninput = () => { f.group = input.value.trim(); setRowValue(input, f.group || muted(t("noGroup"))); };
        return [
          allGroups.length ? optionChips([{ value: "", label: t("noGroup") }, ...allGroups.map((g) => ({ value: g, label: g }))],
            f.group || "", (v) => { f.group = v; render(); }) : null,
          el("div", { class: "row group-input" }, input),
          el("p", { class: "hint" }, t("groupHint"))
        ];
      }
    }),    rowCard("clip", {
      icon: svg("download"), label: t("clipAction"), value: t("clip_" + f.clip),
      body: () => [optionChips(CLIP_MODES.map((m) => ({ value: m, label: t("clip_" + m) })), f.clip, (v) => { f.clip = v; render(); }),
        el("p", { class: "hint" }, t("hint_" + f.clip, ["…"]))]
    }),
    f.target?.type === "data_source" ? rowCard("detect", {
      icon: svg("refresh"), label: t("detectExisting"), value: canDetect ? "" : muted(t("detectNeedsUrl")),
      right: switchEl(f.detectExisting && canDetect, () => { f.detectExisting = !f.detectExisting; render(); }, !canDetect)
    }) : null
  );
  fill(view, head, sectionHead(t("formSettings")), settings,
    S.schema ? sectionHead(t("pageTitle")) : null, S.schema ? fieldsSection() : null);
  for (const img of view.querySelectorAll("img.pv-icon, img.pv-thumb")) img.onerror = () => img.remove();

  setActions(
    !f.isNew ? el("button", { type: "button", class: "ghost danger", onclick: () => removeForm(f) }, t("delete")) : null,
    el("button", { type: "button", class: "secondary", onclick: leaveEditor }, t("cancel")),
    el("button", { type: "button", class: "primary", onclick: saveEditor }, t("saveForm")));
}

// Notion-like icon picker: search, outline icons in the chosen colour, colour row.
function iconPicker(f, headIcon) {
  const grid = el("div", { class: "icon-grid", role: "listbox", "aria-label": t("iconAndColor") });
  const search = el("input", { type: "search", class: "icon-search", placeholder: t("searchIcons"), "aria-label": t("searchIcons") });
  const swatches = el("div", { class: "swatches" }, ...COLORS.map((c) =>
    el("button", { type: "button", class: `swatch c-${c}`, "data-color": c, title: t("color_" + c), "aria-label": t("color_" + c),
      onclick: () => { f.color = c; refresh(); } })));
  function refresh() {
    headIcon.replaceChildren(formIcon(f));
    const q = search.value.trim().toLowerCase();
    fill(grid, ...Object.entries(FORM_ICONS)
      .filter(([key, v]) => !q || key.includes(q) || v.k.includes(q))
      .map(([key]) => el("button", { type: "button", role: "option", "aria-selected": String(f.icon === key),
        class: "icon-choice" + (f.icon === key ? " on" : ""), title: key,
        onclick: () => { f.icon = key; refresh(); } }, formIcon({ icon: key, color: f.color }))));
    swatches.querySelectorAll(".swatch").forEach((s) => s.classList.toggle("on", s.dataset.color === f.color));
  }
  search.oninput = refresh;
  const pop = el("div", { class: "icon-popover", onkeydown: (e) => { if (e.key === "Escape") { S.open.delete("appearance"); render(); } } },
    search, grid, swatches);
  refresh();
  setTimeout(() => search.focus());
  return pop;
}

const pickWait = () => el("div", { class: "pick-wait" }, el("span", { class: "busy" }, t("pickWaiting")),
  el("button", { type: "button", class: "ghost", onclick: () => { stopPicking(); render(); } }, t("cancel")));

function fieldsSection() {
  const f = S.form;
  const entries = orderedKeys(S.schema, f).map((n) => [n, S.schema[n]]);
  const editable = entries.filter(([n, p]) => isPageKey(n) || sourcesFor(p.type).length);
  const readonly = entries.filter(([n, p]) => !isPageKey(n) && !sourcesFor(p.type).length).map(([n]) => n);
  const hiddenSet = new Set(f.hidden);
  const visible = editable.filter(([n]) => !hiddenSet.has(n));
  const hidden = editable.filter(([n]) => hiddenSet.has(n));

  const row = ([n, p]) => (isPageKey(n) ? pageFieldRow(n) : fieldRow(n, p));
  const list = el("div", { class: "group drag-list" }, ...visible.map(row));
  const hiddenList = el("div", { class: "group drag-list" }, ...hidden.map(row));
  // One order for both lists: visible fields first, then hidden ones.
  const sync = () => {
    const names = (l) => [...l.querySelectorAll(":scope > .fr")].map((c) => c.dataset.name);
    f.order = [...names(list), ...names(hiddenList)];
    const hiddenNow = names(hiddenList);
    if (JSON.stringify(hiddenNow) !== JSON.stringify(f.hidden.filter((n) => hiddenNow.includes(n))) || hiddenNow.length !== f.hidden.length) {
      f.hidden = hiddenNow;
      render(); // a row moved between visible and hidden
    }
  };
  sortable([list, hiddenList], sync);

  const hiddenOpen = S.open.has("hiddenGroup");
  const hiddenBox = hidden.length ? el("details", { class: "hidden-group", open: hiddenOpen,
      ontoggle: (e) => (e.target.open ? S.open.add("hiddenGroup") : S.open.delete("hiddenGroup")) },
    el("summary", {}, svg("chevron", "sm"), t("hiddenFields", [String(hidden.length)])),
    hiddenList) : null;

  return [
    list,
    hiddenBox,
    readonly.length ? el("p", { class: "readonly-note" }, t("readOnly", [readonly.map(nm).join(", ")])) : null
  ];
}

// Page icon / image in the editor: the same row as a property (handle, name, source badge, clear, hide).
function pageFieldRow(key) {
  const f = S.form;
  const isIcon = key === "__pageIcon";
  const cfg = isIcon ? f.pageIcon : f.image;
  const openKey = "f:" + key;
  const open = S.open.has(openKey);
  const isHidden = f.hidden.includes(key);
  const label = isIcon ? t("pageIcon") : t("pageImage");
  const value = cfg.source === "none" ? muted(t("emptyValue"))
    : el("span", { class: "badge" }, cfgLabel(isIcon ? "icon_" : "img_", cfg));
  const head = el("div", { class: "rc-head" },
    el("button", { type: "button", class: "handle", title: t("dragToMove"), "aria-label": t("dragToMove") + ": " + label }, svg("grip")),
    el("button", { type: "button", class: "rc-main", "aria-expanded": String(open), onclick: () => toggleOpen(openKey) },
      el("span", { class: "rc-label" }, label), el("span", { class: "rc-value" }, value)),
    cfg.source !== "none" ? el("button", { type: "button", class: "ghost icon sm", title: t("clearValue"), "aria-label": t("clearValue"),
      onclick: () => { if (isIcon) f.pageIcon = { source: "none" }; else f.image = { ...f.image, source: "none" }; render(); } }, svg("x")) : null,
    el("button", { type: "button", class: "ghost icon sm", title: t(isHidden ? "showField" : "hideField"), "aria-label": t(isHidden ? "showField" : "hideField"),
      onclick: () => { f.hidden = isHidden ? f.hidden.filter((n) => n !== key) : [...f.hidden, key]; render(); } },
      svg(isHidden ? "eye" : "eyeOff")));
  const body = open ? el("div", { class: "rc-body" }, ...(isIcon ? iconBody(f, "__icon", render) : imageBody(f, "__image", render))) : null;
  return el("div", { class: "rc fr" + (open ? " open" : ""), "data-name": key }, head, body);
}

function fieldRow(name, prop) {
  const f = S.form;
  const key = "f:" + name;
  const open = S.open.has(key);
  const m = f.fields[name];
  const isHidden = f.hidden.includes(name);
  const valueEl = el("span", { class: "rc-value" }, valueLabel(prop, m));
  const head = el("div", { class: "rc-head" },
    el("button", { type: "button", class: "handle", title: t("dragToMove"), "aria-label": t("dragToMove") + ": " + nm(name) }, svg("grip")),
    el("button", { type: "button", class: "rc-main", "aria-expanded": String(open), onclick: () => toggleOpen(key) },
      S.settings.typeIcons ? el("span", { class: "type-ico" }, TYPE_ICON[prop.type] || "") : null,
      el("span", { class: "rc-label", title: name }, nm(name)), valueEl),
    m ? el("button", { type: "button", class: "ghost icon sm", title: t("clearValue"), "aria-label": t("clearValue"),
      onclick: () => { delete f.fields[name]; render(); } }, svg("x")) : null,
    el("button", { type: "button", class: "ghost icon sm", title: t(isHidden ? "showField" : "hideField"), "aria-label": t(isHidden ? "showField" : "hideField"),
      onclick: () => {
        f.hidden = isHidden ? f.hidden.filter((n) => n !== name) : [...f.hidden, name];
        render();
      } }, svg(isHidden ? "eye" : "eyeOff")));
  return el("div", { class: "rc fr" + (open ? " open" : ""), "data-name": name }, head, open ? fieldBody(name, prop, valueEl) : null);
}

// Expanded property row: pick a page source, pick an element, or type a fixed value.
function fieldBody(name, prop, valueEl) {
  const f = S.form;
  const m = f.fields[name];
  const all = sourcesFor(prop.type);
  const sources = all.filter((s) => s !== "static" && s !== "element");
  const canPick = all.includes("element");
  const body = el("div", { class: "rc-body" });

  if (sources.length || canPick) {
    body.append(el("div", { class: "body-label" }, t("fromPage")),
      optionChips([
        ...sources.map((s) => ({ value: s, label: t("src_" + s) })),
        ...(canPick ? [{ value: "element", label: t("src_element"), icon: svg("pick", "sm"), cls: "pick" }] : [])
      ], m?.source, (v) => {
        if (v === "element") return startPicking(name);
        f.fields[name] = { source: v };
        render();
      }));
    if (S.picking === name) body.append(pickWait());
    else if (m?.source === "element") {
      body.append(el("div", { class: "pick-info" }, el("code", { title: m.selector }, m.selector),
        el("span", { class: "pick-preview" }, previewText(prop, m)),
        el("button", { type: "button", class: "ghost", onclick: () => startPicking(name) }, t("pickAgain"))));
    } else if (m?.source === "selection") {
      body.append(el("div", { class: "map-preview" }, previewText(prop, m)), el("p", { class: "hint" }, t("selectionHint")));
    } else if (m && m.source !== "static") {
      body.append(el("div", { class: "map-preview" }, previewText(prop, m)));
    }
  }

  body.append(el("div", { class: "body-label" }, t("fixedValue")));
  const input = makeInput(prop, m?.source === "static" ? m.value : undefined, {
    onChange: () => {
      const raw = input.raw();
      if (isEmptyRaw(raw)) { if (f.fields[name]?.source === "static") delete f.fields[name]; }
      else f.fields[name] = { source: "static", value: raw };
      fill(valueEl, valueLabel(prop, f.fields[name]));
      if (f.fields[name]?.source === "static") body.querySelectorAll(".opt.on").forEach((b) => b.classList.remove("on"));
    }
  });
  body.append(el("div", { class: "static-input" }, input.el));
  return body;
}

// Sortable lists. A row is dragged by its handle: it follows the pointer, a gap shows where it will land,
// and the other rows slide out of the way. With several lists a row can move between them (e.g. into a
// group, or among hidden fields). Arrow keys on a handle move the row one place.
function sortable(lists, onDrop) {
  lists = lists.filter(Boolean);
  const rowsOf = (l) => [...l.children].filter((c) => c.classList.contains("fr") || c.classList.contains("drag-placeholder"));

  for (const list of lists) {
    list.addEventListener("pointerdown", (e) => {
      const handle = e.target.closest(".handle");
      if (!handle || e.button !== 0 || handle.closest(".drag-list") !== list) return;
      e.preventDefault();
      start(handle.closest(".fr"), e);
    });
    list.addEventListener("keydown", (e) => {
      const handle = e.target.closest(".handle");
      if (!handle || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
      e.preventDefault();
      const item = handle.closest(".fr");
      const rows = rowsOf(list);
      const i = rows.indexOf(item);
      const j = e.key === "ArrowUp" ? i - 1 : i + 1;
      if (j < 0 || j >= rows.length) return;
      if (e.key === "ArrowUp") list.insertBefore(item, rows[j]); else rows[j].after(item);
      handle.focus();
      onDrop();
    });
  }

  // Animates rows from where they were to where they are now (FLIP).
  function slide(change) {
    const rows = lists.flatMap(rowsOf).filter((r) => !r.classList.contains("dragging"));
    const before = new Map(rows.map((r) => [r, r.getBoundingClientRect().top]));
    change();
    for (const r of rows) {
      const d = before.get(r) - r.getBoundingClientRect().top;
      if (!d) continue;
      r.style.transition = "none";
      r.style.transform = `translateY(${d}px)`;
      requestAnimationFrame(() => { r.style.transition = "transform .16s ease"; r.style.transform = ""; });
    }
  }

  function start(item, e) {
    const scroller = $("#view");
    const rect = item.getBoundingClientRect();
    const grabY = e.clientY - rect.top;
    let y = e.clientY;
    const ph = el("div", { class: "drag-placeholder" });
    ph.style.height = rect.height + "px";
    item.before(ph);
    Object.assign(item.style, { position: "fixed", left: rect.left + "px", top: rect.top + "px", width: rect.width + "px", zIndex: 50 });
    item.classList.add("dragging");
    document.body.classList.add("is-dragging");

    const place = () => {
      item.style.top = y - grabY + "px";
      const over = lists.find((l) => {
        const b = l.getBoundingClientRect();
        return b.height > 0 && y >= b.top - 6 && y <= b.bottom + 6;
      }) || ph.parentElement;
      const rows = rowsOf(over).filter((r) => r !== ph && r !== item);
      const next = rows.find((r) => { const b = r.getBoundingClientRect(); return y < b.top + b.height / 2; });
      const inOver = ph.parentElement === over;
      const atEnd = inOver && rows.every((r) => r.compareDocumentPosition(ph) & Node.DOCUMENT_POSITION_FOLLOWING);
      const inPlace = next ? inOver && ph.nextElementSibling === next : atEnd;
      if (!inPlace) slide(() => (next ? over.insertBefore(ph, next) : rows.length ? rows.at(-1).after(ph) : over.prepend(ph)));
    };    let raf = 0;
    const tick = () => {
      const b = scroller.getBoundingClientRect();
      const step = y < b.top + 40 ? -8 : y > b.bottom - 40 ? 8 : 0;
      if (step) { scroller.scrollBy(0, step); place(); }
      raf = requestAnimationFrame(tick);
    };
    const move = (ev) => { y = ev.clientY; place(); };
    const end = () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      // Glide into the gap, then take its place.
      const target = ph.getBoundingClientRect();
      item.style.transition = "top .14s ease";
      item.style.top = target.top + "px";
      setTimeout(() => {
        ph.replaceWith(item);
        item.removeAttribute("style");
        item.classList.remove("dragging");
        document.body.classList.remove("is-dragging");
        onDrop();
      }, 140);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    raf = requestAnimationFrame(tick);
  }
}
// Deleting a form happens at once; Undo puts it back where it was.
async function removeForm(f) {
  const forms = await getForms();
  const at = forms.findIndex((x) => x.id === f.id);
  const original = forms[at];
  await deleteForm(f.id);
  S.editStart = null;
  go("home");
  toast(t("toastFormDeleted", [f.name || t("untitled")]), t("undo"), async () => {
    const now = await getForms();
    now.splice(Math.max(0, at), 0, original);
    await setForms(now);
    render();
  });
}

// Leaving the editor with unsaved changes asks first, in the footer.
function leaveEditor() {
  const dirty = S.view === "edit" && S.editStart !== null && JSON.stringify(S.form) !== S.editStart;
  if (!dirty) return go("home");
  setStatus(t("unsavedChanges"));
  setActions(
    el("button", { type: "button", class: "ghost danger", onclick: () => { S.editStart = null; go("home"); } }, t("discard")),
    el("button", { type: "button", class: "secondary", onclick: () => { setStatus(""); renderEditor(); } }, t("keepEditing")),
    el("button", { type: "button", class: "primary", onclick: saveEditor }, t("saveForm")));
}

async function saveEditor() {
  const f = S.form;
  if (!f.target) return setStatus(t("errNoTarget"), "error");
  if (!f.name.trim()) f.name = nm(f.target.title) || t("untitled");
  f.urlPattern = normalizePattern(f.urlPattern || "");
  delete f.isNew;
  await saveForm(f);
  go("clip", f);
}

/* ---------- element picking ---------- */

async function startPicking(key) {
  if (S.view === "clip") keepValues();
  S.picking = key;
  render();
  try {
    const type = key.startsWith("__") ? "image" : S.schema?.[key]?.type;
    await chrome.scripting.executeScript({ target: { tabId: S.tab.id }, func: (t) => { window.__snipPickType = t; }, args: [type] });
    await chrome.scripting.executeScript({ target: { tabId: S.tab.id }, files: ["src/picker.js"] });
  } catch {
    S.picking = null;
    setStatus(t("errCannotPick"), "error");
    render();
  }
}

function stopPicking() {
  S.picking = null;
  if (S.tab) chrome.scripting.executeScript({ target: { tabId: S.tab.id }, func: () => window.__snipPickerStop?.() }).catch(() => {});
}

/* ---------- selection follows the page ---------- */

let selSeq = 0;
async function onSelectionChange() {
  if (S.picking || !S.tab) return;
  const my = ++selSeq;
  const page = await extractPage(S.tab);
  if (my !== selSeq || page.restricted) return;
  const before = S.page?.selectionText || "";
  S.page = page;
  if ((page.selectionText || "") === before) return;
  if (S.view === "clip" && S.schema) {
    keepValues("selection");
    // Selecting text on a page usually means "save this part".
    if (!S.modeChosen && (S.form.clip === "page" || S.form.clip === "selection")) {
      S.mode = page.selection?.length ? "selection" : null;
    }
    renderClip();
  } else if (S.view === "edit") {
    render();
  }
}

chrome.runtime.onMessage.addListener((m, sender, sendResponse) => {
  // The toolbar icon was clicked again (setting "open / close").
  if (m.type === "snip-close") {
    if (m.windowId === S.windowId) window.close();
    return;
  }
  // Second click on the icon ("open" behaviour): save what the panel shows, if it shows a form.
  if (m.type === "snip-save") {
    if (m.windowId !== S.windowId) return;
    const btn = S.view === "clip" ? $("#save") : null;
    if (btn && !btn.disabled) btn.click();
    sendResponse(!!btn);
    return;
  }
  if (m.type === "snip-toast") return void toast(m.text);
  // The toolbar icon was clicked: this tab is now readable (activeTab), read it again.
  if (m.type === "snip-refresh") {
    if (S.view === "clip") { S.fields = []; S.schema = null; S.existing = null; }
    refreshPage().then(() => { renderBanners(); render(); });
    return;
  }
  if (sender.tab?.id !== S.tab?.id) return;
  if (m.type === "snip-selection") return void onSelectionChange();
  if (!S.picking) return;
  if (m.type === "snip-picked") {
    const pick = { source: "element", selector: m.selector, preview: m.preview };
    if (S.picking === "__image") S.form.image = { ...S.form.image, ...pick };
    else if (S.picking === "__snipImage") S.snip.image = { ...S.snip.image, ...pick };
    else if (S.picking === "__icon") S.form.pageIcon = { ...S.form.pageIcon, ...pick };
    else if (S.picking === "__snipIcon") S.snip.pageIcon = { ...S.snip.pageIcon, ...pick };
    else S.form.fields[S.picking] = pick;
    S.picking = null;
    if (S.view === "clip") keepValues();
    readElementsInTab(S.tab.id, effForm()).then((els) => { S.elements = els; render(); });
  } else if (m.type === "snip-pick-cancel") {
    S.picking = null;
    render();
  }
});

/* ---------- start ---------- */

async function init() {
  localize(document);
  initTheme();
  // Tell the background this window has the panel open (so a click on the icon can close it).
  // Chrome stops the background after a while; the port then drops and we reconnect, which wakes it
  // and tells it again that the panel is open.
  chrome.windows.getCurrent().then((w) => {
    S.windowId = w.id;
    const connect = () => chrome.runtime.connect({ name: "panel:" + w.id }).onDisconnect.addListener(() => setTimeout(connect, 200));
    connect();
  });
  $("#openOptions").replaceChildren(svg("settings"));
  $("#openOptions").onclick = () => chrome.runtime.openOptionsPage();
  $("#back").replaceChildren(svg("back"));
  $("#editBtn").replaceChildren(svg("pencil"));
  $("#back").onclick = () => (S.view === "edit" ? leaveEditor() : go("home"));
  // Ctrl+Enter (Cmd+Enter) saves: the page in the save view, the form in the editor.
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey)) return;
    if (S.view === "clip") $("#save")?.click();
    if (S.view === "edit") { e.preventDefault(); saveEditor(); }
  });
  S.settings = await getSettings();
  // Show the panel straight away; the page is read in the background and the view updated.
  render();
  await refreshPage();
  renderBanners();
  render();

  // Follow the active tab: the panel stays open while the user browses.
  let timer;
  const onTabChange = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if (S.picking) stopPicking();
      if (S.view === "clip") {
        // A new page: start from the form again.
        S.fields = [];
        S.existing = null; S.schema = null; S.mode = null; S.modeChosen = false;
        S.snip = structuredClone({ pageIcon: S.form.pageIcon, image: S.form.image });
        setStatus(""); // "✓ Saved" belonged to the previous page
      }
      await refreshPage();
      renderBanners();
      render();
    }, 200);
  };
  chrome.tabs.onActivated.addListener(onTabChange);
  chrome.tabs.onUpdated.addListener((id, info) => { if (id === S.tab?.id && info.status === "complete") onTabChange(); });
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.settings) getSettings().then((s) => { S.settings = s; if (S.view !== "home") render(); });
    if ((changes.forms || changes.token || changes.groups) && S.view === "home") render();
  });
  // Close the icon picker on a click outside it.
  document.addEventListener("click", (e) => {
    // composedPath() is fixed when the click starts, so it still works when the click re-rendered the target.
    const inside = e.composedPath().some((n) => n.classList?.contains("icon-popover") || n.classList?.contains("head-icon"));
    if (S.open.has("appearance") && !inside) {
      S.open.delete("appearance");
      render();
    }
  });
  chrome.permissions.onAdded.addListener(renderBanners);
  chrome.permissions.onRemoved.addListener(renderBanners);
}

init().catch((e) => {
  console.error(e);
  setStatus(e.message, "error");
});
