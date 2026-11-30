<p align="center">
  <img src="icons/icon.svg" width="96" height="96" alt="Grabbit logo">
</p>

<h1 align="center">Grabbit for Notion</h1>

<p align="center">Save any web page to your Notion databases, with every property filled in.</p>

<p align="center">
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-111"></a>
  <img alt="Chrome, Manifest V3" src="https://img.shields.io/badge/Chrome-Manifest%20V3-111">
  <a href="https://scioncz.github.io/grabbit-for-notion/privacy/"><img alt="No tracking" src="https://img.shields.io/badge/privacy-no%20tracking-111"></a>
</p>

<p align="center"><img src="store/1-forms.png" alt="Forms in folders, beside a product page" width="820"></p>

## What it does

- **Forms.** Choose a database once and say where each property comes from: page title, URL, image, today's date, a fixed value, or any element you click on the page.
- **Pick on page.** Click the price on a shop's page once; every product you save from that shop gets it, as a real number.
- **Whole pages too.** Articles become Notion blocks: headings, lists, quotes, code, tables and images.
- **No duplicates.** Saving a page again updates the one you saved before.
- **Private.** Your token and forms stay in your browser. Pages go only to Notion's API.

<p align="center">
  <img src="store/2-pick.png" alt="Picking the price on the page" width="270">
  <img src="store/3-save.png" alt="Saving the product with its price" width="270">
  <img src="store/4-notion.png" alt="The saved products in Notion" width="270">
</p>

## Install

Grabbit is on its way to the Chrome Web Store. Until then:

1. Download or clone this repository.
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the folder.
3. In the settings, paste a token from a [Notion integration](https://www.notion.so/profile/integrations) and share your databases with it.

## Develop

No build step and no dependencies.

| Command | Does |
|---|---|
| `.\tools\package.ps1` | Builds `dist/grabbit-for-notion-<version>.zip` for the Web Store |
| `node tools/make-icons.mjs` | Renders `icons/icon.svg` to the PNG icons (needs Chrome or Brave) |

Store texts and images are in [`store/`](store/).

## Privacy and license

[Privacy policy](https://scioncz.github.io/grabbit-for-notion/privacy/) · [MIT](LICENSE) · Not affiliated with Notion Labs, Inc.
