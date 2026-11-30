# Publikace do Chrome Web Store

## 1. Před první publikací

- [x] **Název a značka.** Notion je ochranná známka, proto název drží vzor „… for Notion“ a nepoužívá logo Notionu ani jeho barvy. Název `Snip for Notion` je pracovní, změníte ho v `_locales/*/messages.json` (`extName`).
- [x] **Kontakt** je v zásadách ochrany soukromí ([docs/privacy.md](docs/privacy.md)): GitHub Issues.
- [x] **Veřejná URL zásad ochrany soukromí:** https://scioncz.github.io/snip-for-notion/privacy/ (GitHub Pages ze složky `docs`).
- [ ] **Otestování v čistém profilu Chrome:** instalace, propojení, uložení do databáze i do stránky, kontextová nabídka.
- [ ] **Verze** v `manifest.json` (`version`) musí být při každém nahrání vyšší.

## 2. Účet vývojáře

1. <https://chrome.google.com/webstore/devconsole>: přihlaste se účtem Google a zaplaťte jednorázový poplatek 5 USD.
2. Zapněte dvoufázové ověření, bez něj publikovat nejde.
3. Vyplňte kontaktní e-mail vývojáře a ověřte ho.

## 3. Balíček

```powershell
.\tools\package.ps1
```

Vytvoří `dist/snip-for-notion-<verze>.zip`. Ten nahrajte přes **New item** (první verzi) nebo **Package → Upload new package** (další verze).

## 4. Záložka Store listing

- **Popis.** Návrh je níže, v angličtině i češtině. Pro češtinu přidejte v konzoli další jazyk.
- **Kategorie:** Productivity → Tools / Workflow & Planning.
- **Ikona:** `icons/icon128.png`.
- **Snímky obrazovky** (1280×800, hotové ve složce [store/](store/)), nahrajte v tomto pořadí:
  1. `1-save-light.png`: boční panel nad produktem s vyplněnými vlastnostmi,
  2. `2-pick-light.png`: výběr ceny klikem na stránce,
  3. `3-forms-dark.png`: formuláře ve skupinách (tmavý motiv),
  4. `4-edit-dark.png`: editor formuláře,
  5. `5-settings.png`: nastavení chování.
- **Small promo tile** 440×280: `store/promo-small-440x280.png`.
- **Marquee promo tile** 1400×560 (nepovinné): `store/promo-marquee-1400x560.png`.
- Obrázky ukazují fiktivní obchod „Northwind“ a ukázková data, žádnou skutečnou značku.

### Návrh popisu (EN)

> Save web pages to your Notion databases with reusable forms.
>
> • Create a form once: choose a database and decide where each property comes from: the page title, URL, main image, description, today's date, a fixed value, or any element you click on the page.
> • Shopping list? Click the price and product name on a shop page once, and every product you save from that shop gets them automatically.
> • Prices and dates are converted to real numbers and dates; select and tag options are matched or created.
> • Forms for a website are offered first when you visit it.
> • Optionally update the existing page when a URL was saved before, for example to track a price.
> • Save the article content too: headings, lists, quotes, code, tables, images and embeds become real Notion blocks.
> • Right-click to save a selection, page or link with your default form.
> • Private by design: your token and forms stay in your browser, and content goes only to Notion's official API.
>
> Not affiliated with or endorsed by Notion Labs, Inc.

### Návrh popisu (CS)

