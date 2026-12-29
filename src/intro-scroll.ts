/** Než dojede posun na galerie, další otočení kolečka se nepočítá. */
const MOVE_MS = 700;
/** Touchpad po švihnutí posílá pohyb ještě chvíli; za nový se počítá až po odmlce. */
const PAUSE_MS = 90;
const LIMIT_MS = 2000;

/** Kam z úvodu odroluje kolečko: na galerie, zpět nahoru, nebo `null` = běžné rolování. */
export function wheelTarget(
  deltaY: number,
  scrollY: number,
  galleriesTop: number,
): number | null {
  if (deltaY > 0 && scrollY < galleriesTop - 1) return galleriesTop;
  if (deltaY < 0 && scrollY > 0 && scrollY <= galleriesTop + 1) return 0;
  return null;
}

/** Úvod je přes celou obrazovku, kolečko z něj proto přejede rovnou na galerie. */
export function mountIntroScroll(view: Window, galleries: HTMLElement): void {
  let started = -Infinity;
  let last = -Infinity;

  view.addEventListener(
    'wheel',
    (event) => {
      const zoomOrSideways =
        event.ctrlKey ||
        event.shiftKey ||
        Math.abs(event.deltaX) > Math.abs(event.deltaY);
      // Rozjeté rolování zastavit nejde, posun by se s ním přetahoval.
      if (zoomOrSideways || !event.cancelable) return;

      const now = event.timeStamp;
      const moving =
        now - started < MOVE_MS || (now - last < PAUSE_MS && now - started < LIMIT_MS);
      last = now;
      if (moving) {
        event.preventDefault();
        return;
      }

      const top = Math.round(galleries.getBoundingClientRect().top + view.scrollY);
      // V nízkém okně se úvod nevejde celý, přeskočením by jeho konec nebyl vidět.
      if (top > view.innerHeight + 1) return;
      const target = wheelTarget(event.deltaY, view.scrollY, top);
      if (target === null) return;
      event.preventDefault();
      started = now;
      // Plynulost řídí `scroll-behavior` ve stylech, takže respektuje omezení pohybu.
      view.scrollTo(0, target);
    },
    { passive: false },
  );
}
