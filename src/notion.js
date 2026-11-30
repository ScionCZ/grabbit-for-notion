// Minimal Notion API client for the extension (API version 2025-09-03: databases → data sources).
const API = "https://api.notion.com/v1";
export const NOTION_VERSION = "2025-09-03";
const MAX_CHILDREN = 100;
const MAX_TEXT = 2000;

const msg = (key, subs) => chrome.i18n.getMessage(key, subs) || key;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class NotionError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// Notion allows ~3 requests per second per integration: space calls 340 ms apart.
let gate = Promise.resolve();
function slot() {
  const turn = gate;
  gate = turn.then(() => sleep(340));
  return turn;
}

export async function notion(path, { method = "GET", body, token } = {}) {
  token ??= (await chrome.storage.local.get("token")).token;
  if (!token) throw new NotionError(msg("errNoToken"), 401, "no_token");

  for (let attempt = 0; ; attempt++) {
    await slot();
    let res;
    try {
      res = await fetch(API + path, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          "Notion-Version": NOTION_VERSION,
          "Content-Type": "application/json"
        },
        body: body ? JSON.stringify(body) : undefined
      });
    } catch {
      throw new NotionError(msg("errNetwork"), 0, "network");
    }
    // Retry only when Notion says nothing was done (rate limit / unavailable), so pages are never created twice.
    if ((res.status === 429 || res.status === 503) && attempt < 3) {
      await sleep((Number(res.headers.get("Retry-After")) || 2 ** attempt) * 1000);
      continue;
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      let text = data.message || `HTTP ${res.status}`;
      if (res.status === 401) text = msg("errUnauthorized");
      else if (data.code === "object_not_found") text = msg("errNotShared");
      throw new NotionError(text, res.status, data.code);
    }
    return data;
  }
}

/* ---------- helpers ---------- */

export const plain = (rt) => (rt || []).map((r) => r.plain_text ?? r.text?.content ?? "").join("");

export function pageTitle(page) {
  const prop = Object.values(page.properties || {}).find((p) => p.type === "title");
  return plain(prop?.title);
}

export function iconOf(icon) {
  if (!icon) return null;
  if (icon.type === "emoji") return { emoji: icon.emoji };
  const url = icon.external?.url || icon.file?.url || icon.custom_emoji?.url;
  return url ? { url } : null;
}

export function textRT(str, link) {
  const out = [];
  const s = String(str ?? "");
  for (let i = 0; i < s.length && out.length < 100; i += MAX_TEXT) {
    const o = { type: "text", text: { content: s.slice(i, i + MAX_TEXT) } };
    if (link) o.text.link = { url: link };
    out.push(o);
  }
  return out;
}

export function sourceBlock(meta) {
  let host = meta.siteName;
  try { host ||= new URL(meta.url).hostname.replace(/^www\./, ""); } catch {}
  return {
    object: "block",
    type: "paragraph",
    paragraph: {
      rich_text: [
        { type: "text", text: { content: msg("sourceLabel") + " " }, annotations: { color: "gray" } },
        { type: "text", text: { content: (meta.title || host || meta.url).slice(0, MAX_TEXT), link: { url: meta.url } } },
        ...(host ? [{ type: "text", text: { content: ` · ${host}` }, annotations: { color: "gray" } }] : [])
      ]
    }
  };
}

export const bookmarkBlock = (url) => ({ object: "block", type: "bookmark", bookmark: { url } });

export const noteBlock = (note) => ({
  object: "block",
  type: "callout",
  callout: { rich_text: textRT(note), icon: { type: "emoji", emoji: "💬" }, color: "gray_background" }
});

function mapBlocks(blocks, fn) {
  const out = [];
  for (const b of blocks) {
    const r = fn(b);
    if (!r) continue;
    const kids = r[r.type]?.children;
    if (kids && r.type !== "table") r[r.type].children = mapBlocks(kids, fn);
    out.push(r);
  }
  return out;
}

export const stripImages = (blocks) => mapBlocks(blocks, (b) => (b.type === "image" ? null : b));

// Notion refuses some external image URLs; this turns images into plain links so the rest still saves.
function imagesToLinks(blocks) {
  return mapBlocks(blocks, (b) => {
    if (b.type !== "image") return b;
    const url = b.image.external.url;
    const caption = plain(b.image.caption) || url.split("/").pop().split("?")[0] || url;
    return { object: "block", type: "paragraph", paragraph: { rich_text: textRT("🖼 " + caption.slice(0, 300), url) } };
  });
}

/* ---------- API calls ---------- */

