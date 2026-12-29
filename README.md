# Petr Karásek — fotografické portfolio

České fotografické portfolio s veřejnými galeriemi a chráněnou administrací
metadat. Vite vytváří statický web, Cloudflare Worker poskytuje API a
Cloudflare D1 ukládá pouze názvy, úvody, alternativní texty, popisky, pořadí,
náhledy a stav publikace. Samotné fotografie zůstávají statickými soubory v
Git repozitáři.

## Fotografie a generovaný manifest

Každá galerie má vlastní složku `public/galleries/<folder-key>/`. Klíč složky a
název souboru tvoří neměnnou identitu fotografie v D1. Po prvním přidání proto
složku ani soubor nepřejmenovávejte a nepřesouvejte; změna by vytvořila novou
identitu a původní metadata by zůstala zastaralá. Administrace soubory
nenahrává, nemaže ani nepřejmenovává.

Podporované formáty jsou JPEG (`.jpg`, `.jpeg`), PNG (`.png`) a WebP (`.webp`).
Postup přidání galerie nebo fotografie:

1. Přidejte optimalizovaný obrázek do odpovídající složky v `public/galleries/`.
2. Spusťte `npm run generate:gallery-manifest` a zkontrolujte detekované rozměry.
3. Commitněte obrázek i aktualizovaný `src/generated/gallery-manifest.ts`.
4. Po nasazení doplňte metadata v `/admin` a galerii teprve potom publikujte.

Generovaný manifest neupravujte ručně. Spouští se automaticky před vývojem,
testy i buildem. Výchozí katalog obsahuje dvě galerie a pět unikátních
fotografií.

Když soubor z Git repozitáře zmizí, administrace jeho metadata označí jako
zastaralá. Běžné uložení je zachová. Trvalé odstranění vyžaduje zaškrtnout
samostatnou volbu v administraci a následně potvrdit varovný dialog; API bez
explicitního příznaku žádná chybějící metadata nemaže.

> Statické URL pod `/galleries/` zůstávají veřejné a lze je otevřít i tehdy,
> když je galerie ve stavu `draft` nebo `archived`. Stav galerie skryje pouze
> metadata z veřejného API. Důvěrné fotografie nikdy necommitujte.

## Lokální vývoj

Projekt vyžaduje Node.js 22 nebo novější.

```sh
npm install
cp .dev.vars.example .dev.vars
npm run d1:migrate:local
npm run dev
```

Na Windows PowerShell lze místo `cp` použít
`Copy-Item .dev.vars.example .dev.vars`. Pro lokální administraci nastavte v
gitignorovaném `.dev.vars` hodnoty `ENVIRONMENT=local` a
`LOCAL_AUTH_BYPASS=true`. Bypass funguje pouze při přesné kombinaci těchto dvou
hodnot. Do produkce je nikdy nenastavujte a do repozitáře nepatří žádné tajné
údaje.

`npm run dev` vytvoří aktuální build a spustí nad ním `wrangler dev` včetně API a
bindingu `DB`. Lokální D1 se ukládá do gitignorovaného adresáře `.wrangler/` a je
oddělená od produkční databáze.

## Kontroly a pomocné příkazy

- `npm test` spustí unit a integrační testy bez produkčních Cloudflare zdrojů.
- `npm run lint` ověří TypeScript, JavaScript a formátování.
- `npm run build` provede typovou kontrolu, vytvoří web v `dist/` a zkompiluje API
  z `functions/` do `build/worker/`.
- `npm run build:worker` zkompiluje samotné API.
- `npm run d1:migrate:local` aplikuje migrace do lokální D1.
- `npm run d1:migrate:remote` aplikuje migrace do produkční D1.
- `npm run deploy` sestaví projekt a nasadí ho ručně, mimo automatický build.

## Nasazení na Cloudflare Workers

Web běží jako Worker `foto` na <https://foto.petrkarasek.workers.dev>. Statické
soubory z `dist/` obsluhuje Workers Static Assets, ostatní požadavky zpracuje
zkompilované API. Konfigurace je ve `wrangler.jsonc`; `name` musí odpovídat názvu
projektu v Cloudflare.

Projekt je připojený ke GitHub repozitáři s tímto nastavením:

- produkční větev: `main`,
- build command: `npm run build`,
- deploy command: `npx wrangler deploy`,
- path: `/`.

Push do `main` web automaticky sestaví a nasadí. Migrace se automaticky
nespouštějí: novou migraci aplikujte příkazem `npm run d1:migrate:remote` před
nasazením kódu, který ji potřebuje.

Produkční databáze D1 se jmenuje `petr-karasek-gallery` a je připojená jako `DB`.
Ukládá jen metadata, žádný obrázek se do ní neukládá. Projekt používá pouze
služby Cloudflare dostupné bez platební karty, proto nepoužívá R2 ani Zero Trust.

## Ochrana administrace

Administrace je na produkci zatím zamčená: každý požadavek na `/api/admin/*` bez
platného přihlášení vrací 401. Stránka `/admin` se zobrazí, ale nenačte žádná data.

Současný kód ověřuje JWT z Cloudflare Access (`ACCESS_TEAM_DOMAIN` a
`ACCESS_AUD`), který na produkci není nastavený. Nahradí ho přihlášení přes GitHub
omezené na seznam povolených účtů.
