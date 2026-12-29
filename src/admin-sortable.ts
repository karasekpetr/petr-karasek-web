import { element, syncChildren } from './admin-dom';

export interface SortableOptions {
  /** Selektor řazených položek. Uchopit je lze za prvek s atributem data-handle. */
  items: string;
  /** Položky, které se přesunou společně s uchopenou. */
  group?: (item: HTMLElement) => HTMLElement[];
  /** Pořadí v DOM se změnilo a uživatel přesun dokončil. */
  onChange: () => void;
}

const MOUSE_DISTANCE = 6;
const TOUCH_TOLERANCE = 10;
const LONG_PRESS_MS = 320;
const ANIMATION_MS = 160;
const SCROLL_ZONE = 90;
const KEY_STEPS: Record<string, number> = {
  ArrowLeft: -1,
  ArrowUp: -1,
  ArrowRight: 1,
  ArrowDown: 1,
};

/** Klik, který prohlížeč pošle po puštění tažené položky, nesmí nic označit ani otevřít. */
function swallowNextClick(): void {
  const swallow = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener('click', swallow, { capture: true, once: true });
  window.setTimeout(() => window.removeEventListener('click', swallow, true), 50);
}

function createGhost(handle: HTMLElement, count: number): HTMLElement {
  const box = handle.getBoundingClientRect();
  const ghost = element('div', { className: 'admin-ghost', ariaHidden: 'true' });
  ghost.append(...[...handle.childNodes].map((node) => node.cloneNode(true)));
  if (count > 1) ghost.append(element('strong', {}, String(count)));
  Object.assign(ghost.style, {
    top: `${box.top}px`,
    left: `${box.left}px`,
    width: `${box.width}px`,
    height: `${box.height}px`,
  });
  document.body.append(ghost);
  return ghost;
}

/**
 * Řazení přetažením: myší hned, prstem po podržení (jinak by nešlo stránku posouvat),
 * z klávesnice Shift + šipky. Ostatní položky se rozestupují už během tažení.
 */
export function makeSortable(container: HTMLElement, options: SortableOptions): void {
  let dragging = false;
  const items = () => [...container.querySelectorAll<HTMLElement>(options.items)];

  const arrange = (order: readonly HTMLElement[]) => {
    const before = new Map(order.map((item) => [item, item.getBoundingClientRect()]));
    const others = [...container.children].filter(
      (child) => !order.includes(child as HTMLElement),
    );
    syncChildren(container, [...order, ...others]);
    for (const [item, from] of before) {
      const to = item.getBoundingClientRect();
      if (from.left === to.left && from.top === to.top) continue;
      item.animate?.(
        [
          { transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)` },
          { transform: 'none' },
        ],
        { duration: ANIMATION_MS, easing: 'ease-out' },
      );
    }
  };

  /** Pořadí, ve kterém přesouvané položky zaujmou místo cílové. */
  const orderAround = (
    moved: readonly HTMLElement[],
    grabbed: HTMLElement,
    target: HTMLElement,
  ) => {
    const current = items();
    const rest = current.filter((item) => !moved.includes(item));
    const forward = current.indexOf(grabbed) < current.indexOf(target);
    rest.splice(rest.indexOf(target) + (forward ? 1 : 0), 0, ...moved);
    return rest;
  };

  const find = (event: Event) => {
    const handle = (event.target as Element).closest<HTMLElement>('[data-handle]');
    const item = handle?.closest<HTMLElement>(options.items);
    return handle && item ? { handle, item } : null;
  };

  container.addEventListener('keydown', (event) => {
    const step = KEY_STEPS[event.key];
    const found = event.shiftKey && step ? find(event) : null;
    if (!found) return;
    event.preventDefault();
    const current = items();
    const target = current[current.indexOf(found.item) + step];
    if (!target) return;
    arrange(orderAround([found.item], found.item, target));
    found.handle.focus();
    options.onChange();
  });

  // Musí být připojený předem a nepasivní, jinak prohlížeč během tažení posouvá stránku.
  container.addEventListener(
    'touchmove',
    (event) => {
      if (dragging) event.preventDefault();
    },
    { passive: false },
  );

  container.addEventListener('pointerdown', (start) => {
    const found = find(start);
    if (!found || start.button !== 0 || !start.isPrimary || dragging) return;
    const { handle, item } = found;
    const touch = start.pointerType !== 'mouse';
    const listeners = new AbortController();
    const { signal } = listeners;
    let [x, y] = [start.clientX, start.clientY];
    let original: HTMLElement[] = [];
    let moved: HTMLElement[] = [];
    let ghost: HTMLElement | null = null;
    let frame = 0;
    let settledAt = 0;

    const step = () => {
      ghost!.style.transform = `translate(${x - start.clientX}px, ${y - start.clientY}px)`;
      if (y < SCROLL_ZONE) window.scrollBy(0, (y - SCROLL_ZONE) / 6);
      else if (y > window.innerHeight - SCROLL_ZONE) {
        window.scrollBy(0, (y - window.innerHeight + SCROLL_ZONE) / 6);
      }
      // Během animace jsou položky jinde, než kam patří, a cíl by přeskakoval.
      if (performance.now() >= settledAt) {
        const target = document
          .elementFromPoint(x, y)
          ?.closest<HTMLElement>(options.items);
        if (target && container.contains(target) && !moved.includes(target)) {
          arrange(orderAround(moved, item, target));
          settledAt = performance.now() + ANIMATION_MS;
        }
      }
      frame = requestAnimationFrame(step);
    };

    const lift = () => {
      dragging = true;
      original = items();
      const group = options.group?.(item) ?? [item];
      moved = original.filter((candidate) => group.includes(candidate));
      ghost = createGhost(handle, moved.length);
      for (const one of moved) one.classList.add('is-dragging');
      document.documentElement.classList.add('is-sorting');
      frame = requestAnimationFrame(step);
    };
    const longPress = touch ? window.setTimeout(lift, LONG_PRESS_MS) : undefined;

    const finish = (keep: boolean) => {
      window.clearTimeout(longPress);
      listeners.abort();
      if (!ghost) return;
      cancelAnimationFrame(frame);
      ghost.remove();
      dragging = false;
      for (const one of moved) one.classList.remove('is-dragging');
      document.documentElement.classList.remove('is-sorting');
      swallowNextClick();
      if (!keep) arrange(original);
      else if (items().some((one, index) => one !== original[index]))
        options.onChange();
    };

    window.addEventListener(
      'pointermove',
      (event) => {
        if (event.pointerId !== start.pointerId) return;
        [x, y] = [event.clientX, event.clientY];
        if (ghost) return;
        const distance = Math.hypot(x - start.clientX, y - start.clientY);
        if (!touch && distance > MOUSE_DISTANCE) lift();
        else if (touch && distance > TOUCH_TOLERANCE) finish(false);
      },
      { signal },
    );
    window.addEventListener(
      'pointerup',
      (event) => {
        if (event.pointerId === start.pointerId) finish(true);
      },
      { signal },
    );
    window.addEventListener('pointercancel', () => finish(false), { signal });
    window.addEventListener('blur', () => finish(false), { signal });
    window.addEventListener(
      'contextmenu',
      (event) => {
        if (touch) event.preventDefault();
      },
      { signal },
    );
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Escape' || !ghost) return;
        event.stopPropagation();
        finish(false);
      },
      { signal, capture: true },
    );
  });
}