export async function searchTargets(query = "") {
  const [ds, pages] = await Promise.all([
    notion("/search", { method: "POST", body: { query, filter: { property: "object", value: "data_source" }, page_size: 40 } }),
    notion("/search", { method: "POST", body: { query, filter: { property: "object", value: "page" }, page_size: 25 } })
  ]);
  const items = ds.results.map((d) => ({
    type: "data_source",
    id: d.id,
    title: plain(d.title) || plain(d.database_parent?.title) || "",
    icon: iconOf(d.icon)
  }));
  for (const p of pages.results) {
    // Rows of databases are pages too; skip them so the list shows real destinations.
    if (p.parent?.type === "data_source_id" || p.parent?.type === "database_id") continue;
    items.push({ type: "page", id: p.id, title: pageTitle(p), icon: iconOf(p.icon) });
  }
  return items;
}

const dsCache = new Map();
export async function getDataSource(id) {
  if (!dsCache.has(id)) {
    const p = notion(`/data_sources/${id}`);
    dsCache.set(id, p);
    p.catch(() => dsCache.delete(id));
  }
  return dsCache.get(id);
}

async function resolveDataSource({ dataSourceId, databaseId }) {
  if (dataSourceId) return dataSourceId;
  const db = await notion(`/databases/${databaseId}`);
  return db.data_sources?.[0]?.id;
}

// Pages in a related database, filtered by title.
export async function queryPages(ref, q) {
  const id = await resolveDataSource(ref);
  if (!id) return [];
  const ds = await getDataSource(id);
  const titleName = Object.keys(ds.properties).find((k) => ds.properties[k].type === "title");
  const body = { page_size: 25, sorts: [{ timestamp: "last_edited_time", direction: "descending" }] };
  if (q && titleName) body.filter = { property: titleName, title: { contains: q } };
  const r = await notion(`/data_sources/${id}/query`, { method: "POST", body });
  return r.results.map((p) => ({ id: p.id, title: pageTitle(p), icon: iconOf(p.icon) }));
}

let usersCache;
export function listUsers() {
  usersCache ??= notion("/users?page_size=100").then((r) =>
    r.results.filter((u) => u.type === "person").map((u) => ({ id: u.id, label: u.name || u.person?.email || u.id }))
  );
  usersCache.catch(() => (usersCache = null));
  return usersCache;
}

// Finds a page in the data source whose URL property equals the given URL.
export async function findPageByUrl(dataSourceId, propName, url) {
  const r = await notion(`/data_sources/${dataSourceId}/query`, {
    method: "POST",
    body: { page_size: 1, filter: { property: propName, url: { equals: url } } }
  });
  const p = r.results[0];
  return p ? { id: p.id, url: p.url, title: pageTitle(p) } : null;
}

export async function updatePage(pageId, properties, { icon, cover } = {}) {
  const body = { properties };
  if (icon) body.icon = icon;
  if (cover) body.cover = { type: "external", external: { url: cover } };
  try {
    return await notion(`/pages/${pageId}`, { method: "PATCH", body });
  } catch (e) {
    if (e.status !== 400 || !(body.icon || body.cover)) throw e;
    // An icon or cover URL Notion refuses must not block the property update.
    return notion(`/pages/${pageId}`, { method: "PATCH", body: { properties } });
  }
}

// icon: a Notion icon object ({ type: "emoji", emoji } or { type: "external", external: { url } })
export async function createPage({ target, properties, blocks = [], cover, icon }) {
  const parent =
    target.type === "data_source"
      ? { type: "data_source_id", data_source_id: target.id }
      : { type: "page_id", page_id: target.id };
  const body = { parent, properties, children: blocks.slice(0, MAX_CHILDREN) };
  if (cover) body.cover = { type: "external", external: { url: cover } };
  if (icon) body.icon = icon;

  let page;
  try {
    page = await notion("/pages", { method: "POST", body });
  } catch (e) {
    if (e.status !== 400 || !/image|cover|icon|url|children/i.test(e.message)) throw e;
    blocks = imagesToLinks(blocks);
    body.children = blocks.slice(0, MAX_CHILDREN);
    delete body.cover;
    if (body.icon?.type === "external") delete body.icon;
    page = await notion("/pages", { method: "POST", body });
  }

  // The API takes at most 100 blocks per request: append the rest in chunks.
  for (let i = MAX_CHILDREN; i < blocks.length; i += MAX_CHILDREN) {
    const chunk = blocks.slice(i, i + MAX_CHILDREN);
    try {
      await notion(`/blocks/${page.id}/children`, { method: "PATCH", body: { children: chunk } });
    } catch (e) {
      if (e.status !== 400) throw e;
      await notion(`/blocks/${page.id}/children`, { method: "PATCH", body: { children: imagesToLinks(chunk) } });
    }
  }
  return page;
}
