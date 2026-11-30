// Injected into the page while the side panel is open: tells the panel when the text selection changes,
// so fields filled from "Selected text" follow what the user selects.
(() => {
  if (window.__snipSelWatch) return;
  window.__snipSelWatch = true;
  let timer;
  let last = String(getSelection() || "");
  document.addEventListener("selectionchange", () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const now = String(getSelection() || "");
      if (now === last) return;
      last = now;
      try {
        chrome.runtime.sendMessage({ type: "snip-selection" }).catch(() => {});
      } catch {
        // The extension was reloaded: let the new version inject a fresh watcher.
        window.__snipSelWatch = false;
      }
    }, 350);
  });
})();
