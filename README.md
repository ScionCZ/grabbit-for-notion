# Snip for Notion

Rozšíření pro Chrome/Chromium (Manifest V3), které ukládá webové stránky do Notionu pomocí **formulářů**. Formulář je uložený recept: říká, do které databáze se ukládá a odkud se bere hodnota každé vlastnosti. Hodnotu může vzít z údajů stránky, z prvku, na který kliknete, nebo z pevně zadané hodnoty.

## Příklad: formulář „Amazon“

1. Otevřete produkt na amazon.de a kliknutím na ikonu Snipu otevřete boční panel.
2. Klikněte na **+ Nový formulář**:
   - **Uložit do:** databáze *Shopping*.
   - **Web:** `amazon.de`. Na Amazonu se pak formulář nabídne jako první, s označením *Tento web*.
   - **Vlastnosti:**
     - Název ← 📍 kliknete na název produktu,
     - Cena ← 📍 kliknete na cenu,
     - Obchod ← pevná hodnota „Amazon“,
     - Obrázek ← hlavní obrázek,
     - Přidáno ← dnes.
3. **Uložit formulář.** Od té doby na každém produktu jen otevřete panel, kliknete na *Amazon* a pak na *Uložit*. Cena i název se pokaždé načtou ze stejného místa stránky.

## Co umí

- **Formuláře:**
  - ikona a název jako titulek stránky v Notionu: klik na ikonu otevře výběr jednobarevných ikon (s hledáním) a barvy. Když je ikona formuláře zvolená jako ikona stránky v Notionu, uloží se jako odpovídající emoji (API Notionu vlastní ikony nepřijímá),
  - cílová databáze nebo stránka,
  - vzor webu (`amazon.de`, `*.example.com/blog/*`, nebo víc webů oddělených čárkou),
  - co uložit: obsah stránky, výběr, záložku, nebo jen vlastnosti.
- **Vlastnosti v editoru:** každá vlastnost je řádek „název → hodnota“. Klikem se rozbalí a nabídne:
  - **zdroje ze stránky:** název, URL, popis, hlavní obrázek, ikona webu, název webu, autor, datum vydání, dnes, označený text,
  - 📍 **prvek na stránce:** kliknutím vyberete libovolný prvek. Šipky ↑ ↓ přesunou výběr na nadřazený nebo vnořený prvek, Esc výběr zruší,
  - **pevnou hodnotu:** stačí ji rovnou vyplnit (select, štítky, checkbox, osoby, relace…).
  - Křížkem hodnotu vymažete. Pořadí změníte přetažením za úchyt ⠿ (nebo šipkami na úchytu).
- **Skrytá pole:** ikonou oka pole skryjete. V editoru i při ukládání jsou skrytá pole zvlášť v rozbalovací sekci „Skrytá pole“ a dál se vyplňují. Přesouvat jdou stejně jako viditelná pole.
- **Nastavení vzhledu:** ikony typů vlastností (ve výchozím stavu vypnuté) a úprava názvů pro zobrazení („I T E M“ → „Item“, „PRICE“ → „Price“, krátké zkratky jako URL zůstanou). V Notionu se nic nemění.
- **Označený text:** hodnota se bere z textu, který máte na stránce označený. Když při otevřeném panelu označíte jiný text, pole se hned aktualizuje a režim se přepne na „Výběr“. Co jste do ostatních polí napsali ručně, zůstane.
- **Stránka v Notionu:**
  - **ikona stránky:** žádná, ikona webu, ikona formuláře, nebo vlastní emoji,
  - **obrázek:** hlavní obrázek stránky, nebo obrázek vybraný 📍 na stránce. Uloží se jako cover, do obsahu, nebo obojí. U Amazonu se vezme verze ve vysokém rozlišení.
- **Převod hodnot podle typu vlastnosti:**
  - čísla rozpozná z cen jako „1.299,00 €“, „$1,299.00“ nebo „1 299 Kč“,
  - data jako „20. 11. 2026“ i ISO,
  - u selectu najde existující možnost bez ohledu na velikost písmen,
  - štítky rozdělí podle čárek.
