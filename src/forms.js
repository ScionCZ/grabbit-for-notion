// Forms: saved recipes that map page data onto the properties of a Notion database.
//
// form = {
//   id, name, icon (emoji), target: { type: "data_source" | "page", id, title, icon },
//   urlPattern: "amazon.de" | "*.example.com/blog/*" | "",
//   clip: "page" | "selection" | "bookmark" | "none",
//   detectExisting: boolean,      // update the page that already has this URL instead of creating a new one
//   fields: { [propertyName]: mapping },
//   hidden: [propertyName],       // filled in as mapped, but folded away in the clip view
//   pageIcon: { source: "none" | "favicon" | "form" | "emoji", emoji },
//   image: { source: "none" | "image" | "element", selector, preview, placement: "cover" | "content" | "both" }
// }
// mapping = { source: "title" | "url" | "description" | "image" | "favicon" | "siteName" | "author"
//                     | "published" | "today" | "selection" }
//         | { source: "element", selector, preview }   // picked on the page
//         | { source: "static", value }                // fixed value (raw field value)
import { textRT, plain } from "./notion.js";
import { FORM_ICONS } from "./icons.js";
import { cleanUrl } from "./url.js";

// The address used for the URL property and to find a page saved before.
export const pageUrl = (meta) => cleanUrl(meta?.url, meta?.canonical);

export const CLIP_MODES = ["page", "selection", "bookmark", "none"];

/* ---------- storage ---------- */

export async function getForms() {
  const { forms = [] } = await chrome.storage.local.get("forms");
  return forms;
}

// Replaces the whole list (keeps the user's order).
export async function setForms(forms) {
  await chrome.storage.local.set({ forms });
}

export async function saveForm(form) {
  const forms = await getForms();
  const i = forms.findIndex((f) => f.id === form.id);
  if (i > -1) forms[i] = form;
  else forms.push(form);
  await chrome.storage.local.set({ forms });
}

export async function deleteForm(id) {
  const forms = (await getForms()).filter((f) => f.id !== id);
  await chrome.storage.local.set({ forms });
  const { defaultFormId } = await chrome.storage.local.get("defaultFormId");
  if (defaultFormId === id) await chrome.storage.local.remove("defaultFormId");
}

export const newId = () => Math.random().toString(36).slice(2, 10);

/* ---------- URL matching ---------- */

