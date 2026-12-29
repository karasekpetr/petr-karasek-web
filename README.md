# Petr Karásek — fotografické portfolio

České fotografické portfolio s veřejnými galeriemi a administrací, ve které se
nahrávají fotografie a upravují galerie. Projekt používá jen služby dostupné bez
platební karty, proto nepoužívá R2 ani Cloudflare Zero Trust.

| Část                       | Kde je                                     |
| -------------------------- | ------------------------------------------ |
| web a API                  | Cloudflare Worker `foto`, tento repozitář  |
| texty, pořadí, stav        | databáze Cloudflare D1                     |
| soubory fotografií         | privátní repozitář `karasekpetr/photos`    |
| zveřejnění fotografií      | Cloudflare Worker `uloziste-fotek` nad ním |
| přihlášení do administrace | účet na GitHubu ze seznamu povolených      |

## Jak se fotografie dostane na web

1. Prohlížeč ji zmenší (nejvýš 1600 px, náhled 800–1000 px) a odstraní údaje EXIF
   včetně polohy. Originál se nikam neposílá.
   TIFF (RGB nebo odstíny šedi, 8 nebo 16 bitů) převádí `src/admin-tiff.ts`, protože
   ho většina prohlížečů neotevře.
2. API uloží soubory jedním commitem do repozitáře `photos` a zapíše je do D1 jako
   čekající (`ready = 0`).
3. Cloudflare nasadí repozitář `photos` jako Worker `uloziste-fotek`.
4. API ověří, že jsou velká verze i náhled dostupné, a teprve pak fotografii ukáže.

Veřejný web tak nikdy neukáže fotografii, která je jen v databázi, nebo jen v Gitu.
Ověření spouští otevřená administrace i běžná návštěva webu. Samotný push do
`photos` web nezmění; soubory tam proto nepřidávejte ani nemažte ručně.

Velikost 1600 px stačí na běžný monitor, ale ne na kvalitní velký tisk. Fotografie
nahrané dřív ve větší velikosti převede `scripts/shrink-photos.mjs`.

Koncepty skrývá jen web. Nasazený soubor otevře každý, kdo zná jeho přesnou adresu.

## Texty stránek

Texty stránky O mně a úvodní stránky se mění v administraci (Upravit texty). Seznam
polí, původní znění a nejvyšší délky jsou ve `functions/_lib/site-texts.ts`, ve
stránce je označuje atribut `data-text`. Databáze drží jen změněné texty a do stránky
je vkládá server. Původní znění musí být stejné v HTML i v seznamu, hlídá to test.

## Prostředí a nasazení

|              | Ostrý web                              | Testovací web                                |
| ------------ | -------------------------------------- | -------------------------------------------- |
| větev        | `main`                                 | `devel`                                      |
| adresa       | <https://foto.petrkarasek.workers.dev> | <https://foto-devel.petrkarasek.workers.dev> |
| Worker       | `foto`                                 | `foto-devel`                                 |
| databáze     | `petr-karasek-gallery`                 | `petr-karasek-gallery-devel`                 |
| složka fotek | kořen `public/`                        | `public/devel/`                              |

Úložiště fotek <https://uloziste-fotek.petrkarasek.workers.dev> je společné. Testovací
web nahrává jen do své složky a soubory mimo ni nikdy nesmaže.

Každý Worker je v Cloudflare připojený ke svému repozitáři a větvi (Settings →
Builds). Push do větve ho sestaví a nasadí:

| Worker           | Production branch           | Build command   | Deploy command                    |
| ---------------- | --------------------------- | --------------- | --------------------------------- |
| `foto`           | `main`                      | `npm run build` | `npx wrangler deploy`             |
| `foto-devel`     | `devel`                     | `npm run build` | `npx wrangler deploy --env devel` |
| `uloziste-fotek` | `main` (repozitář `photos`) | prázdný         | `npx wrangler deploy`             |

Path je všude `/` a volba Enable Preview Builds vypnutá. Jestli se push nasadil, ukáže
na GitHubu u commitu kontrola „Workers Builds: foto-devel“, u ostrého webu „foto“.

### Větve a verze

1. Změna vzniká ve vlastní větvi, hotová se sloučí do `devel` a vyzkouší na testovacím
   webu.
2. Schválená verze se sloučí z `devel` do `main`, tím se nasadí ostrý web.
3. Commit na `main` dostane tag `vX.Y.Z`. První funkční verze je `v1.0.0`.

**Migrace se nespouštějí automaticky**, protože výchozí token pro buildy nemá právo
k D1. Novou migraci aplikujte před pushem kódu, který ji potřebuje:
`npm run d1:migrate:devel`, po vyzkoušení `npm run d1:migrate:remote`.

## Přihlášení do administrace

Přihlašuje se přes GitHub App nainstalovanou jen na repozitář `photos` s právem
Contents: Read and write. V aplikaci musí být obě návratové adresy:

- `https://foto.petrkarasek.workers.dev/api/auth/callback`
- `https://foto-devel.petrkarasek.workers.dev/api/auth/callback`

`GITHUB_CLIENT_ID` patří do `vars` ve `wrangler.jsonc`. Tajný klíč se zadává jen
interaktivně a nikdy nepatří do Gitu:

```sh
npx wrangler secret put GITHUB_CLIENT_SECRET --env=""
npx wrangler secret put GITHUB_CLIENT_SECRET --env devel
```

Přístup mají účty, jejichž číselné ID je v `ADMIN_GITHUB_IDS`. ID zjistíte na
`https://api.github.com/users/<jméno>`. Další účet potřebuje i právo zápisu do
repozitáře `photos`. Přihlášení platí nejvýš 8 hodin a odebrání ID ho ukončí hned po
nasazení.

## Lokální vývoj

Projekt vyžaduje Node.js 22.13 nebo novější.

```sh
npm install
cp .dev.vars.example .dev.vars
npm run d1:migrate:local
npm run dev
```

V PowerShellu použijte místo `cp` příkaz `Copy-Item`. S `LOCAL_AUTH_BYPASS=true` v
`.dev.vars` se administrace otevře bez přihlášení a lze upravovat texty; nahrávání
fotografií vyžaduje přihlášení. Volba funguje jen spolu s `ENVIRONMENT=local`.
Lokální databáze je v gitignorovaném adresáři `.wrangler/`.

## Příkazy

- `npm test` spustí testy; nepotřebují Cloudflare ani GitHub.
- `npm run lint` ověří kód a formátování.
- `npm run build` zkontroluje typy, vytvoří web v `dist/` a API v `build/worker/`.
- `npm run d1:migrate:local`, `d1:migrate:devel` a `d1:migrate:remote` aplikují migrace
  do lokální, testovací a ostré databáze.
- `npm run deploy:devel` a `npm run deploy` nasadí web ručně, mimo automatický build.
