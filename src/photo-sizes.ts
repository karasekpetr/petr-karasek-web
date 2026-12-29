/** Velikosti nahrávaných fotek. Bez importů, aby je mohl použít i skript v Node.js. */

/** Na monitor stačí, na velký tisk ne; víc by se dalo zneužít. */
export const FULL_SIZE = 1600;
/** Náhled na výšku je v mřížce stejně široký jako na šířku, potřebuje víc bodů. */
export const THUMB_SIZE = { landscape: 800, portrait: 1000 };
