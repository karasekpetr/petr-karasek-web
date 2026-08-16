# Task 3 report

## Status

Implementace veřejného/API UI, české administrace, lokální Cloudflare
konfigurace a dokumentace je dokončena a lokálně ověřena. Produkční Cloudflare
provisioning zůstává záměrně neprovedený, protože Wrangler není přihlášen a v
neinteraktivním prostředí není dostupný `CLOUDFLARE_API_TOKEN`.

## Změněné soubory

- Veřejné UI: `src/home.ts`, `src/gallery-page.ts`, `src/gallery-types.ts`,
  `src/lightbox.ts` a odstraněný nepoužívaný statický `src/gallery-data.ts`.
- Administrace: `admin.html`, `src/admin.ts`, `src/admin-types.ts`,
  `src/admin.css`.
- Runtime/config: `functions/_lib/pages.ts`, `vite.config.ts`, `wrangler.jsonc`,
  `.dev.vars.example`, `.gitignore`, `package.json`, `package-lock.json`.
- Testy: `tests/pages.test.ts`, `tests/gallery.test.ts`,
  `tests/admin-ui.test.ts`, `tests/pages-functions.test.ts`,
  `tests/vite-config.test.ts`.
- Dokumentace: `README.md` a tento report.

Nesouvisející změny `AGENTS.md`, `.idea/`, existující brief a plán nebyly
upravenovány ani zahrnuty do Task 3 commitu.

## TDD red/green evidence

1. První public/admin RED: `tests/pages.test.ts` měl 7/7 očekávaných selhání
   (starý `slug`/`thumbnail`, chybějící API load funkce); admin suite nemohla
   načíst dosud neexistující `src/admin.ts`.
2. Public GREEN: `tests/pages.test.ts` a `tests/gallery.test.ts` následně prošly
   8/8. Samostatný lightbox RED před změnou na API `url` selhal očekávaným
   `received undefined`; po minimální změně prošel.
3. Admin GREEN: `tests/admin-ui.test.ts` prošel 9/9. Testy ověřují načítání,
   auth/network chyby, český rendering, editaci, cover, pořadí, úplné payloady,
   publish/unpublish, validaci, save error a potvrzenou archivaci.
4. D1 binding RED: po změně test fixture na požadovaný `DB` selhalo 6 endpoint
   testů stavem 500; po změně runtime `GALLERY_DB` → `DB` prošlo 8/8.
5. Vite input RED: nový test admin vstupu selhal 1/2 kvůli chybějícímu
   `admin.html`; po přidání vstupu prošel 2/2.

## Ověření

- `npm test`: 12 test files, 81 tests, vše prošlo.
- `npm run lint`: ESLint i Prettier prošly.
- `npm run build`: TypeScript a Vite build prošly; `dist/admin.html` je ve
  výstupu.
- `npm run d1:migrate:local`: migrace `0001_gallery_metadata.sql` aplikována,
  6 příkazů proběhlo úspěšně v lokální D1.
- `npm run pages:functions:build`: Wrangler zkompiloval Worker úspěšně.
- `git diff --check`: bez whitespace chyb.

## Commit

Tento report je součástí jediného Task 3 commitu `Add API gallery and admin
interfaces`; jeho hash je bezpečně zjistitelný až po vytvoření commitu pomocí
`git rev-parse HEAD` (commit nemůže uvnitř sebe obsahovat vlastní hash).

## Self-review

- Browser entrypointy neimportují generovaný manifest ani statické ukázkové
  galerie a nemají fallback na statické složky.
- Dynamická metadata se vkládají přes DOM `textContent`/atributy, ne přes
  neescapované HTML.
- Admin odesílá pouze úplný detekovaný photo set a úplné aktuální pořadí složek;
  chybějící zastaralé soubory i složky zobrazuje jako varování a neposílá je
  zpět do endpointů vyžadujících přesný manifest set.
- Admin nenabízí upload, delete ani rename souborů. Ovládání používá labely,
  fieldsety, tlačítka, live status a klávesnicově dostupné nativní prvky.
- Publikování je před odesláním validováno a archivace vyžaduje potvrzení.
- Binding je sjednocený na požadovaný název `DB` v kódu, testech i configu.
- README výslovně upozorňuje na veřejnost statických URL, nutný Access pro obě
  admin cesty, přísné JWT ověření, local-only bypass a `pages.dev` caveat.

## Externí Cloudflare blocker

- Lokální Wrangler: `4.123.0`.
- `npx wrangler whoami`: `You are not authenticated.`
- `npx wrangler pages project list`: v neinteraktivním prostředí vyžaduje
  `CLOUDFLARE_API_TOKEN`.
- Z tohoto důvodu nebylo možné bezpečně spustit
  `wrangler pages download config`, zjistit přesný existující Pages project,
  vytvořit vzdálenou D1 nebo nastavit Access policy.
- `wrangler.jsonc` proto obsahuje jednoznačný project placeholder
  `replace-with-existing-pages-project` a úmyslně neplatný nulový UUID sentinel.
  Nejde o tvrzení, že produkce byla nakonfigurována.
- Access policy nebyla vytvořena také proto, že nebyl zadán e-mail správce.
  README obsahuje přesný navazující postup včetně povinného redeploye po změně
  bindingu.