// "amazon.de" matches any page on amazon.de and its subdomains;
// patterns with "*" or "/" are matched against the whole URL without the protocol.
export function matchesUrl(pattern, url) {
  if (!pattern?.trim() || !url) return false;
  let u;
  try { u = new URL(url); } catch { return false; }
  return pattern.split(/[\s,]+/).filter(Boolean).some((p) => {
    p = p.toLowerCase().replace(/^https?:\/\//, "");
    if (!/[*/]/.test(p)) {
      const host = u.hostname.toLowerCase();
      return host === p || host.endsWith("." + p) || host === "www." + p;
    }
    const re = new RegExp("^" + p.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*"));
    const target = (u.host + u.pathname + u.search).toLowerCase();
    return re.test(target) || re.test(target.replace(/^www\./, ""));
  });
}

/* ---------- sources ---------- */

// Which page sources make sense for a property type (in menu order).
export function sourcesFor(type) {
  switch (type) {
    case "title":
    case "rich_text":
      return ["title", "description", "url", "siteName", "author", "selection", "element", "static"];
    case "url":
      return ["url", "image", "favicon", "element", "static"];
    case "files":
      return ["image", "favicon", "element", "static"];
    case "number":
      return ["element", "selection", "static"];
    case "date":
      return ["today", "published", "element", "static"];
    case "select":
    case "status":
    case "multi_select":
      return ["siteName", "element", "selection", "static"];
    case "email":
    case "phone_number":
      return ["element", "selection", "static"];
    case "checkbox":
    case "people":
    case "relation":
      return ["static"];
    default:
      return []; // formula, rollup, created_time… are computed by Notion
  }
}

const IMAGE_NAME = /(image|img|cover|thumb|picture|photo)/;

// A sensible starting point when a form is created or its database changes.
export function defaultMappings(schema) {
  const fields = {};
  const used = new Set();
  const once = (key, m) => (used.has(key) ? undefined : (used.add(key), m));
  for (const [name, prop] of Object.entries(schema)) {
    const n = name.toLowerCase();
    let m;
    switch (prop.type) {
      case "title": m = { source: "title" }; break;
      case "url": m = IMAGE_NAME.test(n) ? once("image", { source: "image" }) : /(icon|favicon|logo)/.test(n) ? once("favicon", { source: "favicon" }) : once("url", { source: "url" }); break;
      case "files": m = IMAGE_NAME.test(n) ? once("image", { source: "image" }) : /(icon|favicon|logo)/.test(n) ? once("favicon", { source: "favicon" }) : undefined; break;
      case "rich_text":
        if (/(desc|excerpt|summary|abstract|intro)/.test(n)) m = once("desc", { source: "description" });
        else if (/(author|by|writer)/.test(n)) m = once("author", { source: "author" });
        else if (/(site|web|domain|source)/.test(n)) m = once("site", { source: "siteName" });
        break;
      case "date":
        if (/(publi|released)/.test(n)) m = once("published", { source: "published" });
        else if (/(saved|clipped|added|created)/.test(n)) m = once("today", { source: "today" });
        break;
    }
    if (m) fields[name] = m;
  }
  return fields;
}

// Properties in the form's order (form.order), then the rest with the title first.
export function orderedEntries(schema, form) {
  const order = (form.order || []).filter((n) => n in schema);
  const rest = Object.keys(schema).filter((n) => !order.includes(n))
    .sort((a, b) => (schema[b].type === "title") - (schema[a].type === "title"));
  return [...order, ...rest].map((n) => [n, schema[n]]);
}

export const COLORS = ["default", "gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"];

export const pickedSelectors = (form) => [...new Set([
  ...Object.values(form.fields || {}).filter((m) => m?.source === "element").map((m) => m.selector),
  ...(form.image?.source === "element" && form.image.selector ? [form.image.selector] : []),
  ...(form.pageIcon?.source === "element" && form.pageIcon.selector ? [form.pageIcon.selector] : [])
])];

// Injected into the page (chrome.scripting func): reads the picked elements.
export function readElements(selectors) {
  const http = (u) => (u && /^https?:\/\//i.test(u) ? u : null);
  const out = {};
  for (const sel of selectors) {
    let el = null;
    try { el = document.querySelector(sel); } catch {}
    if (!el) { out[sel] = null; continue; }
    const img = el.tagName === "IMG" ? el : el.querySelector("img") || el.closest("a, div, span, figure")?.querySelector("img");
    const a = el.closest("a[href]") || el.querySelector("a[href]");
    const text = (el.innerText || el.textContent || el.getAttribute("content") || el.getAttribute("aria-label") || "")
      .replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
    // Raw text of the element and its short ancestors, including visually hidden parts:
    // shops split prices into pieces ("6" "." "96") and hide the decimal point.
    const texts = [];
    for (let cur = el, i = 0; cur && cur !== document.body && i < 5; cur = cur.parentElement, i++) {
      const s = (cur.textContent || "").replace(/\s+/g, " ").trim();
      if (s.length > 80) break;
      texts.push(s);
    }
    let src = null;
    if (img) {
      src = http(img.getAttribute("data-old-hires")) || http(img.currentSrc) || http(img.src) ||
        http((img.getAttribute("srcset") || "").split(",").pop()?.trim().split(/\s+/)[0]);
      // Some shops keep the large image in a JSON attribute: take the biggest one.
      if (!src) {
        try { src = Object.keys(JSON.parse(img.getAttribute("data-a-dynamic-image") || "{}")).pop() || null; } catch {}
      }
    }
    out[sel] = {
      text: text.slice(0, 5000),
      texts,
      value: "value" in el && typeof el.value === "string" ? el.value : null,
      href: a?.href || null,
      src
    };
  }
  return out;
}

export async function readElementsInTab(tabId, form) {
  const selectors = pickedSelectors(form);
  if (!selectors.length) return {};
  try {
    const [res] = await chrome.scripting.executeScript({ target: { tabId }, func: readElements, args: [selectors] });
    return res?.result || {};
  } catch {
    return {};
  }
}

/* ---------- value conversion ---------- */

export const today = () => new Date().toLocaleDateString("sv-SE"); // YYYY-MM-DD, local time

// "1.299,00 €" / "$1,299.00" / "19,99€19,99" → "1299" / "1299" / "19.99"
export function parseNumber(text) {
  const m = String(text).replace(/ /g, " ").match(/-?\d[\d.,' ]*/);
  if (!m) return undefined;
  let s = m[0].replace(/[' ]/g, "").replace(/[.,]$/, "");
  const lastDot = s.lastIndexOf(".");
  const lastComma = s.lastIndexOf(",");
  if (lastDot > -1 && lastComma > -1) {
    const dec = lastDot > lastComma ? "." : ",";
    s = s.split(dec === "." ? "," : ".").join("").replace(",", ".");
  } else if (lastComma > -1 || lastDot > -1) {
    const sep = lastComma > -1 ? "," : ".";
    const parts = s.split(sep);
    // one separator followed by exactly three digits is a thousands separator
    s = parts.length === 2 && parts[1].length !== 3 ? parts.join(".") : parts.join("");
  }
  const n = Number(s);
  return Number.isFinite(n) ? String(n) : undefined;
}

const numbersIn = (s) =>
  [...String(s ?? "").replace(/ /g, " ").matchAll(/-?\d[\d.,' ]*/g)].map((m) => parseNumber(m[0])).filter(Boolean);

// The number in a picked element. When only part of a price was picked ("6" of "CHF 6⁹⁶"),
// a short ancestor holding the same number with decimals ("CHF6.96") wins.
export function numberFromElement(e) {
  const texts = e.texts?.length ? e.texts : [e.text];
  const own = numbersIn(texts[0])[0] ?? numbersIn(e.text)[0] ?? numbersIn(e.value)[0];
  if (own === undefined || own.includes(".")) return own;
  for (const s of texts.slice(1)) {
    const better = numbersIn(s).find((n) => n.includes(".") && Math.trunc(Number(n)) === Number(own));
    if (better) return better;
  }
  return own;
}

export function parseDate(text) {
  const s = String(text).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const cz = s.match(/(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})/);
  if (cz) return `${cz[3]}-${cz[2].padStart(2, "0")}-${cz[1].padStart(2, "0")}`;
  const t = Date.parse(s);
  return Number.isNaN(t) ? undefined : new Date(t).toLocaleDateString("sv-SE");
}

const httpOnly = (v) => (/^https?:\/\//i.test(v || "") ? v : undefined);

function findOption(prop, name) {
  const opts = prop[prop.type]?.options || [];
  return opts.find((o) => o.name.toLowerCase() === name.toLowerCase())?.name;
}

// Converts a source value into the raw value a field holds (see fields.js).
export function coerce(prop, v) {
  if (v === undefined || v === null || v === "") return undefined;
  switch (prop.type) {
    case "number": return parseNumber(v);
    case "date": return parseDate(v);
    case "checkbox": return !!v;
    case "url":
    case "files": return httpOnly(String(v).trim());
    case "multi_select":
      return String(v).split(/[,;\n]/).map((s) => s.trim().slice(0, 100)).filter(Boolean)
        .map((s) => findOption(prop, s) || s);
    case "select": {
      const s = String(v).split("\n")[0].trim().replace(/,/g, " ").slice(0, 100);
      return findOption(prop, s) || s;
    }
    case "status": return findOption(prop, String(v).trim()); // status options can't be created via the API
    default: return String(v).trim();
  }
}

// ctx = { meta, selectionText, elements }
export function resolveRaw(prop, mapping, ctx) {
  if (!mapping) return undefined;
  if (mapping.source === "static") return mapping.value;
  const meta = ctx.meta || {};
  let v;
  switch (mapping.source) {
    case "title": v = meta.title; break;
    case "url": v = cleanUrl(meta.url, meta.canonical); break;
    case "description": v = meta.description; break;
    case "image": v = meta.image; break;
    case "favicon": v = meta.favicon; break;
    case "siteName": v = meta.siteName; break;
    case "author": v = meta.author; break;
    case "published": v = meta.published; break;
    case "today": v = today(); break;
    case "selection": v = ctx.selectionText; break;
    case "element": {
      const e = ctx.elements?.[mapping.selector];
      if (!e) return undefined;
      if (prop.type === "number") return numberFromElement(e);
      v = prop.type === "url" || prop.type === "files" ? e.src || e.href || e.text : e.text || e.value;
      break;
    }
  }
  return coerce(prop, v);
}

// Raw field value → Notion property value (undefined = leave unset).
export function serialize(type, raw) {
  const empty = raw === undefined || raw === null || raw === "" || (Array.isArray(raw) && !raw.length);
  switch (type) {
    case "title": return { title: textRT(String(raw ?? "").trim()) };
    case "rich_text": return empty ? undefined : { rich_text: textRT(String(raw).trim()) };
    case "number": return empty || !Number.isFinite(Number(raw)) ? undefined : { number: Number(raw) };
    case "url": case "email": case "phone_number": return empty ? undefined : { [type]: String(raw).trim() };
    case "checkbox": return { checkbox: !!raw };
    case "select": case "status": return empty ? undefined : { [type]: { name: raw } };
    case "multi_select": return empty ? undefined : { multi_select: raw.map((name) => ({ name })) };
    case "date": return empty ? undefined : { date: { start: raw } };
    case "people": return empty ? undefined : { people: raw.map((id) => ({ id })) };
    case "relation": return empty ? undefined : { relation: raw.map((r) => ({ id: r.id })) };
    case "files": {
      if (empty) return undefined;
      let name = "file";
      try { name = decodeURIComponent(new URL(raw).pathname.split("/").pop()) || "file"; } catch {}
      return { files: [{ name: name.slice(0, 100), type: "external", external: { url: raw } }] };
    }
    default: return undefined;
  }
}

// Builds Notion properties for a form without any UI (context menu quick save).
export function buildProperties(form, schema, ctx) {
  const props = {};
  for (const [name, prop] of Object.entries(schema)) {
    const v = serialize(prop.type, resolveRaw(prop, form.fields?.[name], ctx));
    if (v !== undefined) props[name] = v;
  }
  return props;
}

// Icon and image of the Notion page: { icon, cover, imageUrl, imageInContent }.
export function pageExtras(form, ctx) {
  const meta = ctx.meta || {};
  let icon = null;
  const pi = form.pageIcon || { source: "none" };
  if (pi.source === "favicon" && httpOnly(meta.favicon)) icon = { type: "external", external: { url: meta.favicon } };
  else if (pi.source === "form" && form.icon) icon = { type: "emoji", emoji: FORM_ICONS[form.icon]?.emoji || form.icon };
  else if (pi.source === "emoji" && pi.emoji) icon = { type: "emoji", emoji: pi.emoji };
  else if (pi.source === "element") {
    const src = httpOnly(ctx.elements?.[pi.selector]?.src);
    if (src) icon = { type: "external", external: { url: src } };
  }

  const im = form.image || { source: "none" };
  let imageUrl;
  if (im.source === "image") imageUrl = httpOnly(meta.image);
  else if (im.source === "element") {
    const e = ctx.elements?.[im.selector];
    imageUrl = httpOnly(e?.src) || undefined;
  }
  const placement = im.placement || "cover";
  return {
    icon,
    imageUrl,
    cover: imageUrl && placement !== "content" ? imageUrl : null,
    imageInContent: !!imageUrl && placement !== "cover"
  };
}

export const imageBlock = (url) => ({ object: "block", type: "image", image: { type: "external", external: { url } } });

// The property that holds the page URL, used to find a page saved before.
export function urlProperty(form, schema) {
  return Object.entries(form.fields || {}).find(
    ([name, m]) => m?.source === "url" && schema[name]?.type === "url"
  )?.[0];
}

export { plain };
