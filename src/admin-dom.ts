export type Child = Node | string | null;

type Properties<T> = Partial<Omit<T, 'dataset'>> & { dataset?: Record<string, string> };

export function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  properties: Properties<HTMLElementTagNameMap[K]> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const { dataset, ...rest } = properties;
  const result = document.createElement(tag);
  Object.assign(result, rest);
  Object.assign(result.dataset, dataset);
  result.append(...children.filter((child): child is Node | string => child !== null));
  return result;
}

const ICONS = {
  back: 'M15 5l-7 7 7 7',
  check: 'M5.5 12.5l4.5 4.5 8.5-9.5',
  close: 'M6 6l12 12M18 6L6 18',
  edit: 'M4 20h4L19 9l-4-4L4 16z',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 9a3 3 0 100 6 3 3 0 000-6z',
  hero: 'M3.5 5h17v14h-17zM3.5 14.5h17M7 14.5l4-5 3 3.5 1.5-1.5 3 3',
  next: 'M9 5l7 7-7 7',
  plus: 'M12 5v14M5 12h14',
  star: 'M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.6 9.7l5.8-.8z',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
};

export function icon(name: keyof typeof ICONS): SVGElement {
  const namespace = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(namespace, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'admin-icon');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(namespace, 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

/** Ikona s popiskem; na úzkém displeji se popisek schová. */
export const labelled = (name: keyof typeof ICONS, text: string) => [
  icon(name),
  element('span', {}, text),
];

export function button(
  content: Child | Child[],
  onclick: (event: MouseEvent) => void,
  properties: Properties<HTMLButtonElement> = {},
): HTMLButtonElement {
  return element(
    'button',
    { type: 'button', className: 'admin-button', onclick, ...properties },
    ...(Array.isArray(content) ? content : [content]),
  );
}

export function field(label: string, control: HTMLElement, hint?: string): HTMLElement {
  return element(
    'label',
    { className: 'admin-field' },
    label,
    control,
    hint ? element('small', {}, hint) : null,
  );
}

export function spinner(): HTMLElement {
  return element('span', { className: 'admin-spinner', ariaHidden: 'true' });
}

export type SaveState = 'saving' | 'saved' | 'failed' | 'untitled';

/** Stav automatického ukládání; po selhání slouží jako tlačítko pro nový pokus. */
export function showSaveState(control: HTMLButtonElement, state: SaveState): void {
  control.disabled = state !== 'failed';
  control.classList.toggle('is-failed', state === 'failed');
  control.replaceChildren(
    ...{
      saving: [spinner(), 'Ukládám…'],
      saved: [icon('check'), 'Uloženo'],
      failed: ['Neuloženo – zkusit znovu'],
      untitled: ['Zadejte název galerie'],
    }[state],
  );
}

/** Srovná potomky podle seznamu. Prvky na správném místě nechá být, neztratí tak fokus. */
export function syncChildren(parent: Element, nodes: readonly Element[]): void {
  let current = parent.firstElementChild;
  for (const node of nodes) {
    if (node === current) current = current.nextElementSibling;
    else parent.insertBefore(node, current);
  }
  while (current) {
    const next = current.nextElementSibling;
    current.remove();
    current = next;
  }
}
