# Petr Karásek — fotografické portfolio

České fotografické portfolio s veřejnými galeriemi a chráněnou administrací
metadat. Vite vytváří statický web, Cloudflare Pages Functions poskytují API a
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
4. Po nasazení doplňte metadata v `/admin.html` a galerii teprve potom publikujte.

Generovaný manifest neupravujte ručně. Spouští se automaticky před vývojem,
testy i buildem. Výchozí katalog obsahuje dvě galerie a pět unikátních
fotografií.

> Statické URL pod `/galleries/` zůstávají veřejné a lze je otevřít i tehdy,
> když je galerie ve stavu `draft` nebo `archived`. Stav galerie skryje pouze
> metadata z veřejného API. Důvěrné fotografie nikdy necommitujte.

## Lokální vývoj

Projekt vyžaduje Node.js 22 nebo novější.

```sh
npm install
copy .dev.vars.example .dev.vars
npm run d1:migrate:local
npm run build
npm run pages:dev
```

Na Windows PowerShell lze místo `copy` použít
`Copy-Item .dev.vars.example .dev.vars`. Pro lokální administraci nastavte v
gitignorovaném `.dev.vars` hodnoty `ENVIRONMENT=local` a
`LOCAL_AUTH_BYPASS=true`. Bypass funguje pouze při přesné kombinaci těchto dvou
hodnot; mimo lokální prostředí jej kód odmítne. Do repozitáře nepatří skutečné
Access hodnoty ani jiné tajné údaje.

`npm run pages:dev` spustí `wrangler pages dev dist` nad předem vytvořeným
buildem a lokální D1 uloží do gitignorované `.wrangler/` state. Pro rychlou práci
jen na statickém vzhledu lze použít `npm run dev` (Vite bez Pages Functions).

## Kontroly a pomocné příkazy

```sh
npm test
npm run lint
npm run build
npm run pages:functions:build
npm run d1:migrate:local
```

- `npm test` spustí unit a integrační testy bez produkčních Cloudflare zdrojů.
- `npm run lint` ověří TypeScript, JavaScript a formátování.
- `npm run build` provede typovou kontrolu a vytvoří `dist/` včetně
  `admin.html`.
- `npm run pages:functions:build` zkompiluje Pages Functions samostatně.
- `npm run d1:migrate:local` aplikuje migrace do lokální D1.

## Cloudflare Pages a D1

Projekt je určen pro Cloudflare Pages připojené ke GitHub repozitáři s tímto
nastavením:

- produkční větev: `main`,
- build příkaz: `npm run build`,
- výstupní adresář: `dist`,
- kořen projektu: `/`.

Soubor `wrangler.jsonc` momentálně obsahuje záměrně neprodukční název projektu a
nulový UUID sentinel. Dne 16. srpna 2026 nebyl lokální Wrangler přihlášen a bez
`CLOUDFLARE_API_TOKEN` nešlo vypsat existující Pages projekty, stáhnout jejich
konfiguraci ani vytvořit D1. Tyto hodnoty se nesmí použít pro produkční deploy.

Po získání přístupu postupujte takto:

1. Přihlaste Wrangler (`npx wrangler login`) nebo bezpečně nastavte omezený
   `CLOUDFLARE_API_TOKEN`.
2. Zjistěte přesný název pomocí `npx wrangler pages project list`.
3. Zálohujte část `d1_databases` a stáhněte skutečné nastavení příkazem
   `npx wrangler pages download config <PRESNY_NAZEV_PROJEKTU> --force`.
   Zachovejte všechny stažené Pages hodnoty; následně přidejte pouze D1 binding.
4. Vytvořte jednou databázi
   `npx wrangler d1 create petr-karasek-gallery --binding DB`. Skutečné vrácené
   `database_id` vložte místo nulového sentinelu a ponechte binding přesně `DB`.
5. Aplikujte produkční migrace příkazem `npm run d1:migrate:remote`.
6. Ověřte binding `DB` v produkčním i preview prostředí Pages a proveďte nový
   deployment. Změna bindingu se projeví až po redeployi.

D1 je metadata-only úložiště; žádný obrázek se do něj neukládá. Podrobnosti k
[D1 bindingům a povinnému redeployi](https://developers.cloudflare.com/pages/functions/bindings/)
uvádí oficiální dokumentace Cloudflare.

## Ochrana administrace pomocí Cloudflare Access

V produkci musí Cloudflare Access chránit obě cesty:

- `/admin.html`,
- `/api/admin/*`.

V Zero Trust vytvořte self-hosted Access aplikaci pro produkční hostname a obě
cesty a přidejte Allow policy pouze pro konkrétní e-mail správce. Policy zde
není přednastavena, protože e-mail správce nebyl zadán. Do produkčního prostředí
Pages nastavte `ACCESS_TEAM_DOMAIN` na úplný týmový hostname, například
`https://example.cloudflareaccess.com`, a `ACCESS_AUD` na Audience tag této
Access aplikace.

Pages Functions neberou samotnou přítomnost hlavičky jako důkaz přihlášení.
JWT z `Cf-Access-Jwt-Assertion` ověřují vůči Access certifikátům, algoritmu
RS256, podpisu, issueru, audience, expiraci, `nbf` a neprázdnému e-mailu. Bez
platného tokenu admin API vrací 401.

Pozor na `pages.dev`: volba Pages „Enable access policy“ standardně chrání jen
preview deploymenty s hash prefixem, nikoli hlavní `<projekt>.pages.dev` ani
custom domain. Pro ochranu hlavního `pages.dev` hostu je podle
[známého omezení Pages](https://developers.cloudflare.com/pages/platform/known-issues/#enable-access-on-your-pagesdev-domain)
nutné otevřít vytvořenou Access aplikaci a z jejího Public hostname odstranit
wildcard `*`. Ochranu hlavního hostu i obou admin cest ověřte před zveřejněním.

## Ruční akceptační kontrola po nasazení

Následující body jsou checklist pro nasazené prostředí; lokálně nebyly označeny
za provedené:

- [ ] Domovská stránka načte přes API právě dvě publikované galerie a pět
      unikátních fotografií.
- [ ] Detail publikované galerie, lightbox, klávesnice, mobilní layout a české
      alternativní texty fungují.
- [ ] Neexistující, konceptová a archivovaná galerie vrátí užitečnou 404 bez
      statického fallbacku.
- [ ] `/admin.html` i `/api/admin/*` vyžadují Access přihlášení správce na
      produkčním i hlavním `pages.dev` hostu.
- [ ] Admin uloží název, úvod, alt texty, popisky, náhled, pořadí fotografií i
      úplné pořadí galerií.
- [ ] Přepnutí `draft` → `published`, `published` → `draft` a potvrzená archivace
      se projeví ve veřejném API.
- [ ] Chyby přihlášení, sítě, validace i ukládání zobrazí českou zprávu.
- [ ] Produkční D1 má aplikované všechny migrace a Pages Functions vidí binding
      `DB` po novém deploymentu.
