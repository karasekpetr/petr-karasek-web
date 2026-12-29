// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { mountIntroScroll, wheelTarget } from '../src/intro-scroll';

let stop: AbortController;
let scrollTo: ReturnType<typeof vi.fn>;

/** Úvod vysoký `introHeight` v okně vysokém 900 px, stránka odrolovaná o `scrollY`. */
function mount(introHeight: number, scrollY = 0): void {
  const galleries = document.createElement('section');
  galleries.getBoundingClientRect = () =>
    new DOMRect(0, introHeight - scrollY, 1440, 2000);
  const view = {
    innerHeight: 900,
    scrollY,
    scrollTo,
    addEventListener: (
      type: string,
      listener: EventListener,
      options: AddEventListenerOptions,
    ) => window.addEventListener(type, listener, { ...options, signal: stop.signal }),
  };
  mountIntroScroll(view as unknown as Window, galleries);
}

function wheel(at: number, init: WheelEventInit): WheelEvent {
  const event = new WheelEvent('wheel', { cancelable: true, ...init });
  Object.defineProperty(event, 'timeStamp', { value: at });
  window.dispatchEvent(event);
  return event;
}

beforeEach(() => {
  stop = new AbortController();
  scrollTo = vi.fn();
});

afterEach(() => stop.abort());

test('kolečko vede z úvodu na galerie a zpět, jinde roluje běžně', () => {
  expect(wheelTarget(100, 0, 900)).toBe(900);
  expect(wheelTarget(100, 450, 900)).toBe(900);
  expect(wheelTarget(100, 900, 900)).toBeNull();
  expect(wheelTarget(-100, 900, 900)).toBe(0);
  expect(wheelTarget(-100, 1400, 900)).toBeNull();
  expect(wheelTarget(-100, 0, 900)).toBeNull();
});

test('jedno švihnutí touchpadem posune stránku jen jednou', () => {
  mount(900);
  for (let at = 0; at <= 1000; at += 50) {
    expect(wheel(at, { deltaY: 40 }).defaultPrevented).toBe(true);
  }
  expect(scrollTo).toHaveBeenCalledTimes(1);
  expect(scrollTo).toHaveBeenCalledWith(0, 900);
});

test('přiblížení stránky a vodorovný posun zůstávají prohlížeči', () => {
  mount(900);
  expect(wheel(0, { deltaY: 100, ctrlKey: true }).defaultPrevented).toBe(false);
  expect(wheel(10, { deltaY: 5, deltaX: 80 }).defaultPrevented).toBe(false);
  expect(scrollTo).not.toHaveBeenCalled();
});

test('do už rozjetého rolování se nezasahuje', () => {
  mount(900, 890);
  wheel(0, { deltaY: -100, cancelable: false });
  expect(scrollTo).not.toHaveBeenCalled();
});

test('v okně, kam se úvod nevejde, kolečko nic nepřeskočí', () => {
  mount(1100);
  expect(wheel(0, { deltaY: 100 }).defaultPrevented).toBe(false);
  expect(scrollTo).not.toHaveBeenCalled();
});
