import {
  AdminApi,
  ApiError,
  type RequestFunction,
  type UploadedPhoto,
} from './admin-api';
import { prepareInBackground } from './admin-image-client';
import type { PreparedImage } from './admin-images';
import type { AdminGallery, AdminPhoto, GalleryStatus } from './admin-types';
import { formatPhotoCount } from './format';
import './admin.css';

export interface AdminAppOptions {
  request?: RequestFunction;
  confirm?: (message: string) => boolean;
  prepare?: (file: Blob) => Promise<PreparedImage>;
}

export interface AdminApp {
  load(): Promise<void>;
  /** Dokončení právě běžící operace; využívají ho testy. */
  whenIdle(): Promise<void>;
}

type Child = Node | string | null;

const PHOTOS_PER_COMMIT = 40;
const PENDING_CHECK_MS = 10_000;
const LOGIN_URL = '/api/auth/login';

const STATUS_LABELS: Record<GalleryStatus, string> = {
  draft: 'Koncept',
  published: 'Publikováno',
  archived: 'Archivováno',
};

const LOGIN_ERRORS: Record<string, string> = {
  nastaveni: 'Přihlášení přes GitHub ještě není nastavené.',
  prihlaseni: 'Přihlášení se nepodařilo dokončit. Zkuste to znovu.',
  pristup: 'Tento účet na GitHubu nemá do administrace přístup.',
};

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  properties: Partial<Omit<HTMLElementTagNameMap[K], 'dataset'>> & {
    dataset?: Record<string, string>;
  } = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const { dataset, ...rest } = properties;
  const result = document.createElement(tag);
  Object.assign(result, rest);
  Object.assign(result.dataset, dataset);
  result.append(...children.filter((child): child is Node | string => child !== null));
  return result;
}

function button(
  label: string,
  onclick: () => void,
  properties: Partial<Omit<HTMLButtonElement, 'dataset'>> & {
    dataset?: Record<string, string>;
  } = {},
): HTMLButtonElement {
  return element(
    'button',
    { type: 'button', className: 'admin-button', onclick, ...properties },
    label,
  );
}

function field(
  label: string,
  control: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
): HTMLLabelElement {
  return element(
    'label',
    { className: 'admin-field' },
    element('span', {}, label),
    control,
  );
}

function badge(status: GalleryStatus): HTMLElement {
  return element(
    'span',
    { className: `admin-badge admin-badge--${status}` },
    STATUS_LABELS[status],
  );
}

class AdminController implements AdminApp {
  private readonly api: AdminApi;
  private readonly confirm: (message: string) => boolean;
  private readonly prepare: (file: Blob) => Promise<PreparedImage>;
  private readonly status: HTMLElement;
  private readonly content: HTMLElement;
  private readonly previews = new Map<string, string>();
  private readonly selected = new Set<string>();
  private login = '';
  private testing = false;
  private galleries: AdminGallery[] = [];
  /** Rozepsaná kopie otevřené galerie; na server jde až po uložení. */
  private draft: AdminGallery | null = null;
  private dirty = false;
  private busy = false;
  private dragged: string | null = null;
  private running: Promise<void> = Promise.resolve();
  private pendingTimer: number | undefined;

  constructor(page: HTMLElement, options: AdminAppOptions) {
    this.api = new AdminApi(options.request ?? fetch);
    this.confirm = options.confirm ?? ((message) => window.confirm(message));
    this.prepare = options.prepare ?? prepareInBackground;
    this.status = page.querySelector<HTMLElement>('[data-admin-status]')!;
    this.content = page.querySelector<HTMLElement>('[data-admin-content]')!;
    window.addEventListener('beforeunload', (event) => {
      if (this.dirty || this.busy) event.preventDefault();
    });
    window.addEventListener('hashchange', () => this.openFromAddress());
  }

