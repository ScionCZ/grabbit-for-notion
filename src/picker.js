// Injected into the page to let the user click an element. Sends back a CSS selector for it:
//   { type: "snip-picked", selector, preview }  or  { type: "snip-pick-cancel" }
(() => {
  window.__snipPickerStop?.();

  const msg = (k) => chrome.i18n.getMessage(k) || k;
  const Z = "2147483647";
  // Drawn on the web page itself, where the panel's styles do not apply.
  const C = { accent: "#2383e2", bar: "#191919", text: "#ffffff", fill: "rgba(35,131,226,.12)" };
  const ACCENT = C.accent;

  const box = document.createElement("div");
  Object.assign(box.style, {
    position: "fixed", zIndex: Z, pointerEvents: "none", border: `2px solid ${ACCENT}`,
    background: C.fill, borderRadius: "3px", transition: "all 60ms ease-out", display: "none"
  });
  const tag = document.createElement("div");
  Object.assign(tag.style, {
    position: "fixed", zIndex: Z, pointerEvents: "none", background: C.accent, color: C.text,
    font: "12px/1.4 system-ui, sans-serif", padding: "2px 6px", borderRadius: "3px",
    maxWidth: "360px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", display: "none"
  });
  const bar = document.createElement("div");
  Object.assign(bar.style, {
    position: "fixed", zIndex: Z, top: "12px", left: "50%", transform: "translateX(-50%)",
    background: C.bar, color: C.text, font: "13px/1.4 system-ui, sans-serif", padding: "8px 14px",
    borderRadius: "8px", boxShadow: "0 6px 20px rgba(0,0,0,.3)", pointerEvents: "none"
  });
  bar.textContent = msg("pickerBar");
  document.documentElement.append(box, tag, bar);

  let current = null;

  const preview = (el) => {
    if (el.tagName === "IMG") return "🖼 " + (el.alt || (el.currentSrc || el.src).split("/").pop().split("?")[0]);
    return (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80);
  };

  function show(el) {
    current = el;
    const r = el.getBoundingClientRect();
    Object.assign(box.style, { display: "block", left: r.left - 2 + "px", top: r.top - 2 + "px", width: r.width + 4 + "px", height: r.height + 4 + "px" });
    tag.textContent = `${el.tagName.toLowerCase()} · ${preview(el) || "—"}`;
    const top = r.top > 26 ? r.top - 24 : r.bottom + 4;
    Object.assign(tag.style, { display: "block", left: Math.max(4, r.left) + "px", top: top + "px" });
  }

  /* ---------- selector ---------- */

  const STATE = /(^|[-_])(active|hover|focus|focused|selected|open|opened|visible|hidden|show|shown|current|disabled|loading|loaded)($|[-_])/i;
  const stableId = (id) => /^[a-zA-Z][\w-]{0,60}$/.test(id) && !/\d{4,}/.test(id) && !/^(ember|react|radix|headlessui|mui)/i.test(id);
  const stableClass = (c) =>
    /^[a-zA-Z][\w-]{1,40}$/.test(c) && !/\d{3,}/.test(c) && !STATE.test(c) &&
    !/^(css|sc|jsx|emotion|svelte|tw)-/.test(c) && !/[a-z][A-Z0-9]{4,}/.test(c);
  const unique = (sel, el) => {
    try { const all = document.querySelectorAll(sel); return all.length === 1 && all[0] === el; } catch { return false; }
  };

  function partFor(el) {
    let part = el.tagName.toLowerCase();
    for (const a of ["itemprop", "data-testid", "data-test", "data-qa", "data-cy"]) {
      const v = el.getAttribute(a);
      if (v && v.length < 60) { part += `[${a}="${CSS.escape(v)}"]`; return part; }
    }
    part += [...el.classList].filter(stableClass).slice(0, 2).map((c) => "." + CSS.escape(c)).join("");
    const parent = el.parentElement;
    if (parent) {
      const same = [...parent.children].filter((s) => s.matches(part));
      if (same.length > 1) {
        const ofType = [...parent.children].filter((s) => s.tagName === el.tagName);
        part += `:nth-of-type(${ofType.indexOf(el) + 1})`;
      }
    }
    return part;
  }

  function selectorFor(el) {
    if (el.id && stableId(el.id) && unique("#" + CSS.escape(el.id), el)) return "#" + CSS.escape(el.id);
    const leaf = partFor(el);
    if (unique(leaf, el)) return leaf;
    const parts = [leaf];
    for (let cur = el.parentElement; cur && cur !== document.documentElement; cur = cur.parentElement) {
      if (cur.id && stableId(cur.id)) {
        const anchor = "#" + CSS.escape(cur.id);
        // Shortest first: "#anchor leaf", then the full chain from the anchor.
        if (unique(`${anchor} ${leaf}`, el)) return `${anchor} ${leaf}`;
        const chain = [anchor, ...parts].join(" > ");
        if (unique(chain, el)) return chain;
        parts.unshift(anchor);
        continue;
      }
      parts.unshift(partFor(cur));
      const sel = parts.join(" > ");
      if (unique(sel, el)) return sel;
    }
    return parts.join(" > ");
  }

  /* ---------- events ---------- */

  const isOurs = (el) => el === box || el === tag || el === bar;

  function onMove(e) {
    const el = e.target;
    if (el && el.nodeType === 1 && !isOurs(el) && el !== current) show(el);
  }
  function swallow(e) {
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
  }
  // Prices are often split into parts ("6" "." "96" with a hidden decimal point): for number fields,
  // widen the pick to the closest short element whose text holds a decimal number.
  function expandNumber(el) {
    const text = (x) => (x.textContent || "").replace(/\s+/g, " ").trim();
    for (let cur = el, i = 0; cur && cur !== document.body && i < 4; cur = cur.parentElement, i++) {
      const s = text(cur);
      if (s.length > 60) break;
      if (/\d[.,]\d{1,2}(?!\d)/.test(s)) return cur;
    }
    return el;
  }

  // Image galleries often lay a transparent element over the picture: use the image under it.
  function findImage(el) {
    if (el.tagName === "IMG") return el;
    for (let cur = el, i = 0; cur && cur !== document.body && i < 5; cur = cur.parentElement, i++) {
      const img = cur.querySelector("img");
      if (img) return img;
    }
    return el;
  }

  function onClick(e) {
    swallow(e);
    let el = current || e.target;
    if (!el || isOurs(el)) return;
    if (window.__snipPickType === "number") el = expandNumber(el);
    if (window.__snipPickType === "image" || window.__snipPickType === "files") el = findImage(el);
    chrome.runtime.sendMessage({ type: "snip-picked", selector: selectorFor(el), preview: preview(el) });
    stop();
  }
  function onKey(e) {
    if (e.key === "Escape") {
      swallow(e);
      chrome.runtime.sendMessage({ type: "snip-pick-cancel" });
      stop();
    } else if (e.key === "ArrowUp" && current?.parentElement && current.parentElement !== document.body) {
      swallow(e);
      show(current.parentElement);
    } else if (e.key === "ArrowDown" && current?.firstElementChild) {
      swallow(e);
      show(current.firstElementChild);
    } else if (e.key === "Enter" && current) {
      onClick(e);
    }
  }
  const onScroll = () => current && show(current);

  const opts = { capture: true };
  addEventListener("mouseover", onMove, opts);
  addEventListener("click", onClick, opts);
  for (const t of ["mousedown", "mouseup", "pointerdown", "pointerup", "auxclick", "contextmenu"]) addEventListener(t, swallow, opts);
  addEventListener("keydown", onKey, opts);
  addEventListener("scroll", onScroll, opts);

  function stop() {
    removeEventListener("mouseover", onMove, opts);
    removeEventListener("click", onClick, opts);
    for (const t of ["mousedown", "mouseup", "pointerdown", "pointerup", "auxclick", "contextmenu"]) removeEventListener(t, swallow, opts);
    removeEventListener("keydown", onKey, opts);
    removeEventListener("scroll", onScroll, opts);
    box.remove();
    tag.remove();
    bar.remove();
    delete window.__snipPickerStop;
  }
  window.__snipPickerStop = stop;
})();
