# Petr Karásek — fotografické portfolio

České fotografické portfolio s responzivními galeriemi, krátkými autorskými
texty a fullscreen prohlížečem fotografií. Web je připravený jako statický
Vite build pro Cloudflare Pages; fotografie zatím používá přímo z adresáře
`data/`.

## Lokální vývoj

Vyžaduje Node.js 22 nebo novější.

```sh
npm install
npm run dev
```

Vývojový server vypíše lokální adresu do terminálu.

## Kontroly

```sh
npm test
npm run lint
npm run build
```

- `npm test` spustí testy rozložení, katalogu, stránek a lightboxu.
- `npm run lint` ověří TypeScript, JavaScript a formátování.
- `npm run build` provede typovou kontrolu a vytvoří produkční adresář `dist/`.

## Cloudflare Pages

Nastavení projektu:

- Production branch: `main`
- Framework preset: `Vite`
- Build command: `npm run build`
- Build output directory: `dist`
- Root directory: `/`

Každý push do produkční větve následně vytvoří nový deployment. R2, D1 a
administrace nejsou součástí této první verze; katalog v `src/gallery-data.ts`
je od vykreslování oddělený, aby jej později bylo možné nahradit serverovými
daty.