  async load(): Promise<void> {
    this.progress('Načítám galerie…');
    try {
      const catalog = await this.api.catalog();
      this.login = catalog.login;
      this.testing = catalog.testing;
      this.galleries = catalog.galleries;
      this.message('');
      this.openFromAddress();
      this.watchPending();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        this.renderLogin();
        return;
      }
      this.message(
        `Administraci se nepodařilo načíst. ${error instanceof ApiError ? error.message : ''}`.trim(),
        'alert',
      );
    }
  }

  whenIdle(): Promise<void> {
    return this.running;
  }

  private message(text: string, role: 'status' | 'alert' = 'status', ...more: Child[]) {
    this.status.className = text ? `admin-status admin-status--${role}` : '';
    this.status.setAttribute('role', role);
    this.status.replaceChildren(
      text,
      ...more.filter((child): child is Node | string => child !== null),
    );
  }

  /**
   * Točítko s popisem běžící operace, se známým podílem (0–1) i ukazatel průběhu.
   * Mění se na místě, jinak by se animace s každým krokem trhala.
   */
  private progress(text: string, ratio?: number): void {
    if (!this.status.querySelector('[data-progress-text]')) {
      this.status.className = 'admin-status admin-status--progress';
      this.status.setAttribute('role', 'status');
      this.status.replaceChildren(
        element('span', { className: 'admin-spinner', ariaHidden: 'true' }),
        element('span', { dataset: { progressText: '' } }),
        element('span', { ariaHidden: 'true', dataset: { progressPercent: '' } }),
        element('progress', { max: 1, ariaLabel: 'Průběh nahrávání' }),
      );
    }
    const percent = ratio === undefined ? '' : `${Math.round(ratio * 100)} %`;
    this.status.querySelector('[data-progress-text]')!.textContent = text;
    this.status.querySelector('[data-progress-percent]')!.textContent = percent;
    const bar = this.status.querySelector('progress')!;
    bar.hidden = ratio === undefined;
    bar.value = ratio ?? 0;
  }

  /** Spustí jednu operaci; během ní jsou ovládací prvky zamčené. */
  private run(progress: string, action: () => Promise<string>): void {
    if (this.busy) return;
    this.busy = true;
    this.progress(progress);
    this.updateControls();
    this.running = (async () => {
      try {
        this.message(await action());
      } catch (error) {
        this.reportError(error);
      } finally {
        this.busy = false;
        this.updateControls();
      }
    })();
  }

  private reportError(error: unknown): void {
    if (error instanceof ApiError && error.status === 401) {
      // Nové okno, aby se neztratily rozepsané změny.
      this.message(
        `${error.message} Vaše úpravy na stránce zůstaly. `,
        'alert',
        element(
          'a',
          { href: LOGIN_URL, target: '_blank', className: 'admin-link' },
          'Přihlásit se v novém okně',
        ),
      );
      return;
    }
    if (!(error instanceof ApiError)) console.error(error);
    this.message(
      error instanceof ApiError
        ? error.message
        : 'Operace se nezdařila. Zkuste to znovu.',
      'alert',
    );
  }

  private updateControls(): void {
    for (const control of this.content.querySelectorAll<
      HTMLButtonElement | HTMLInputElement
    >('button, input[type="file"]')) {
      control.disabled = this.busy || control.dataset.unavailable === 'true';
    }
    const save = this.content.querySelector<HTMLButtonElement>('[data-save]');
    if (save) {
      save.disabled = this.busy || !this.dirty;
      save.textContent = this.dirty ? 'Uložit změny' : 'Vše uloženo';
    }
    const remove =
      this.content.querySelector<HTMLButtonElement>('[data-delete-photos]');
    if (remove) {
      remove.hidden = this.selected.size === 0;
      remove.textContent = `Smazat vybrané (${this.selected.size})`;
    }
  }

  private markDirty(): void {
    this.dirty = true;
    this.updateControls();
  }

  // --- navigace ---

  private openFromAddress(): void {
    const key = new URLSearchParams(window.location.hash.slice(1)).get('galerie');
    if ((this.draft?.folderKey ?? null) === key && this.content.hasChildNodes()) return;
    if (this.dirty && !this.confirm('Zahodit neuložené změny?')) {
      window.location.hash = `galerie=${encodeURIComponent(this.draft!.folderKey)}`;
      return;
    }
    const gallery = this.galleries.find((candidate) => candidate.folderKey === key);
    this.dirty = false;
    this.selected.clear();
    this.draft = gallery ? structuredClone(gallery) : null;
    this.render();
  }

  private open(folderKey: string | null): void {
    window.location.hash = folderKey ? `galerie=${encodeURIComponent(folderKey)}` : '';
    this.openFromAddress();
  }

  private replaceGallery(gallery: AdminGallery): void {
    this.galleries = this.galleries.map((candidate) =>
      candidate.folderKey === gallery.folderKey ? gallery : candidate,
    );
  }

  // --- přihlášení ---

  private renderLogin(): void {
    const reason = new URLSearchParams(window.location.search).get('chyba') ?? '';
    this.message(LOGIN_ERRORS[reason] ?? '', 'alert');
    this.content.replaceChildren(
      element(
        'section',
        { className: 'admin-login' },
        element('h2', {}, 'Přihlášení správce'),
        element('p', {}, 'Přístup mají jen povolené účty na GitHubu.'),
        element(
          'a',
          { href: LOGIN_URL, className: 'admin-button admin-button--primary' },
          'Přihlásit se přes GitHub',
        ),
      ),
    );
  }

  private render(): void {
    this.content.replaceChildren(
      ...(this.draft ? this.editor(this.draft) : this.overview()),
    );
    this.updateControls();
  }

  // --- přehled galerií ---

  private overview(): HTMLElement[] {
    const title = element('input', {
      name: 'newTitle',
      type: 'text',
      required: true,
      maxLength: 120,
      autocomplete: 'off',
    });
    const form = element(
      'form',
      {
        className: 'admin-create',
        dataset: { createGallery: '' },
        onsubmit: (event: Event) => {
          event.preventDefault();
          this.createGallery(title.value.trim());
        },
      },
      field('Název nové galerie', title),
      element(
        'button',
        { type: 'submit', className: 'admin-button admin-button--primary' },
        'Vytvořit galerii',
      ),
    );
    const list = element('ol', { className: 'admin-list' });
    this.galleries.forEach((gallery, index) => list.append(this.row(gallery, index)));
    return [
      element(
        'div',
        { className: 'admin-user' },
        element(
          'span',
          {},
          `Přihlášený účet: ${this.login}`,
          this.testing ? ' · testovací web, změny se na ostrém neprojeví' : null,
        ),
        button('Odhlásit se', () => this.logout()),
      ),
      form,
      this.galleries.length > 0
        ? list
        : element('p', { className: 'admin-empty' }, 'Zatím tu není žádná galerie.'),
    ];
  }

  private row(gallery: AdminGallery, index: number): HTMLElement {
    const cover =
      gallery.photos.find((photo) => photo.id === gallery.coverPhotoId) ??
      gallery.photos[0];
    const name = gallery.title;
    return element(
      'li',
      { className: 'admin-row', dataset: { gallery: gallery.folderKey } },
      cover
        ? this.thumbnail(cover, '')
        : element('span', { className: 'admin-thumb admin-thumb--empty' }),
      element(
        'div',
        { className: 'admin-row__text' },
        element('h2', {}, name),
        element('p', {}, formatPhotoCount(gallery.photos.length)),
      ),
      badge(gallery.status),
      element(
        'div',
        { className: 'admin-row__actions' },
        button('↑', () => this.moveGallery(index, -1), {
          ariaLabel: `Posunout galerii ${name} nahoru`,
          dataset: { move: 'up', unavailable: String(index === 0) },
        }),
        button('↓', () => this.moveGallery(index, 1), {
          ariaLabel: `Posunout galerii ${name} dolů`,
          dataset: {
            move: 'down',
            unavailable: String(index === this.galleries.length - 1),
          },
        }),
        button('Upravit', () => this.open(gallery.folderKey), {
          ariaLabel: `Upravit galerii ${name}`,
          dataset: { edit: '' },
        }),
      ),
    );
  }

  private createGallery(title: string): void {
    if (!title) return;
    this.run('Vytvářím galerii…', async () => {
      const gallery = await this.api.createGallery(title);
      this.galleries.push(gallery);
      this.open(gallery.folderKey);
      return `Galerie „${gallery.title}“ je založená jako koncept. Teď do ní přidejte fotografie.`;
    });
  }

  private moveGallery(index: number, delta: number): void {
    const previous = this.galleries;
    const next = [...previous];
    [next[index], next[index + delta]] = [next[index + delta], next[index]];
    const { folderKey } = previous[index];
    const show = (galleries: AdminGallery[]) => {
      this.galleries = galleries;
      this.render();
    };
    this.run('Ukládám pořadí galerií…', async () => {
      show(next);
      try {
        await this.api.saveOrder(next.map((gallery) => gallery.folderKey));
      } catch (error) {
        show(previous);
        throw error;
      }
      return 'Pořadí galerií je uložené.';
    });
    void this.running.then(() =>
      this.focusMove(`[data-gallery="${folderKey}"]`, delta),
    );
  }

  private focusMove(selector: string, delta: number): void {
    const item = this.content.querySelector(selector);
    const preferred = delta < 0 ? 'up' : 'down';
    (
      item?.querySelector<HTMLElement>(`[data-move="${preferred}"]:not(:disabled)`) ??
      item?.querySelector<HTMLElement>('[data-move]:not(:disabled)')
    )?.focus();
  }

  private logout(): void {
    this.run('Odhlašuji…', async () => {
      await this.api.logout();
      window.clearInterval(this.pendingTimer);
      this.renderLogin();
      return 'Jste odhlášeni.';
    });
  }

  // --- úprava galerie ---

  private editor(draft: AdminGallery): HTMLElement[] {
    const title = element('input', {
      name: 'title',
      type: 'text',
      value: draft.title,
      maxLength: 120,
      autocomplete: 'off',
      oninput: () => {
        draft.title = title.value;
        this.markDirty();
      },
    });
    const introduction = element('textarea', {
      name: 'introduction',
      rows: 4,
      value: draft.introduction,
      maxLength: 2000,
      oninput: () => {
        draft.introduction = introduction.value;
        this.markDirty();
      },
    });
    const status = element(
      'select',
      {
        name: 'status',
        onchange: () => {
          draft.status = status.value as GalleryStatus;
          this.markDirty();
        },
      },
      ...Object.entries(STATUS_LABELS).map(([value, label]) =>
        element('option', { value, selected: value === draft.status }, label),
      ),
    );
    const grid = element('ul', { className: 'admin-photos' });
    draft.photos.forEach((photo, index) =>
      grid.append(this.photoCard(draft, photo, index)),
    );
    return [
      button('← Všechny galerie', () => this.open(null), { className: 'back-link' }),
      element(
        'section',
        { className: 'admin-panel' },
        field('Název galerie', title),
        field('Úvod (nepovinný)', introduction),
        field('Stav', status),
        element(
          'p',
          { className: 'admin-hint' },
          'Na webu jsou vidět jen publikované galerie.',
        ),
      ),
      this.uploadZone(draft.folderKey),
      this.pendingNotice(draft),
      grid,
      element(
        'div',
        { className: 'admin-actions' },
        button('Uložit změny', () => this.save(), {
          className: 'admin-button admin-button--primary',
          dataset: { save: '' },
        }),
        button('Smazat vybrané', () => this.deletePhotos(), {
          className: 'admin-button admin-button--danger',
          dataset: { deletePhotos: '' },
        }),
        button('Smazat celou galerii', () => this.deleteGallery(), {
          className: 'admin-button admin-button--danger',
          dataset: { deleteGallery: '' },
        }),
      ),
    ];
  }

  private pendingNotice(draft: AdminGallery): HTMLElement {
    const count = draft.photos.filter((photo) => !photo.ready).length;
    return element(
      'p',
      {
        className: 'admin-hint admin-hint--pending',
        dataset: { pendingNotice: '' },
        hidden: count === 0,
      },
      element('span', { className: 'admin-spinner', ariaHidden: 'true' }),
      `${formatPhotoCount(count)} se právě nasazuje na web. Objeví se tam samy, stránku můžete zavřít.`,
    );
  }

  private thumbnail(photo: AdminPhoto, alt: string): HTMLElement {
    const source =
      this.previews.get(photo.id) ?? (photo.ready ? photo.thumbUrl : undefined);
    return source
      ? element('img', { className: 'admin-thumb', src: source, alt, loading: 'lazy' })
      : element(
          'span',
          { className: 'admin-thumb admin-thumb--empty' },
          'Nasazuje se na web…',
        );
  }

  private photoCard(
    draft: AdminGallery,
    photo: AdminPhoto,
    index: number,
  ): HTMLElement {
    const label = `fotografii ${index + 1}`;
    const caption = element('input', {
      type: 'text',
      value: photo.caption,
      maxLength: 500,
      dataset: { caption: '' },
      oninput: () => {
        photo.caption = caption.value;
        this.markDirty();
      },
    });
    const alt = element('input', {
      type: 'text',
      value: photo.alt,
      maxLength: 300,
      dataset: { alt: '' },
      oninput: () => {
        photo.alt = alt.value;
        this.markDirty();
      },
    });
    const cover = element('input', {
      type: 'radio',
      name: 'cover',
      checked: draft.coverPhotoId === photo.id,
      onchange: () => {
        draft.coverPhotoId = photo.id;
        this.markDirty();
      },
    });
    const select = element('input', {
      type: 'checkbox',
      checked: this.selected.has(photo.id),
      ariaLabel: `Vybrat ${label} ke smazání`,
      dataset: { select: '' },
      onchange: () => {
        if (select.checked) this.selected.add(photo.id);
        else this.selected.delete(photo.id);
        this.updateControls();
      },
    });
    const handle = element(
      'div',
      {
        className: 'admin-photo__image',
        draggable: true,
        title: `${photo.name} – přetažením změníte pořadí`,
        ondragstart: (event) => {
          this.dragged = photo.id;
          event.dataTransfer?.setData('text/plain', photo.id);
        },
        ondragend: () => (this.dragged = null),
      },
      this.thumbnail(photo, photo.alt || photo.name),
    );
    handle.querySelector('img')?.setAttribute('draggable', 'false');
    return element(
      'li',
      {
        className: 'admin-photo',
        dataset: { photo: photo.id },
        ondragover: (event) => {
          if (this.dragged && this.dragged !== photo.id) event.preventDefault();
        },
        ondrop: (event) => {
          if (!this.dragged) return;
          event.preventDefault();
          const from = draft.photos.findIndex((item) => item.id === this.dragged);
          this.dragged = null;
          this.movePhoto(from, index);
        },
      },
      handle,
      field('Popisek pod fotografií', caption),
      field('Popis pro nevidomé a vyhledávače', alt),
      element(
        'div',
        { className: 'admin-photo__actions' },
        element('label', { className: 'admin-choice' }, cover, 'Náhled galerie'),
        element('label', { className: 'admin-choice' }, select, 'Vybrat'),
        button('↑', () => this.movePhoto(index, index - 1), {
          ariaLabel: `Posunout ${label} dopředu`,
          dataset: { move: 'up', unavailable: String(index === 0) },
        }),
        button('↓', () => this.movePhoto(index, index + 1), {
          ariaLabel: `Posunout ${label} dozadu`,
          dataset: {
            move: 'down',
            unavailable: String(index === draft.photos.length - 1),
          },
        }),
      ),
    );
  }

  private movePhoto(from: number, to: number): void {
    const photos = this.draft?.photos;
    if (this.busy || !photos?.[from] || !photos[to] || from === to) return;
    const [photo] = photos.splice(from, 1);
    photos.splice(to, 0, photo);
    this.dirty = true;
    this.render();
    this.focusMove(`[data-photo="${photo.id}"]`, to - from);
  }

  private save(): void {
    const { draft } = this;
    if (!draft) return;
    this.run('Ukládám změny…', async () => {
      const saved = await this.api.saveGallery(draft);
      this.replaceGallery(saved);
      this.dirty = false;
      this.draft = structuredClone(saved);
      this.render();
      return saved.status === 'published'
        ? 'Změny jsou uložené a vidět na webu.'
        : 'Změny jsou uložené.';
    });
  }

  private deletePhotos(): void {
    const { draft } = this;
    const ids = [...this.selected];
    if (!draft || ids.length === 0) return;
    if (!this.confirm(`Opravdu smazat vybrané fotografie (${ids.length})?`)) return;
    this.run('Mažu fotografie…', async () => {
      const saved = await this.api.deletePhotos(draft.folderKey, ids);
      this.replaceGallery(saved);
      this.selected.clear();
      this.mergePhotos(draft, saved);
      this.render();
      return `Smazáno: ${formatPhotoCount(ids.length)}.`;
    });
  }

  private deleteGallery(): void {
    const { draft } = this;
    if (!draft) return;
    const count = formatPhotoCount(draft.photos.length);
    if (!this.confirm(`Opravdu smazat galerii „${draft.title}“ (${count})?`)) return;
    this.run('Mažu galerii…', async () => {
      await this.api.deleteGallery(draft.folderKey);
      this.galleries = this.galleries.filter(
        (gallery) => gallery.folderKey !== draft.folderKey,
      );
      this.dirty = false;
      this.open(null);
      return `Galerie „${draft.title}“ je smazaná.`;
    });
  }

  /** Převezme přidané a smazané fotografie, rozepsané texty a pořadí nechá být. */
  private mergePhotos(draft: AdminGallery, saved: AdminGallery): AdminPhoto[] {
    const known = new Set(draft.photos.map((photo) => photo.id));
    const existing = new Set(saved.photos.map((photo) => photo.id));
    const added = saved.photos.filter((photo) => !known.has(photo.id));
    draft.photos = [
      ...draft.photos.filter((photo) => existing.has(photo.id)),
      ...structuredClone(added),
    ];
    if (!draft.coverPhotoId || !existing.has(draft.coverPhotoId)) {
      draft.coverPhotoId = saved.coverPhotoId;
    }
    if (saved.photos.length === 0) draft.status = saved.status;
    return added;
  }

  // --- nahrávání ---

  private uploadZone(folderKey: string): HTMLElement {
    const input = element('input', {
      type: 'file',
      multiple: true,
      accept: 'image/jpeg,image/png,image/webp,image/avif',
      dataset: { upload: '' },
      onchange: () => {
        const files = [...(input.files ?? [])];
        input.value = '';
        this.upload(folderKey, files);
      },
    });
    const zone = element(
      'label',
      {
        className: 'admin-upload',
        ondragover: (event) => {
          if (this.dragged) return;
          event.preventDefault();
          zone.classList.add('is-active');
        },
        ondragleave: () => zone.classList.remove('is-active'),
        ondrop: (event) => {
          event.preventDefault();
          zone.classList.remove('is-active');
          this.upload(folderKey, [...(event.dataTransfer?.files ?? [])]);
        },
      },
      element('strong', {}, 'Přidat fotografie'),
      element(
        'span',
        {},
        'Vyberte soubory nebo je sem přetáhněte. Zmenší se automaticky, originály si nechte u sebe.',
      ),
      input,
    );
    return zone;
  }

  private upload(folderKey: string, files: File[]): void {
    if (files.length === 0) return;
    this.run('Připravuji fotografie…', async () => {
      const failures: string[] = [];
      let added = 0;
      // Každá fotografie má dva kroky (zmenšení, odeslání), každý zápis do galerie jeden.
      const steps = files.length * 2 + Math.ceil(files.length / PHOTOS_PER_COMMIT);
      for (let start = 0; start < files.length; start += PHOTOS_PER_COMMIT) {
        const uploaded: UploadedPhoto[] = [];
        const previews: Blob[] = [];
        for (const [offset, file] of files
          .slice(start, start + PHOTOS_PER_COMMIT)
          .entries()) {
          const index = start + offset;
          const step = index * 2 + start / PHOTOS_PER_COMMIT;
          const label = `${index + 1} z ${files.length}: ${file.name}`;
          this.progress(`Zmenšuji ${label}`, step / steps);
          try {
            const image = await this.prepare(file);
            this.progress(`Nahrávám ${label}`, (step + 1) / steps);
            const [full, thumb] = await Promise.all([
              this.api.upload(image.full),
              this.api.upload(image.thumb),
            ]);
            uploaded.push({ name: file.name, full, thumb });
            previews.push(image.thumb);
          } catch (error) {
            if (error instanceof ApiError && error.status === 401) throw error;
            failures.push(`${file.name} (${(error as Error).message})`);
          }
        }
        if (uploaded.length === 0) continue;
        const finished = Math.min(start + PHOTOS_PER_COMMIT, files.length);
        this.progress(
          'Ukládám fotografie do galerie…',
          (finished * 2 + start / PHOTOS_PER_COMMIT) / steps,
        );
        const saved = await this.api.addPhotos(folderKey, uploaded);
        this.replaceGallery(saved);
        if (this.draft?.folderKey === folderKey) {
          const photos = this.mergePhotos(this.draft, saved);
          photos.forEach((photo, index) => {
            if (previews[index]) {
              this.previews.set(photo.id, URL.createObjectURL(previews[index]));
            }
          });
          this.render();
        }
        added += uploaded.length;
        this.watchPending();
      }
      if (failures.length > 0) {
        throw new ApiError(
          `Přidáno: ${formatPhotoCount(added)}. Nepodařilo se nahrát: ${failures.join(', ')}.`,
          0,
        );
      }
      return `Přidáno: ${formatPhotoCount(added)}.`;
    });
  }

  private watchPending(): void {
    const waiting = () =>
      this.galleries.some((gallery) => gallery.photos.some((photo) => !photo.ready));
    if (this.pendingTimer !== undefined || !waiting()) return;
    this.pendingTimer = window.setInterval(() => {
      void this.api.checkPending().then(
        (ids) => {
          this.showReady(new Set(ids));
          if (waiting()) return;
          window.clearInterval(this.pendingTimer);
          this.pendingTimer = undefined;
        },
        // Výpadek jedné kontroly nevadí, další proběhne za chvíli.
        () => undefined,
      );
    }, PENDING_CHECK_MS);
  }

  /** Mění jen dotčené části stránky, aby nepřerušila psaní do formuláře. */
  private showReady(ids: ReadonlySet<string>): void {
    if (ids.size === 0) return;
    for (const gallery of [...this.galleries, ...(this.draft ? [this.draft] : [])]) {
      for (const photo of gallery.photos) if (ids.has(photo.id)) photo.ready = true;
    }
    if (!this.draft) {
      if (!this.busy) this.render();
      return;
    }
    for (const photo of this.draft.photos) {
      if (!ids.has(photo.id)) continue;
      this.content
        .querySelector(`[data-photo="${photo.id}"] .admin-thumb--empty`)
        ?.replaceWith(this.thumbnail(photo, photo.alt || photo.name));
    }
    this.content
      .querySelector('[data-pending-notice]')
      ?.replaceWith(this.pendingNotice(this.draft));
  }
}

export function createAdminApp(
  page: HTMLElement,
  options: AdminAppOptions = {},
): AdminApp {
  return new AdminController(page, options);
}

const page = document.querySelector<HTMLElement>('[data-admin-page]');
if (page) void createAdminApp(page).load();
