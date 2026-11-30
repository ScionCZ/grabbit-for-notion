// A stable address for a page, so the same product or article is recognised again:
// the page's canonical URL when it has one, without tracking parameters or the #fragment.
// Amazon product pages become https://<host>/dp/<id>.

const TRACKING = /^(utm_\w+|ref|ref_|tag|th|psc|qid|sr|crid|sprefix|keywords|content-id|gclid|gbraid|wbraid|fbclid|msclkid|mc_cid|mc_eid|_encoding|smid|spLa|dib|dib_tag|linkCode|linkId|ascsubtag|pd_rd_\w+|pf_rd_\w+|igshid|si|_ga|_gl|yclid|srsltid)$/i;

export function cleanUrl(url, canonical) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return url || "";
  }
  if (!/^https?:$/.test(u.protocol)) return url;
  // Use the canonical address if it is on the same site.
  try {
    const c = canonical && new URL(canonical, u);
    if (c && /^https?:$/.test(c.protocol) && c.hostname.replace(/^www\./, "") === u.hostname.replace(/^www\./, "")) u = c;
  } catch {}
  u.hash = "";
  const asin = u.hostname.includes("amazon.") && u.pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i);
  if (asin) return `${u.origin}/dp/${asin[1].toUpperCase()}`;
  for (const key of [...u.searchParams.keys()]) if (TRACKING.test(key)) u.searchParams.delete(key);
  return u.href.replace(/\?$/, "");
}
