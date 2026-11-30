export const DEFAULT_SETTINGS = {
  sourceLink: true, // prepend "Source: <link>" to saved content
  images: true,     // keep images from the page
  typeIcons: false, // show Notion property type icons next to field names
  normalizeNames: true, // "I T E M" → "Item", "PRICE" → "Price" (display only)
  afterSave: "stay",    // stay | close (the panel) | open (the new page in Notion)
  theme: "system",      // system | light | dark
  iconClick: "toggle"   // toggle (open/close the panel) | open (only open it) | quick (save with the site's form)
};

// Form for the right-click menu and quick save: storage key "defaultFormId",
// "__auto" (the form whose website matches the page; the default), "" (none) or a form id.
export const AUTO_FORM = "__auto";

export async function getSettings() {
  const { settings } = await chrome.storage.local.get("settings");
  return { ...DEFAULT_SETTINGS, ...settings };
}

export async function setSetting(key, value) {
  const settings = await getSettings();
  settings[key] = value;
  await chrome.storage.local.set({ settings });
}
