// Input components for Notion properties. Each field holds a "raw" value:
//   text types, number, date, select, status, url, files → string
//   multi_select, people → string[]      relation → { id, title }[]      checkbox → boolean
import { queryPages, listUsers } from "./notion.js";
import { t } from "./i18n.js";

export function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k !== null && k !== undefined && k !== false) e.append(k);
  return e;
}

// Display form of a Notion name: "I T E M" → "ITEM" → "Item", "DB - S H O P P I N G" → "DB - Shopping".
// Short all-caps words (URL, DB, CHF) stay as they are.
export function normalizeName(s) {
  let out = String(s ?? "").replace(/\s+/g, " ").trim();
  out = out.replace(/(?<![\p{L}\p{N}])(?:[\p{L}\p{N}] ){2,}[\p{L}\p{N}](?![\p{L}\p{N}])/gu, (m) => m.replace(/ /g, ""));
  out = out.replace(/(?<![\p{L}\p{N}])\p{Lu}[\p{Lu}\p{N}]{3,}(?![\p{L}\p{N}])/gu, (m) => m[0] + m.slice(1).toLowerCase());
  return out;
}

export const EDITABLE = new Set(["title", "rich_text", "number", "url", "email", "phone_number", "checkbox",
  "select", "status", "multi_select", "date", "people", "relation", "files"]);

export const TYPE_ICON = {
  title: "Aa", rich_text: "≡", number: "#", url: "🔗", email: "@", phone_number: "☎", checkbox: "☑",
  select: "▾", status: "◐", multi_select: "☰", date: "📅", people: "👤", relation: "↗", files: "📎"
};

// Notion-like page icon: emoji, image, or a plain page glyph.
export function pageIcon(icon) {
  if (icon?.emoji) return el("span", { class: "ico" }, icon.emoji);
  if (icon?.url) {
    const img = el("img", { src: icon.url, alt: "" });
    img.onerror = () => img.replaceWith("📄");
    return el("span", { class: "ico" }, img);
  }
  return el("span", { class: "ico muted" }, "📄");
}

// Popovers close on a click outside them; one listener serves all of them.
const openPops = new Set();
document.addEventListener("pointerdown", (e) => {
  const path = e.composedPath();
  for (const p of [...openPops]) if (!path.includes(p.root)) p.close();
});

