# Final fixes report

## Stav

Všech šest ověřených nálezů závěrečné kontroly je opraveno. Změny navazují na
HEAD `660c62a`, produkční Cloudflare zdroje nebyly vytvářeny ani měněny a nic
nebylo pushnuto.

## Opravy

1. Aktivní placeholder `wrangler.jsonc` byl odstraněn. Neplatné lokální hodnoty
   jsou pouze v automaticky nenačítaném `wrangler.example.jsonc`; vzdálený
   migrační skript vyžaduje skutečný `wrangler.jsonc`. `npm run dev` nyní spouští
   build a lokální Pages Functions s D1, nikoli samostatný Vite server.
2. Gallery PUT vyžaduje explicitní boolean `purgeStaleMetadata`. Hodnota `false`
   provede upsert detekovaných fotografií a zachová chybějící řádky. Hodnota
   `true` jako jediná povolí atomické odstranění; český admin ji nabízí pouze u
   zastaralých metadat a před odesláním vyžaduje další potvrzení.
3. Veřejný repository filtruje jednotlivé publikované galerie, jejichž uložený
   cover již nemá manifest-backed fotografii. Katalog pokračuje bez neplatné
   galerie a její detail vrací 404.
4. Scanner JPEG pokračuje přes scan data až k EOI a odmítá truncation po SOF.
   Lossy WebP kontroluje nenulové rozměry a deklarovanou délku první VP8
   partition. Pět skutečných assetů zůstává validních a byte-identických.
5. Nová migrace `0002_gallery_configured.sql` přidává explicitní
   `metadata_configured`. Order-upsert vytváří placeholder s hodnotou `0`,
   gallery save ji nastaví na `1` a admin proto dál ukazuje varování, dokud
   metadata nejsou skutečně uložena. Backfill zachová jako configured i starší
   prázdný koncept, pokud již měl photo metadata.
6. README popisuje bezpečný lokální tok, neaktivní config, produkční provisioning
   a potvrzované mazání stale metadat.

## TDD evidence

- Deployment/dev testy nejprve selhaly kvůli aktivnímu `wrangler.jsonc` a
  Vite-only `npm run dev`; po opravě prošly 3/3.
- Sada domain/repository/API/admin/migration nejprve vykázala 27 očekávaných
  selhání pro nový purge contract, chybějící cover a order placeholder; následně
  prošla 58/58.
- Tři nové malformed-image fixtures nejprve prošly chybně scannerem; po opravě
  scanner suite prošla 10/10.
- Explicitní D1 ref ve `npm run dev` měl samostatný RED/GREEN cyklus poté, co
  skutečný smoke odhalil oddělený lokální store.
- Backfill prázdného uloženého konceptu nejprve vrátil
  `metadata_configured = 0`; po doplnění photo-metadata inference prošel D1
  migration suite 5/5.

## Ověření

- `npm test`: 12 souborů, 100 testů, vše prošlo.
- `npm run lint`: ESLint a Prettier prošly.
- `npm run build`: TypeScript a Vite build prošly; `dist/admin.html` je ve
  výstupu.
- Čistý lokální D1 state přes Wrangler: migrace `0001` a `0002` prošly, nejprve
  6 a poté 3 SQL příkazy.
- `npm run pages:functions:build`: Worker byl úspěšně zkompilován.
- Skutečný `npm run dev` smoke: `GET /api/public/galleries` vrátil HTTP 200, dvě
  publikované galerie a všech pět fotografií; server byl poté zastaven.
- `git diff --check`: bez whitespace chyb.

## Zbývající externí krok

Wrangler není přihlášený a skutečný Pages project ani D1 ID nejsou známé.
Repozitář proto záměrně nemá aktivní produkční `wrangler.jsonc`. Po získání
přístupu je nutné stáhnout skutečnou Pages konfiguraci, vytvořit/ověřit D1,
doplnit vrácené ID, aplikovat vzdálené migrace, nastavit Access a redeploynout.
Žádný identifikátor nebyl odhadnut ani vymyšlen.

## Rozsah commitu

Commit obsahuje pouze výše uvedené opravy, testy, migraci, dokumentaci a tento
report. Existující změna `AGENTS.md`, `.idea/` a ostatní SDD scratch soubory
zůstávají mimo staging.
