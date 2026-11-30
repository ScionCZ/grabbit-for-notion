# Chrome Web Store listing

Everything needed to publish the extension. Build the package with `.\tools\package.ps1` (it writes `dist/grabbit-for-notion-<version>.zip`); raise `version` in `manifest.json` before every upload.

## Developer account

1. Sign in at <https://chrome.google.com/webstore/devconsole> and pay the one-time $5 fee.
2. Turn on 2-step verification and verify the contact email.
3. **New item** → upload the zip.

## Store listing

- **Category:** Productivity → Tools
- **Language:** English
- **Icon:** `icons/icon128.png`
- **Screenshots (1280×800), in this order:** `1-save-light.png`, `2-pick-light.png`, `3-forms-dark.png`, `4-edit-dark.png`, `5-settings.png`
- **Small promo tile (440×280):** `promo-small-440x280.png`
- **Marquee (1400×560, optional):** `promo-marquee-1400x560.png`

The images use a made-up shop and sample data, no real brand.

### Summary (132 characters max)

> Save web pages to your Notion databases with reusable forms: titles, prices, images or any element you click.

### Description

> Save any web page to your Notion databases, with every property filled in.
>
> • Forms: pick a database once and decide where each property comes from: page title, URL, main image, description, today's date, a fixed value, or any element you click on the page.
> • Shopping lists made easy: click the price once on a shop's page, and every product you save from that shop gets it.
> • Prices and dates become real numbers and dates; select and tag options are matched or created.
> • Forms for a website are offered first when you visit it. Group forms into folders.
> • Update the page you saved before instead of saving it twice, e.g. to track a price.
> • Save the article too: headings, lists, quotes, code, tables and images become Notion blocks.
> • Right-click or a shortcut saves with the form for the site, without opening the panel.
> • Private: your token and forms stay in your browser; content goes only to Notion's official API.
>
> Not affiliated with or endorsed by Notion Labs, Inc.

## Privacy tab

- **Single purpose:** Saves web pages, selected content and links from the browser to the user's own Notion workspace.
- **Remote code:** No.
- **Data usage:** tick *Authentication information* (the Notion token) and *Website content* (what is saved), and confirm all three statements (not sold, not used for other purposes, not used for creditworthiness).
- **Privacy policy:** https://scioncz.github.io/grabbit-for-notion/privacy/

### Permission justifications

| Permission | Justification |
|---|---|
| `activeTab` | Reads the current tab when the user clicks the extension icon or uses the context menu, so it can be saved to Notion. |
| `scripting` | Injects the bundled scripts into the active tab to read its title, metadata, selection, main content and picked elements, and to let the user pick an element by clicking it. |
| `sidePanel` | The interface is a side panel, so it stays open while the user clicks elements on the page. |
| `contextMenus` | Adds "Open panel" and "Save selection / page / link" to the right-click menu. |
| `storage` | Stores the user's Notion token, forms and settings locally. |
| Host `https://api.notion.com/*` | The only network destination: Notion's official API, to list the user's databases and create or update pages. |
| Optional `tabs` | Requested only when the user chooses "Recognise sites": lets the panel see which site the active tab is, to offer allowing just that site. |
| Optional host `<all_urls>` | Requested only when the user allows sites (one site or all). Lets the panel read the page the user is on and pick elements on it, only while the user works with it. |

## Submit

Choose *Unlisted* to test with a few people via link, or *Public*. Review usually takes 1–3 days, longer for a first version.
