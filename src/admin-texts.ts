import { openPreview } from './admin-dialogs';
import { button, element, field, labelled, showSaveState } from './admin-dom';
import type { EditorHost } from './admin-editor';
import type { AdminText } from './admin-types';

const SAVE_DELAY_MS = 800;

/** Stránka s upravitelnými texty, tak jak je v adrese administrace. */
export type TextPage = 'uvod' | 'o-mne';

/** Obrazovka s texty stránky O mně a úvodní stránky. */
export class TextsEditor {
  readonly root: HTMLElement;
  /** Neuložené texty podle klíče. */
  private readonly changes = new Map<string, string>();
  private readonly controls = new Map<string, HTMLInputElement | HTMLTextAreaElement>();
  private saveTimer: number | undefined;
  private readonly saveState = button(null, () => void this.flush(), {
    className: 'admin-save',
    dataset: { saveState: '' },
  });

  constructor(
    private readonly host: EditorHost,
    private readonly texts: Readonly<Record<string, AdminText>>,
  ) {
    this.root = element(
      'section',
      { className: 'admin-texts' },
      element(
        'div',
        { className: 'admin-bar' },
        button(labelled('back', 'Přehled'), () => host.open(null), {
          className: 'admin-button admin-button--quiet',
          dataset: { back: '' },
        }),
        this.saveState,
      ),
      element('h1', {}, 'Texty'),
      element(
        'div',
        { className: 'admin-texts__pages' },
        this.page(
          'uvod',
          'Úvodní stránka',
          '/',
          this.title(
            'home-title',
            'Tři krátká slova, poslední je kurzívou. Do řádku se vejde 10 znaků, delší by zasahovala do fotografie.',
          ),
          field(
            'Věta pod nadpisem',
            this.area('home-lead', 2),
            'Nejvýš 70 znaků, ať se úvod vejde na telefon.',
          ),
          field(
            'Věta nad galeriemi',
            this.area('home-galleries', 2),
            'Nejvýš 160 znaků.',
          ),
        ),
        this.page(
          'o-mne',
          'O mně',
          '/about',
          this.title(
            'about-title',
            'Tři krátké řádky, prostřední je kurzívou. Do řádku se vejde 14 znaků.',
          ),
          field('Úvodní odstavec', this.area('about-lead', 4)),
          field(
            'Další text',
            this.area('about-body', 9),
            'Odstavce oddělte prázdným řádkem.',
          ),
        ),
      ),
      element(
        'p',
        { className: 'admin-tips' },
        'Změny se ukládají samy a hned jsou na webu. Když pole vymažete, vrátí se původní text.',
      ),
    );
    showSaveState(this.saveState, 'saved');
  }

  get unsaved(): boolean {
    return this.changes.size > 0;
  }

  /** Text, který je po uložení na webu. */
  text(key: string): string {
    return this.controls.get(key)?.value.trim() || this.texts[key].original;
  }

  /** Na úzkém displeji jsou stránky pod sebou, proto k té druhé posune. */
  scrollTo(page: string | null): void {
    const [first, ...others] = this.root.querySelectorAll<HTMLElement>('[data-page]');
    const target = others.find((section) => section.dataset.page === page);
    if (target && target.offsetTop > first.offsetTop) {
      target.scrollIntoView({ behavior: 'instant' });
    }
  }

  private page(
    page: TextPage,
    name: string,
    address: string,
    ...fields: HTMLElement[]
  ): HTMLElement {
    return element(
      'section',
      { className: 'admin-texts__page', dataset: { page } },
      element(
        'header',
        {},
        element('h2', {}, name),
        button(labelled('eye', 'Náhled'), () => void this.preview(address), {
          dataset: { preview: address },
        }),
      ),
      ...fields,
    );
  }

  private title(prefix: string, hint: string): HTMLElement {
    return element(
      'fieldset',
      { className: 'admin-texts__title' },
      element('legend', {}, 'Nadpis'),
      ...[1, 2, 3].map((line) => {
        const input = element('input', {
          type: 'text',
          autocomplete: 'off',
          ariaLabel: `Nadpis, ${line}. řádek`,
          onkeydown: (event) => {
            if (event.key === 'Enter') input.blur();
          },
        });
        return this.connect(input, `${prefix}-${line}`);
      }),
      element('small', {}, hint),
    );
  }

  private area(key: string, rows: number): HTMLTextAreaElement {
    return this.connect(element('textarea', { rows }), key);
  }

  private connect<T extends HTMLInputElement | HTMLTextAreaElement>(
    control: T,
    key: string,
  ): T {
    const { value, original, max } = this.texts[key];
    this.controls.set(key, control);
    control.name = key;
    control.value = value;
    control.maxLength = max;
    control.placeholder = original;
    control.addEventListener('input', () => this.changed(key, control.value));
    control.addEventListener('blur', () => {
      if (control.value.trim()) return;
      control.value = original;
      this.changed(key, original);
    });
    return control;
  }

  private changed(key: string, value: string): void {
    this.changes.set(key, value);
    showSaveState(this.saveState, 'saving');
    window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => void this.flush(), SAVE_DELAY_MS);
  }

  /** Hned odešle neuložené změny. */
  flush(): Promise<void> {
    window.clearTimeout(this.saveTimer);
    if (!this.unsaved) return Promise.resolve();
    return this.host.run(() =>
      this.host.enqueue(async () => {
        if (!this.unsaved) return;
        const sent = new Map(this.changes);
        this.changes.clear();
        try {
          await this.host.api.saveTexts(Object.fromEntries(sent));
          if (!this.unsaved) showSaveState(this.saveState, 'saved');
        } catch (error) {
          // Co správce mezitím přepsal, má přednost před neodeslaným zněním.
          for (const [key, value] of sent) {
            if (!this.changes.has(key)) this.changes.set(key, value);
          }
          showSaveState(this.saveState, 'failed');
          throw error;
        }
      }),
    );
  }

  private async preview(address: string): Promise<void> {
    await this.flush();
    if (!this.unsaved) openPreview(address, '', 'stránka');
  }
}