> Ukládejte webové stránky do databází v Notionu pomocí opakovaně použitelných formulářů.
>
> • Formulář vytvoříte jednou: vyberete databázi a u každé vlastnosti určíte, odkud se vezme hodnota. Může to být název stránky, URL, hlavní obrázek, popis, dnešní datum, pevná hodnota, nebo libovolný prvek, na který na stránce kliknete.
> • Nákupní seznam? Na e-shopu jednou kliknete na cenu a název produktu a každý další produkt z toho obchodu je dostane automaticky.
> • Ceny a data se převedou na skutečná čísla a data, možnosti selectu a štítků se najdou nebo vytvoří.
> • Formuláře pro konkrétní web se na něm nabídnou jako první.
> • Volitelně aktualizuje už uloženou stránku se stejnou URL, třeba kvůli sledování ceny.
> • Uloží i obsah článku: nadpisy, seznamy, citace, kód, tabulky, obrázky a embedy jako skutečné bloky Notionu.
> • Pravým tlačítkem uložíte výběr, stránku nebo odkaz výchozím formulářem.
> • Soukromí: token a formuláře zůstávají ve vašem prohlížeči a obsah jde jen do oficiálního API Notionu.
>
> Rozšíření není spojeno se společností Notion Labs, Inc.

## 5. Záložka Privacy

**Single purpose**
> Saves web pages, selected content and links from the browser to the user's own Notion workspace.

**Zdůvodnění oprávnění**

| Oprávnění | Zdůvodnění |
|---|---|
| `activeTab` | Reads the content of the current tab when the user clicks the extension icon or uses the context menu, so it can be saved to Notion. |
| `scripting` | Injects the bundled scripts into the active tab to read its title, metadata, selection, main content and the elements the user picked, and to let the user pick an element by clicking it. |
| `sidePanel` | The extension's interface is a side panel, so it stays open while the user clicks elements on the page. |
| `contextMenus` | Adds "Open panel" and "Save selection / page / link with the default form" to the right-click menu. |
| `storage` | Stores the user's Notion token, forms and settings locally. |
| Host `https://api.notion.com/*` | The extension's only network destination: Notion's official API, used to list the user's databases and create or update pages. |
| Optional `tabs` | Requested only when the user chooses "Recognise sites". Chrome hides the address of a tab the extension may not read; with this permission the panel can show which site the tab is and offer to allow just that site. Only the active tab's address is read, and only while the panel is open. |
| Optional host `<all_urls>` | Requested only when the user clicks "Allow". It lets the side panel read the page the user switches to and pick elements on it. Pages are read only when the user works with the panel. Content is never sent anywhere except to Notion when the user saves. |

**Remote code:** No, I am not using remote code.

**Data usage.** Zaškrtněte:
- *Authentication information* (token Notionu),
- *Website content* (ukládaný obsah).

Potvrďte všechna tři prohlášení: data se neprodávají, nepoužívají se k jiným účelům a nepoužívají se k posuzování úvěruschopnosti.

**Privacy policy URL:** https://scioncz.github.io/snip-for-notion/privacy/

## 6. Odeslání

- **Visibility:** *Unlisted* pro test s pár lidmi přes odkaz, *Public* pro všechny.
- **Kontrola** obvykle trvá 1–3 dny, u první verze i déle. Přístup ke všem webům je jen *volitelné* oprávnění (uživatel ho povolí až v panelu), takže instalace nezobrazuje varování „číst a měnit data na všech webech“ a kontrola bývá rychlejší.

## 7. OAuth: přihlášení jedním kliknutím (volitelné, později)

S interním tokenem si každý uživatel vytváří vlastní integraci. Funguje to a je to soukromé, ale pro běžné uživatele je to krok navíc. Přihlášení jako u Save To Notion vyžaduje:

1. **Public integration** v Notionu, s redirect URI `https://<extension-id>.chromiumapp.org/`.
2. **Malý backend**, např. Cloudflare Worker, který vymění `code` za token. Client secret nesmí být v rozšíření.
3. **V rozšíření:** `chrome.identity.launchWebAuthFlow` (přidat oprávnění `identity`), volání backendu a uložení tokenu do `chrome.storage.local`.

Uživatel pak při přihlášení v Notionu sám vybere stránky, ke kterým rozšíření dostane přístup, takže odpadne i krok s Connections. Zbytek kódu se nemění: `notion.js` jen čte token ze storage.