- **Ceny rozdělené na části:** Amazon zobrazuje cenu „CHF 6⁹⁶“ jako samostatné kousky „6“ a „96“ se skrytou desetinnou tečkou. Když kliknete jen na část ceny, Snip najde celou cenu (6.96). Funguje to i u formulářů vytvořených dřív.
- **Detekce existujících stránek:** když je URL už uložená, Snip místo nové stránky aktualizuje její vlastnosti (užitečné třeba pro sledování ceny).
- **Úprava před uložením:** všechny hodnoty se dají před uložením ručně upravit. Změněné pole dostane červený štítek „Změněno ↺“ a kliknutím na něj se vrátí hodnota z formuláře. Ikonu stránky a obrázek jde změnit jen pro jeden záznam (i vybrat jiný obrázek na stránce), formulář zůstane beze změny.
- **Štítky a osoby** se vybírají z rozbalovacího seznamu s hledáním, nové štítky se dají rovnou vytvořit.
- **Po uložení:** šipka u tlačítka Uložit nabízí „Uložit“, „Uložit a zavřít“ (zavře panel) a „Uložit a otevřít v Notionu“. Volba se zapamatuje.
- **Ikona stránky** může být i obrázek vybraný na stránce (📍).
- **Textová pole** se zvětšují podle obsahu.
- **Přístup ke stránkám** jde povolit pro všechny weby, nebo jen pro vybrané (např. jen amazon.de) v nastavení nebo přímo z panelu tlačítkem „Povolit tento web“. Bez povolení stačí kliknout na ikonu Snipu: ta dá panelu přístup k aktuální záložce.
- **Převod obsahu stránky:** obsah se uloží jako bloky Notionu (nadpisy, formátování, seznamy, citace, kód, tabulky, obrázky, videa). Menu, patičky a reklamy se vynechají.
- **Pravé tlačítko:** „Uložit … výchozím formulářem“ uloží stránku bez otevírání panelu. Výchozí formulář se nastavuje v nastavení.
- **Kliknutí na ikonu Snipu:** otevře a zavře panel, jen otevře, nebo rovnou uloží formulářem pro aktuální web (nastavení › Chování).
- **Formulář podle webu:** nabídka pravého tlačítka a rychlé uložení samy vyberou formulář, jehož web odpovídá stránce.
- **Skupiny formulářů:** formuláře jde přesouvat a sdružovat do složek (např. Nákupy: Amazon, Alza, Digitec).
- **Zkratky:** Alt+Shift+S otevře nebo zavře panel; zkratku pro rychlé uložení si nastavíte v Chromu (odkaz je v nastavení › Chování).
- **Motiv:** podle systému, světlý nebo tmavý (nastavení › Vzhled).
- **Povolení webu** potvrdí upozornění s tlačítkem Vrátit; povolený web je vidět v hlavičce panelu.
- **Jazyk:** čeština a angličtina.

## Instalace pro vývoj

1. Otevřete `chrome://extensions`, zapněte **Režim pro vývojáře**, klikněte na **Načíst rozbalené** a vyberte složku `notion-clipper`.
2. V otevřeném nastavení:
   1. Vložte token interní integrace z <https://www.notion.so/profile/integrations>.
   2. Dejte integraci přístup ke stránkám: v záložce **Access** u integrace, nebo v Notionu přes **••• → Connections**.
   3. Povolte **Přístup ke stránkám**. Bez toho panel umí číst jen záložku, kde jste klikli na ikonu, a výběr prvků nemusí fungovat.

Po změně kódu klikněte v `chrome://extensions` na ikonu obnovení u rozšíření a panel zavřete a znovu otevřete.

## Struktura

```
manifest.json
_locales/{en,cs}/messages.json   texty rozhraní
sidepanel/          boční panel: seznam formulářů, editor formuláře, uložení
options/            nastavení: token, přístup ke stránkám, výchozí formulář, obsah
src/notion.js       klient Notion API (verze 2025-09-03), rate limit, dělení po 100 blocích
src/forms.js        formuláře: úložiště, shoda URL, zdroje hodnot, převod a serializace vlastností
src/fields.js       vstupní pole pro jednotlivé typy vlastností
src/picker.js       vkládá se do stránky: výběr prvku kliknutím, vytvoření CSS selektoru
src/extract.js      vkládá se do stránky: metadata, hlavní obsah a výběr → bloky Notionu
src/background.js   service worker: otevření panelu, kontextová nabídka, rychlé ukládání
tools/              generování ikon, vytvoření zipu pro Web Store
```

## Omezení

- **Vybrané prvky** se ukládají jako CSS selektor. Když web změní strukturu stránky, prvek se nenajde. Panel to označí („na této stránce nenalezeno“) a stačí v editoru kliknout na *Vybrat znovu*.
- **Status** jde vyplnit jen existující možností, protože nové možnosti statusu API vytvářet neumí. U selectu a štítků se nové možnosti vytvoří samy.
- **Velikost požadavku:** Notion přijme nejvýš 100 bloků na požadavek a 2000 znaků na textový úsek. Rozšíření obsah dělí samo a ukládá nejvýš 1000 bloků na stránku.
- **Aktualizace existující stránky** mění jen vlastnosti, obsah stránky se nepřidává.

## Licence

MIT, viz [LICENSE](LICENSE). Zásady ochrany soukromí: [docs/privacy.md](docs/privacy.md) (zveřejněné na https://scioncz.github.io/snip-for-notion/privacy/).
