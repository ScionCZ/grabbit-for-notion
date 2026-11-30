// Injected into the active tab with chrome.scripting.executeScript.
// The value of this IIFE (the script's last expression) is returned to the extension:
// { meta, article: Block[] | null, selection: Block[] | null, selectionText }
(() => {
  const MAX_TEXT = 2000;   // characters per rich text object
  const MAX_ITEMS = 100;   // rich text objects per block, children per request
  const MAX_BLOCKS = 1000; // safety cap for very long pages

  const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "SVG", "CANVAS", "BUTTON", "INPUT", "SELECT",
    "TEXTAREA", "OPTION", "OBJECT", "EMBED", "AUDIO", "MAP", "HEAD", "META", "LINK", "SOURCE", "TRACK"]);
  const BLOCK = new Set(["ADDRESS", "ARTICLE", "ASIDE", "BLOCKQUOTE", "CENTER", "DETAILS", "DIALOG", "DD", "DIV", "DL",
    "DT", "FIELDSET", "FIGCAPTION", "FIGURE", "FOOTER", "FORM", "H1", "H2", "H3", "H4", "H5", "H6", "HEADER", "HGROUP",
    "HR", "IFRAME", "IMG", "LI", "MAIN", "NAV", "OL", "P", "PICTURE", "PRE", "SECTION", "SUMMARY", "TABLE", "UL", "VIDEO"]);
  const BLOCK_SELECTOR = [...BLOCK].join(",").toLowerCase();
  const NOISE = [
    "nav", "aside", "footer", "form", "dialog", "[role=navigation]", "[role=banner]", "[role=complementary]",
    "[role=dialog]", "[aria-hidden=true]", "[hidden]", ".share", ".sharing", ".social", ".social-share", ".related",
    ".related-posts", ".comments", "#comments", ".advertisement", ".ad-slot", ".ads", ".newsletter", ".cookie",
    ".cookies", ".breadcrumb", ".breadcrumbs", ".sidebar", ".toc-mobile", ".skip-link"
  ].join(",");
  const PREFERRED = "article, main, [role=main], [itemprop=articleBody], .post-content, .entry-content, .article-body, .article-content, .post-body, .markdown-body, #content";
  const EMBEDDABLE = /(youtube\.com|youtube-nocookie\.com|youtu\.be|vimeo\.com|loom\.com|figma\.com|codepen\.io|codesandbox\.io|google\.com\/maps|spotify\.com|soundcloud\.com|twitter\.com|x\.com|gist\.github\.com|miro\.com|docs\.google\.com)/i;

  // "live" = converting the rendered page (visibility and noise filters apply);
  // a selection is a detached fragment, so there everything the user picked is kept.
  let live = false;
  const visible = (el) => !live || typeof el.checkVisibility !== "function" || el.checkVisibility();
  const noisy = (el) => live && el.matches(NOISE);

  const abs = (u) => {
    if (!u) return null;
    try {
      const x = new URL(u.trim(), document.baseURI);
      return (x.protocol === "http:" || x.protocol === "https:") && x.href.length <= 2000 ? x.href : null;
    } catch {
      return null;
    }
  };

  /* ---------- inline content → rich text ---------- */

  const sameAnn = (a, b) =>
    !!a.bold === !!b.bold && !!a.italic === !!b.italic && !!a.code === !!b.code &&
    !!a.strikethrough === !!b.strikethrough && !!a.underline === !!b.underline;

  function push(out, text, ann, link) {
    const last = out[out.length - 1];
    if (last && last.link === link && sameAnn(last.ann, ann)) last.text += text;
    else out.push({ text, ann, link });
  }

  function inlineNode(c, ann, link, out) {
    if (c.nodeType === Node.TEXT_NODE) {
      const s = c.nodeValue.replace(/\s+/g, " ");
      if (s) push(out, s, ann, link);
      return;
    }
    if (c.nodeType !== Node.ELEMENT_NODE) return;
    const tag = c.tagName;
    if (SKIP.has(tag) || tag === "IMG" || tag === "PICTURE" || tag === "IFRAME" || tag === "VIDEO" || !visible(c)) return;
    if (tag === "BR") return push(out, "\n", ann, link);
    const blocky = BLOCK.has(tag);
    if (blocky && out.length && !/\n$/.test(out[out.length - 1].text)) push(out, "\n", ann, link);
    const a = { ...ann };
    if (tag === "B" || tag === "STRONG") a.bold = true;
    else if (tag === "I" || tag === "EM" || tag === "CITE" || tag === "DFN") a.italic = true;
    else if (tag === "CODE" || tag === "KBD" || tag === "SAMP" || tag === "TT") a.code = true;
    else if (tag === "S" || tag === "DEL" || tag === "STRIKE") a.strikethrough = true;
    else if (tag === "U" || tag === "INS") a.underline = true;
    const l = tag === "A" ? abs(c.getAttribute("href")) || link : link;
    for (const k of c.childNodes) inlineNode(k, a, l, out);
    if (blocky) push(out, "\n", ann, link);
  }

  function inline(node) {
    const out = [];
    for (const c of node.childNodes) inlineNode(c, {}, null, out);
    return out;
  }

  function toRT(items) {
    items = items.map((i) => ({ ...i, text: i.text.replace(/[ \t]*\n[ \t\n]*/g, "\n") }));
    while (items.length && !items[0].text.trim()) items.shift();
    while (items.length && !items[items.length - 1].text.trim()) items.pop();
    if (!items.length) return [];
    items[0].text = items[0].text.trimStart();
    items[items.length - 1].text = items[items.length - 1].text.trimEnd();
    const rt = [];
    for (const it of items) {
      for (let i = 0; i < it.text.length; i += MAX_TEXT) {
        const o = { type: "text", text: { content: it.text.slice(i, i + MAX_TEXT) } };
        if (it.link) o.text.link = { url: it.link };
        const ann = Object.fromEntries(Object.entries(it.ann).filter(([, v]) => v));
        if (Object.keys(ann).length) o.annotations = ann;
        rt.push(o);
      }
    }
    return rt;
  }

  const rtText = (rt) => rt.map((r) => r.text.content).join("");

  /* ---------- blocks ---------- */

  const blk = (type, data) => ({ object: "block", type, [type]: data });

  function textBlocks(type, rt) {
    const res = [];
    for (let i = 0; i < rt.length; i += MAX_ITEMS) res.push(blk(type, { rich_text: rt.slice(i, i + MAX_ITEMS) }));
    return res;
  }

  function children(el, out, depth) {
    let buf = [];
    const flush = () => {
      if (!buf.length) return;
      const items = [];
      for (const n of buf) inlineNode(n, {}, null, items);
      out.push(...textBlocks("paragraph", toRT(items)));
      buf = [];
    };
    for (const n of el.childNodes) {
      if (out.length >= MAX_BLOCKS) break;
      if (n.nodeType === Node.TEXT_NODE) { buf.push(n); continue; }
      if (n.nodeType !== Node.ELEMENT_NODE) continue;
      if (SKIP.has(n.tagName) || !visible(n) || noisy(n)) continue;
      if (BLOCK.has(n.tagName)) { flush(); block(n, out, depth); }
      else if (n.querySelector(BLOCK_SELECTOR)) { flush(); children(n, out, depth); }
      else buf.push(n);
    }
    flush();
  }

  function block(n, out, depth) {
    switch (n.tagName) {
      case "H1": return void out.push(...textBlocks("heading_1", toRT(inline(n))));
      case "H2": return void out.push(...textBlocks("heading_2", toRT(inline(n))));
      case "H3": case "H4": case "H5": case "H6":
        return void out.push(...textBlocks("heading_3", toRT(inline(n))));
      case "P":
        if (n.querySelector("img,picture,iframe,video,table,ul,ol,pre,blockquote,div")) return children(n, out, depth);
        return void out.push(...textBlocks("paragraph", toRT(inline(n))));
      case "BLOCKQUOTE": return void out.push(...textBlocks("quote", toRT(inline(n))));
      case "PRE": return void out.push(code(n));
      case "UL": case "OL": return list(n, out, depth);
      case "LI": return listItem(n, "bulleted_list_item", out, depth);
      case "HR": return void out.push(blk("divider", {}));
      case "IMG": return image(n, out);
      case "PICTURE": { const img = n.querySelector("img"); return img ? image(img, out) : undefined; }
      case "FIGURE": return figure(n, out, depth);
      case "TABLE": return table(n, out, depth);
      case "IFRAME": case "VIDEO": return embed(n, out);
      default: return children(n, out, depth);
    }
  }

  const LANGS = new Set(["bash", "c", "c#", "c++", "css", "dart", "diff", "docker", "elixir", "go", "graphql", "haskell",
    "html", "java", "javascript", "json", "kotlin", "latex", "lua", "makefile", "markdown", "matlab", "mermaid",
    "objective-c", "perl", "php", "plain text", "powershell", "python", "r", "ruby", "rust", "sass", "scala", "scss",
    "shell", "sql", "swift", "typescript", "xml", "yaml"]);
  const ALIAS = { js: "javascript", jsx: "javascript", mjs: "javascript", ts: "typescript", tsx: "typescript",
    py: "python", sh: "shell", zsh: "shell", console: "shell", csharp: "c#", cs: "c#", cpp: "c++", cc: "c++",
    yml: "yaml", md: "markdown", ps1: "powershell", ps: "powershell", dockerfile: "docker", rb: "ruby", rs: "rust",
    golang: "go", kt: "kotlin", htm: "html", svg: "xml", vue: "html", text: "plain text", plaintext: "plain text",
    txt: "plain text", tex: "latex", objc: "objective-c" };

  function code(n) {
    const hints = [n.className, n.querySelector("code")?.className, n.getAttribute("data-lang"),
      n.getAttribute("data-language"), n.parentElement?.className].join(" ").toLowerCase();
    const m = hints.match(/(?:language|lang|highlight-source|brush)[-:\s]+([\w#+-]+)/);
    let lang = m ? ALIAS[m[1]] || m[1] : "plain text";
    if (!LANGS.has(lang)) lang = "plain text";
    const text = n.textContent.replace(/\n$/, "");
    const rt = [];
    for (let i = 0; i < text.length && rt.length < MAX_ITEMS; i += MAX_TEXT) {
      rt.push({ type: "text", text: { content: text.slice(i, i + MAX_TEXT) } });
    }
    return blk("code", { rich_text: rt, language: lang });
  }

  function list(n, out, depth) {
    const type = n.tagName === "OL" ? "numbered_list_item" : "bulleted_list_item";
    for (const li of n.children) {
      if (li.tagName === "LI") listItem(li, type, out, depth);
      else if (!SKIP.has(li.tagName)) block(li, out, depth);
    }
  }

  // Notion accepts children two levels deep in one request: a list item at depth 0 keeps its
  // sub-list as children; anything deeper is flattened to the same level.
  function listItem(li, type, out, depth) {
    if (!visible(li) || noisy(li)) return;
    const items = [];
    const nested = [];
    for (const c of li.childNodes) {
      if (c.nodeType === Node.ELEMENT_NODE && (c.tagName === "UL" || c.tagName === "OL")) nested.push(c);
      else inlineNode(c, {}, null, items);
    }
    const rt = toRT(items);
    const kids = [];
    nested.forEach((x) => list(x, kids, depth + 1));
    if (!rt.length && !kids.length) return;
    const b = blk(type, { rich_text: rt.slice(0, MAX_ITEMS) });
    if (kids.length && depth === 0) b[type].children = kids.slice(0, MAX_ITEMS);
    out.push(b);
    if (kids.length && depth > 0) out.push(...kids);
  }

  function imgUrl(img) {
    const srcset = (img.getAttribute("srcset") || img.getAttribute("data-srcset") || "").split(",").pop()?.trim().split(/\s+/)[0];
    const cands = [live ? img.currentSrc : null, img.getAttribute("src"), img.getAttribute("data-src"),
      img.getAttribute("data-original"), img.getAttribute("data-lazy-src"), srcset];
    for (const c of cands) {
      const u = abs(c);
      if (u) return u;
    }
    return null;
  }

  function image(img, out, caption = []) {
    // Skip icons and tracking pixels.
    if (live && img.complete && img.naturalWidth && img.naturalWidth < 48 && img.naturalHeight < 48) return;
    const url = imgUrl(img);
    if (!url) return;
    out.push(blk("image", { type: "external", external: { url }, caption: caption.slice(0, MAX_ITEMS) }));
  }

  function figure(n, out, depth) {
    const imgs = [...n.querySelectorAll("img")];
    if (!imgs.length) return children(n, out, depth);
    const cap = n.querySelector("figcaption");
    const capRT = cap ? toRT(inline(cap)) : [];
    imgs.forEach((img, i) => image(img, out, i === imgs.length - 1 ? capRT : []));
  }

  function table(n, out, depth) {
    // Layout tables (tables inside tables) are treated as plain containers.
    if (n.querySelector("table") || depth > 0) return children(n, out, depth);
    const rows = [...n.rows].filter(visible).slice(0, MAX_ITEMS);
    if (!rows.length) return;
    const width = Math.min(Math.max(...rows.map((r) => r.cells.length)), 30);
    if (!width) return;
    if (width === 1) return children(n, out, depth);
    const children_ = rows.map((r) => {
      const cells = [...r.cells].slice(0, width).map((c) => toRT(inline(c)).slice(0, MAX_ITEMS));
      while (cells.length < width) cells.push([]);
      return blk("table_row", { cells });
    });
    const header = [...rows[0].cells].length > 0 && [...rows[0].cells].every((c) => c.tagName === "TH");
    out.push(blk("table", { table_width: width, has_column_header: header, has_row_header: false, children: children_ }));
  }

  function embed(n, out) {
    const url = abs(n.getAttribute("src") || n.querySelector("source")?.getAttribute("src"));
    if (!url) return;
    if (n.tagName === "VIDEO") return void out.push(blk("video", { type: "external", external: { url } }));
    if (EMBEDDABLE.test(url)) out.push(blk("embed", { url }));
  }

  function convert(root, isLive) {
    live = isLive;
    const out = [];
    try {
      children(root, out, 0);
    } finally {
      live = false;
    }
    return out.slice(0, MAX_BLOCKS);
  }

  /* ---------- page-level ---------- */

  function metaContent(...names) {
    for (const name of names) {
      const m = document.querySelector(`meta[property="${name}"], meta[name="${name}"], meta[itemprop="${name}"]`);
      if (m?.content?.trim()) return m.content.trim();
    }
    return "";
  }

  // Finds the element holding most of the readable text (a small Readability-like heuristic).
  function mainElement() {
    const scores = new Map();
    for (const p of document.body.querySelectorAll("p, pre, blockquote, li")) {
      if (p.closest(NOISE)) continue;
      const len = p.textContent.trim().length;
      if (len < 25) continue;
      let el = p.parentElement;
      let w = p.tagName === "LI" ? 0.5 : 1;
      for (let i = 0; el && i < 3; i++, el = el.parentElement, w /= 2) scores.set(el, (scores.get(el) || 0) + len * w);
    }
    let best = null;
    let top = 0;
    for (const [el, s] of scores) {
      const score = s * (el.matches(PREFERRED) ? 1.5 : 1);
      if (score > top) { top = score; best = el; }
    }
    if (!best || top < 300) best = document.querySelector("article, main, [role=main]") || document.body;
    return best;
  }

  function articleBlocks(title) {
    const blocks = convert(mainElement(), true);
    // Drop the article's own H1/H2 when it repeats the page title.
    const norm = (s) => s.toLowerCase().replace(/\s+/g, " ").trim();
    const i = blocks.findIndex((b) => b.type.startsWith("heading"));
    if (i > -1 && i < 3) {
      const h = norm(rtText(blocks[i][blocks[i].type].rich_text));
      if (h.length > 5 && norm(title).includes(h)) blocks.splice(i, 1);
    }
    return blocks;
  }

  function selectionBlocks() {
    const sel = getSelection();
    if (!sel || sel.isCollapsed || !sel.toString().trim()) return null;
    let root = document.createElement("div");
    for (let i = 0; i < sel.rangeCount; i++) root.appendChild(sel.getRangeAt(i).cloneContents());
    // A selection inside a code block or heading loses its wrapper: put it back.
    const anc = sel.getRangeAt(0).commonAncestorContainer;
    const ctx = (anc.nodeType === 1 ? anc : anc.parentElement)?.closest("pre, h1, h2, h3, h4, h5, h6, blockquote");
    if (ctx) {
      const wrap = document.createElement(ctx.tagName);
      wrap.className = ctx.className;
      wrap.append(...root.childNodes);
      root = document.createElement("div");
      root.append(wrap);
    }
    const blocks = convert(root, false);
    return blocks.length ? blocks : null;
  }

  const meta = {
    title: (metaContent("og:title", "twitter:title") || document.title || location.href).slice(0, 2000),
    url: location.href,
    canonical: document.querySelector("link[rel='canonical']")?.href || "",
    description: metaContent("description", "og:description", "twitter:description").slice(0, 2000),
    image: abs(metaContent("og:image", "og:image:url", "twitter:image")),
    // Prefer large PNG icons: Notion shows them better than .ico files.
    favicon: ["link[rel='apple-touch-icon']", "link[rel~='icon'][sizes='192x192']", "link[rel~='icon'][type='image/png']",
      "link[rel~='icon'][type='image/svg+xml']", "link[rel~='icon']"]
      .map((s) => abs(document.querySelector(s)?.getAttribute("href"))).find(Boolean) || null, // no guessing /favicon.ico: it is often missing
    siteName: metaContent("og:site_name", "application-name") || location.hostname.replace(/^www\./, ""),
    author: metaContent("author", "article:author", "twitter:creator"),
    published: metaContent("article:published_time", "datePublished", "date", "pubdate")
  };

  let article = null;
  let selection = null;
  try { selection = selectionBlocks(); } catch (e) { console.warn("[Grabbit] selection:", e); }
  try { article = articleBlocks(meta.title); } catch (e) { console.warn("[Grabbit] article:", e); }

  return { meta, article, selection, selectionText: (getSelection()?.toString() || "").slice(0, 5000) };
})();