// Notion-like multi-select: the selected options as chips; a click opens a searchable list
// where options are toggled (and, if allowed, created).
export function multiDropdown({ id, options, selected, allowCreate = false, onChange, loading = false }) {
  const sel = new Set(selected);
  let error = null;
  const trigger = el("button", { id, type: "button", class: "ms-trigger", "aria-haspopup": "listbox", "aria-expanded": "false" });
  const search = el("input", { type: "text", class: "ms-search", autocomplete: "off",
    placeholder: allowCreate ? t("searchOrCreate") : t("searchShort"), "aria-label": t("searchShort") });
  const list = el("ul", { class: "ms-list", role: "listbox", "aria-multiselectable": "true" });
  const pop = el("div", { class: "ms-pop", hidden: true }, search, list);
  const root = el("div", { class: "ms" }, trigger, pop);
  const optionOf = (v) => options.find((o) => o.value === v);

  const renderTrigger = () => trigger.replaceChildren(
    ...(sel.size
      ? [...sel].map((v) => el("span", { class: `chip on c-${optionOf(v)?.color || "default"}` }, optionOf(v)?.label ?? v))
      : [el("span", { class: "faint" }, loading ? t("loading") : t("emptyValue"))]),
    el("span", { class: "ms-chev", "aria-hidden": "true" }, "▾"));

  const toggle = (v) => {
    sel.has(v) ? sel.delete(v) : sel.add(v);
    renderTrigger();
    renderList();
    onChange?.();
  };
  const create = (label) => {
    const v = label.replace(/,/g, " ").trim().slice(0, 100);
    if (!v) return;
    if (!optionOf(v)) options.push({ value: v, label: v, color: "default" });
    search.value = "";
    if (!sel.has(v)) toggle(v); else renderList();
  };
  const matches = () => {
    const q = search.value.trim().toLowerCase();
    return options.filter((o) => !q || o.label.toLowerCase().includes(q));
  };
  function renderList() {
    if (error) return list.replaceChildren(el("li", { class: "error" }, error));
    const q = search.value.trim();
    const rows = matches().map((o) => el("li", { role: "option", "aria-selected": String(sel.has(o.value)),
        class: sel.has(o.value) ? "on" : "", onmousedown: (e) => e.preventDefault(), onclick: () => toggle(o.value) },
      el("span", { class: "ms-check", "aria-hidden": "true" }, sel.has(o.value) ? "✓" : ""),
      el("span", { class: `chip on c-${o.color || "default"}` }, o.label)));
    if (allowCreate && q && !options.some((o) => o.label.toLowerCase() === q.toLowerCase())) {
      rows.push(el("li", { class: "ms-create", onmousedown: (e) => e.preventDefault(), onclick: () => create(q) },
        el("span", { class: "ms-check" }, "+"), t("createOption", [q])));
    }
    if (!rows.length) rows.push(el("li", { class: "muted" }, loading ? t("loading") : t("noResults")));
    list.replaceChildren(...rows);
  }
  const close = () => {
    pop.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    openPops.delete(handle);
  };
  const open = () => {
    pop.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    openPops.add(handle);
    search.value = "";
    renderList();
    search.focus();
  };
  const handle = { root, close };
  trigger.onclick = () => (pop.hidden ? open() : close());
  search.oninput = renderList;
  search.onkeydown = (e) => {
    if (e.key === "Escape") { e.preventDefault(); close(); trigger.focus(); }
    if (e.key === "Enter") {
      e.preventDefault();
      const q = search.value.trim();
      const exact = options.find((o) => o.label.toLowerCase() === q.toLowerCase());
      if (exact) toggle(exact.value);
      else if (allowCreate && q) create(q);
      else if (matches()[0]) toggle(matches()[0].value);
    }
  };
  renderTrigger();
  return {
    el: root,
    raw: () => [...sel],
    setOptions(list_) {
      options = list_;
      loading = false;
      for (const v of [...sel]) if (!optionOf(v)) sel.delete(v);
      renderTrigger();
      if (!pop.hidden) renderList();
    },
    setError(msg) { error = msg; loading = false; renderTrigger(); }
  };
}

function chip(label, color, on, onToggle) {
  const c = el("button", { type: "button", class: `chip c-${color || "default"}${on ? " on" : ""}` }, label);
  c.onclick = () => c.classList.toggle("on", onToggle());
  return c;
}

