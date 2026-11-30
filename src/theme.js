// Applies the Appearance setting (system | light | dark) to the page and follows later changes.
import { getSettings } from "./settings.js";

function apply(theme) {
  const root = document.documentElement;
  if (theme === "light" || theme === "dark") root.dataset.theme = theme;
  else delete root.dataset.theme;
}

export async function initTheme() {
  apply((await getSettings()).theme);
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.settings) apply(changes.settings.newValue?.theme);
  });
}
