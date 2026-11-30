// Runs src/extract.js in the given tab and returns its result.
// Pages the extension cannot script (chrome://, the Web Store, PDFs…) fall back to tab metadata only.
export async function extractPage(tab) {
  try {
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["src/extract.js"]
    });
    if (res?.result) return res.result;
  } catch (e) {
    console.warn("Extraction failed:", e);
  }
  return {
    meta: { title: tab.title || tab.url, url: tab.url, description: "", image: null, siteName: "" },
    article: null,
    selection: null,
    restricted: true
  };
}

export const isHttp = (url) => /^https?:\/\//i.test(url || "");