// Returns { el (the input part only), raw() } or null for computed types.
// rows: "auto" (grows with the text) or a fixed number of lines, for title and text fields.
export function makeInput(prop, raw, { id, onChange, rows = "auto" } = {}) {
  const changed = () => onChange?.();
  switch (prop.type) {
    case "title":
    case "rich_text": {
      const auto = rows === "auto" || !rows;
      const input = el("textarea", { id, rows: auto ? 1 : rows, class: auto ? "autogrow" : "fixed" });
      input.value = raw ?? "";
      input.oninput = changed;
      // A title has no line breaks: Enter does not add one.
      if (prop.type === "title") input.onkeydown = (e) => { if (e.key === "Enter") e.preventDefault(); };
      return { el: input, raw: () => (prop.type === "title" ? input.value.replace(/\s*\n\s*/g, " ") : input.value) };
    }
    case "number": {
      const input = el("input", { id, type: "number", step: "any" });
      input.value = raw ?? "";
      input.oninput = changed;
      return { el: input, raw: () => input.value };
    }
    case "url":
    case "email":
    case "phone_number":
    case "files": {
      const type = { url: "url", email: "email", phone_number: "tel", files: "url" }[prop.type];
      const input = el("input", { id, type, placeholder: prop.type === "files" ? "https://…" : undefined });
      input.value = raw ?? "";
      input.oninput = changed;
      return { el: input, raw: () => input.value.trim() };
    }
    case "date": {
      const input = el("input", { id, type: "date" });
      input.value = raw ?? "";
      input.oninput = changed;
      return { el: input, raw: () => input.value };
    }
    case "checkbox": {
      const input = el("input", { id, type: "checkbox" });
      input.checked = !!raw;
      input.onchange = changed;
      return { el: input, raw: () => input.checked, inline: true };
    }
    case "select":
    case "status": {
      const opts = prop[prop.type]?.options || [];
      const sel = el("select", { id }, el("option", { value: "" }, "—"),
        ...opts.map((o) => el("option", { value: o.name }, o.name)));
      // A value read from the page may be a new select option: offer it too.
      if (raw && !opts.some((o) => o.name === raw) && prop.type === "select") sel.append(el("option", { value: raw }, raw + " ✚"));
      sel.value = raw || "";
      sel.onchange = changed;
      return { el: sel, raw: () => sel.value };
    }
    case "multi_select": {
      const opts = prop.multi_select?.options || [];
      const options = opts.map((o) => ({ value: o.name, label: o.name, color: o.color }));
      for (const n of raw || []) if (!options.some((o) => o.value === n)) options.push({ value: n, label: n, color: "default" });
      const dd = multiDropdown({ id, options, selected: raw || [], allowCreate: true, onChange: changed });
      return { el: dd.el, raw: dd.raw };
    }
    case "people": {
      const dd = multiDropdown({ id, options: [], selected: raw || [], onChange: changed, loading: true });
      listUsers()
        .then((users) => dd.setOptions(users.map((u) => ({ value: u.id, label: u.label, color: "default" }))))
        .catch((e) => dd.setError(e.message));
      return { el: dd.el, raw: dd.raw };
    }
    case "relation": {
      const ref = { dataSourceId: prop.relation?.data_source_id, databaseId: prop.relation?.database_id };
      const selected = new Map((raw || []).map((r) => [r.id, r.title]));
      const chips = el("div", { class: "chips" });
      const input = el("input", { id, type: "search", placeholder: t("searchPages"), autocomplete: "off" });
      const results = el("ul", { class: "results", hidden: true });
      const renderSel = () =>
        chips.replaceChildren(...[...selected].map(([pid, title]) =>
          el("button", { type: "button", class: "chip on c-default", title: t("remove"),
            onclick: () => { selected.delete(pid); renderSel(); changed(); } }, (title || t("untitled")) + "  ×")));
      let timer;
      let seq = 0;
      const search = async () => {
        const my = ++seq;
        results.hidden = false;
        results.replaceChildren(el("li", { class: "muted" }, t("loading")));
        try {
          const items = await queryPages(ref, input.value.trim());
          if (my !== seq) return;
          results.replaceChildren(...(items.length
            ? [el("li", { class: "list-head" }, t("linkPages")), ...items.map((it) => el("li", {
                onmousedown: (e) => e.preventDefault(),
                onclick: () => { selected.set(it.id, it.title); renderSel(); results.hidden = true; input.value = ""; changed(); }
              }, pageIcon(it.icon), el("span", { class: "name link-name" }, it.title || t("untitled"))))]
            : [el("li", { class: "muted" }, t("noResults"))]));
        } catch (e) {
          if (my === seq) results.replaceChildren(el("li", { class: "error" }, e.message));
        }
      };
      input.oninput = () => { clearTimeout(timer); timer = setTimeout(search, 300); };
      input.onfocus = search;
      input.onblur = () => setTimeout(() => (results.hidden = true), 150);
      renderSel();
      return {
        el: el("div", { class: "relation" }, chips, input, results),
        raw: () => [...selected].map(([pid, title]) => ({ id: pid, title }))
      };
    }
    default:
      return null;
  }
}

// A labelled field for the clip view.
export function makeField(name, prop, raw, opts = {}) {
  const id = "f_" + Math.random().toString(36).slice(2, 9);
  const input = makeInput(prop, raw, { id, onChange: opts.onChange, rows: opts.rows });
  if (!input) return null;
  const label = el("label", { for: id, title: name },
    opts.typeIcon ? el("span", { class: "type-ico" }, TYPE_ICON[prop.type] || "") : null, opts.label ?? name,
    opts.badge ? el("span", { class: "badge" + (opts.badgeWarn ? " warn" : "") }, opts.badge) : null);
  const wrap = el("div", { class: "field" + (input.inline ? " inline" : "") }, label, input.el);
  return { name, type: prop.type, el: wrap, raw: input.raw };
}
