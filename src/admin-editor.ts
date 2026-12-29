import { type AdminApi, ApiError, type UploadedPhoto } from './admin-api';
import { openPhotoDetail, openPreview } from './admin-dialogs';
import { button, element, icon, spinner, syncChildren } from './admin-dom';
import type { PreparedImage } from './admin-images';
import { makeSortable } from './admin-sortable';
import type { AdminGallery, AdminPhoto, GalleryStatus } from './admin-types';
import { formatPhotoCount } from './format';

export interface EditorHost {
  readonly api: AdminApi;
  readonly prepare: (file: Blob) => Promise<PreparedImage>;
  /** Fotografie vybraná do záhlaví webu, může být z jiné galerie. */
  readonly heroPhotoId: string | null;
  setHero(photoId: string | null): void;
  confirm(message: string, action: string, cancel?: string): Promise<boolean>;
  message(text: string, role?: 'status' | 'alert'): void;
  progress(text: string, ratio?: number): void;
  reportError(error: unknown): void;
  /** Spustí operaci na pozadí a případnou chybu ukáže. */
  run(action: () => Promise<void>): Promise<void>;
  /** Zápisy jdou po sobě, aby uložení a nahrání nepřepsaly jedno druhé. */
  enqueue<T>(action: () => Promise<T>): Promise<T>;
  /** Naposledy uložená podoba galerie. */
  find(folderKey: string): AdminGallery | undefined;
  saved(gallery: AdminGallery): void;
  removed(folderKey: string): void;
  open(folderKey: string | null): void;
}

interface Tile {
  root: HTMLElement;
  image: HTMLButtonElement;
  star: HTMLButtonElement;
  hero: HTMLButtonElement;
  caption: HTMLInputElement;
}

interface Incoming {
  file: File;
  root: HTMLElement;
  image: HTMLElement;
}

/** Ikona s popiskem; na úzkém displeji se popisek schová. */
const labelled = (name: Parameters<typeof icon>[0], text: string) => [
  icon(name),
  element('span', {}, text),
];

const PHOTOS_PER_COMMIT = 40;
const SAVE_DELAY_MS = 800;
/** Menší fotografie na velkém monitoru nevyplní obrazovku. */
const SMALL_PHOTO_PX = 1200;

/** Obrazovka jedné galerie. Zůstává v paměti i po odchodu, nahrávání tak doběhne. */
export class GalleryEditor {
  readonly root: HTMLElement;
  private readonly draft: AdminGallery;
  private readonly tiles = new Map<string, Tile>();
  private readonly previews = new Map<string, string>();
  private readonly selected = new Set<string>();
  private incoming: Incoming[] = [];
  private uploads: Promise<void> = Promise.resolve();
  private lastSelected: string | null = null;
  private dirty = false;
  private saveTimer: number | undefined;

  private readonly saveState = button(null, () => void this.flush(), {
    className: 'admin-save',
    dataset: { saveState: '' },
  });
  private readonly bar = element('div', { className: 'admin-bar' });
  private readonly selectionBar = element('div', {
    className: 'admin-bar admin-bar--selection',
    dataset: { selectionBar: '' },
  });
  private readonly state = element('div', { className: 'admin-state' });
  private readonly pending = element('p', {
    className: 'admin-pending',
    dataset: { pendingNotice: '' },
  });
  private readonly grid = element('ul', { className: 'admin-photos' });
  private readonly picker = element('input', {
    type: 'file',
    multiple: true,
    accept: 'image/jpeg,image/png,image/webp,image/avif,image/tiff,.tif,.tiff',
    dataset: { upload: '' },
    onchange: () => {
      const files = [...(this.picker.files ?? [])];
      this.picker.value = '';
      this.addFiles(files);
    },
  });
  private readonly addTile = element(
    'li',
    { className: 'admin-add' },
    element(
      'label',
      {},
      icon('plus'),
      element('strong', {}, 'Přidat fotky'),
      element('span', {}, 'nebo je sem přetáhněte'),
      this.picker,
    ),
  );

  constructor(
    private readonly host: EditorHost,
    gallery: AdminGallery,
  ) {
    this.draft = structuredClone(gallery);
    this.root = element(
      'section',
      { className: 'admin-editor' },
      this.bar,
      this.selectionBar,
      this.heading(),
      this.pending,
      this.grid,
      element(
        'p',
        { className: 'admin-tips' },
        'Kliknutím fotku vyberete, se Shiftem celý rozsah. Pořadí změníte přetažením, na telefonu po podržení prstu, z klávesnice Shift + šipkami.',
      ),
    );
    makeSortable(this.grid, {
      items: '[data-photo]',
      group: (item) =>
        this.selected.has(item.dataset.photo!)
          ? [...this.selected].map((id) => this.tiles.get(id)!.root)
          : [item],
      onChange: () => this.takeOrderFromGrid(),
    });
    this.showSaveState('saved');
    this.refresh();
  }

  get unsaved(): boolean {
    return this.dirty;
  }

  // --- části stránky ---

  private heading(): HTMLElement {
    const { draft } = this;
    const title = element('input', {
      className: 'admin-title',
      name: 'title',
      type: 'text',
      value: draft.title,
      maxLength: 120,
      autocomplete: 'off',
      placeholder: 'Název galerie',
      ariaLabel: 'Název galerie',
      oninput: () => {
        draft.title = title.value;
        this.changed();
      },
      onblur: () => {
        if (title.value.trim()) return;
        // Galerie bez názvu existovat nemůže, vrátí se poslední uložený.
        title.value = this.host.find(draft.folderKey)?.title ?? draft.title;
        draft.title = title.value;
        this.changed();
      },
      onkeydown: (event) => {
        if (event.key === 'Enter') title.blur();
      },
    });
    const introduction = element('textarea', {
      className: 'admin-introduction',
      name: 'introduction',
      rows: 2,
      value: draft.introduction,
      maxLength: 2000,
      placeholder: 'Přidejte krátký úvod (nepovinné)',
      ariaLabel: 'Úvod galerie',
      oninput: () => {
        draft.introduction = introduction.value;
        this.changed();
      },
    });
    return element(
      'header',
      { className: 'admin-heading' },
      title,
      introduction,
      this.state,
    );
  }

  private refreshBar(): void {
    const { draft } = this;
    const published = draft.status === 'published';
    const empty = draft.photos.length === 0;
    this.bar.replaceChildren(
      button(labelled('back', 'Galerie'), () => this.host.open(null), {
        className: 'admin-button admin-button--quiet',
        dataset: { back: '' },
      }),
      this.saveState,
      button(labelled('plus', 'Přidat fotky'), () => this.picker.click()),
      button(labelled('eye', 'Náhled'), () => void this.preview(), {
        disabled: empty,
        dataset: { preview: '' },
      }),
      ...(published
        ? []
        : [
            button('Publikovat', () => this.setStatus('published'), {
              className: 'admin-button admin-button--primary',
              disabled: empty,
              title: empty ? 'Nejdřív přidejte fotky' : '',
              dataset: { publish: '' },
            }),
          ]),
    );
    this.state.replaceChildren(
      element(
        'span',
        { className: `admin-badge${published ? ' admin-badge--published' : ''}` },
        published ? 'Na webu' : 'Není na webu',
      ),
      element('span', {}, formatPhotoCount(draft.photos.length)),
      ...(published
        ? [
            element(
              'a',
              {
                href: `/gallery?slug=${encodeURIComponent(draft.folderKey)}`,
                target: '_blank',
              },
              'Otevřít na webu ↗',
            ),
            button('Skrýt z webu', () => this.setStatus('draft'), {
              className: 'admin-textbutton',
              dataset: { unpublish: '' },
            }),
          ]
        : []),
      button('Smazat galerii', () => void this.deleteGallery(), {
        className: 'admin-textbutton admin-textbutton--danger',
        dataset: { deleteGallery: '' },
      }),
    );
  }

  private refreshSelection(): void {
    const count = this.selected.size;
    this.root.classList.toggle('is-selecting', count > 0);
    this.bar.hidden = count > 0;
    this.selectionBar.hidden = count === 0;
    for (const [id, tile] of this.tiles) {
      const selected = this.selected.has(id);
      tile.root.classList.toggle('is-selected', selected);
      tile.image.setAttribute('aria-pressed', String(selected));
    }
    if (count === 0) return;
    const [only] = this.selected;
    this.selectionBar.replaceChildren(
      button(icon('close'), () => this.clearSelection(), {
        className: 'admin-button admin-button--icon',
        ariaLabel: 'Zrušit výběr',
        dataset: { clearSelection: '' },
      }),
      element('strong', {}, element('span', {}, 'Vybráno: '), String(count)),
      button('Vybrat vše', () => this.selectAll(), {
        className: 'admin-textbutton',
        dataset: { selectAll: '' },
      }),
      ...(count === 1
        ? [
            button(
              labelled('star', 'Nastavit jako úvodní'),
              () => this.setCover(only),
              {
                disabled: this.draft.coverPhotoId === only,
                dataset: { setCover: '' },
              },
            ),
            button(
              labelled(
                'hero',
                this.host.heroPhotoId === only
                  ? 'Zrušit ze záhlaví webu'
                  : 'Použít v záhlaví webu',
              ),
              () => this.toggleHero(only),
              { dataset: { setHero: '' } },
            ),
            button(labelled('edit', 'Popis'), () => this.openDetail(only)),
          ]
        : []),
      button(labelled('trash', 'Smazat'), () => void this.deleteSelected(), {
        className: 'admin-button admin-button--danger',
        dataset: { deletePhotos: '' },
      }),
    );
  }

  private refreshGrid(): void {
    const { photos, coverPhotoId } = this.draft;
    const known = new Set(photos.map((photo) => photo.id));
    for (const id of this.tiles.keys()) if (!known.has(id)) this.tiles.delete(id);
    for (const id of this.selected) if (!known.has(id)) this.selected.delete(id);
    const roots = photos.map((photo) => {
      const tile = this.tiles.get(photo.id) ?? this.createTile(photo);
      const isCover = photo.id === coverPhotoId;
      tile.root.classList.toggle('is-cover', isCover);
      tile.star.setAttribute('aria-pressed', String(isCover));
      tile.star.title = isCover ? 'Úvodní fotka galerie' : 'Nastavit jako úvodní';
      const isHero = photo.id === this.host.heroPhotoId;
      tile.root.classList.toggle('is-hero', isHero);
      tile.hero.setAttribute('aria-pressed', String(isHero));
      tile.hero.title = isHero ? 'Zrušit ze záhlaví webu' : 'Použít v záhlaví webu';
      return tile.root;
    });
    this.grid.classList.toggle(
      'is-empty',
      photos.length === 0 && this.incoming.length === 0,
    );
    syncChildren(this.grid, [
      ...roots,
      ...this.incoming.map((item) => item.root),
      this.addTile,
    ]);
    const waiting = photos.filter((photo) => !photo.ready).length;
    this.pending.hidden = waiting === 0;
    this.pending.replaceChildren(
      spinner(),
      `${formatPhotoCount(waiting)} se právě nasazuje na web. Objeví se tam samy, stránku můžete zavřít.`,
    );
  }

  private refresh(): void {
    this.refreshGrid();
    this.refreshSelection();
    this.refreshBar();
  }

  private source(photo: AdminPhoto): string | undefined {
    return this.previews.get(photo.id) ?? (photo.ready ? photo.thumbUrl : undefined);
  }

  private createTile(photo: AdminPhoto): Tile {
    const source = this.source(photo);
    const image = button(
      source
        ? element('img', { src: source, alt: '', loading: 'lazy', draggable: false })
        : element('span', { className: 'admin-tile__waiting' }, 'Nasazuje se na web…'),
      (event) => this.toggle(photo.id, event.shiftKey),
      {
        className: 'admin-tile__image',
        ariaLabel: `Vybrat fotografii ${photo.name}`,
        title: photo.name,
        dataset: { handle: '' },
      },
    );
    const star = button([icon('star'), 'Úvodní'], () => this.setCover(photo.id), {
      className: 'admin-tile__star',
      ariaLabel: `Úvodní fotka: ${photo.name}`,
      dataset: { cover: '' },
    });
    const hero = button([icon('hero'), 'Záhlaví'], () => this.toggleHero(photo.id), {
      className: 'admin-tile__hero',
      ariaLabel: `Fotka v záhlaví webu: ${photo.name}`,
      dataset: { hero: '' },
    });
    const caption = element('input', {
      className: 'admin-tile__caption',
      type: 'text',
      value: photo.caption,
      maxLength: 500,
      autocomplete: 'off',
      placeholder: 'Přidat popisek',
      ariaLabel: `Popisek fotografie ${photo.name}`,
      dataset: { caption: '' },
      oninput: () => {
        photo.caption = caption.value;
        this.changed();
      },
      onkeydown: (event) => {
        if (event.key === 'Enter') caption.blur();
      },
    });
    const root = element(
      'li',
      { className: 'admin-tile', dataset: { photo: photo.id } },
      element(
        'div',
        { className: 'admin-tile__frame' },
        image,
        element(
          'span',
          { className: 'admin-tile__check', ariaHidden: 'true' },
          icon('check'),
        ),
        button(icon('edit'), () => this.openDetail(photo.id), {
          className: 'admin-tile__edit',
          ariaLabel: `Upravit popis fotografie ${photo.name}`,
          title: 'Zvětšit a popsat',
          dataset: { detail: '' },
        }),
        element('div', { className: 'admin-tile__marks' }, star, hero),
      ),
      caption,
    );
    const tile = { root, image, star, hero, caption };
    this.tiles.set(photo.id, tile);
    return tile;
  }

  // --- výběr ---

  private toggle(id: string, range: boolean): void {
    const ids = this.draft.photos.map((photo) => photo.id);
    if (range && this.lastSelected && ids.includes(this.lastSelected)) {
      const [from, to] = [ids.indexOf(this.lastSelected), ids.indexOf(id)].sort(
        (first, second) => first - second,
      );
      for (const one of ids.slice(from, to + 1)) this.selected.add(one);
    } else if (this.selected.has(id)) this.selected.delete(id);
    else this.selected.add(id);
    this.lastSelected = id;
    this.refreshSelection();
  }

  private selectAll(): void {
    for (const photo of this.draft.photos) this.selected.add(photo.id);
    this.refreshSelection();
  }

  private clearSelection(): void {
    this.selected.clear();
    this.refreshSelection();
  }

  handleKey(event: KeyboardEvent): void {
    const typing =
      event.target instanceof Element && event.target.matches('input, textarea');
    if (typing) return;
    if (event.key === 'Escape') this.clearSelection();
    else if (event.key === 'Delete') void this.deleteSelected();
    else if (event.key === 'a' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      this.selectAll();
    }
  }

  // --- úpravy a ukládání ---

  private changed(delay = SAVE_DELAY_MS): void {
    this.dirty = true;
    this.showSaveState('saving');
    window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => void this.flush(), delay);
  }

  private showSaveState(state: 'saving' | 'saved' | 'failed' | 'untitled'): void {
    this.saveState.disabled = state !== 'failed';
    this.saveState.classList.toggle('is-failed', state === 'failed');
    this.saveState.replaceChildren(
      ...{
        saving: [spinner(), 'Ukládám…'],
        saved: [icon('check'), 'Uloženo'],
        failed: ['Neuloženo – zkusit znovu'],
        untitled: ['Zadejte název galerie'],
      }[state],
    );
  }

  /** Hned odešle neuložené změny. */
  flush(): Promise<void> {
    window.clearTimeout(this.saveTimer);
    if (!this.dirty) return Promise.resolve();
    return this.host.run(() =>
      this.host.enqueue(async () => {
        if (!this.dirty) return;
        if (!this.draft.title.trim()) {
          this.showSaveState('untitled');
          return;
        }
        this.dirty = false;
        try {
          this.host.saved(await this.host.api.saveGallery(this.draft));
          if (!this.dirty) this.showSaveState('saved');
        } catch (error) {
          this.dirty = true;
          this.showSaveState('failed');
          throw error;
        }
      }),
    );
  }

  private setCover(id: string): void {
    if (this.draft.coverPhotoId === id) return;
    this.draft.coverPhotoId = id;
    this.changed(0);
    this.refreshGrid();
    this.refreshSelection();
  }

  private toggleHero(id: string): void {
    this.host.setHero(this.host.heroPhotoId === id ? null : id);
  }

  refreshHero(): void {
    this.refreshGrid();
    this.refreshSelection();
  }

  private takeOrderFromGrid(): void {
    const order = [...this.grid.querySelectorAll<HTMLElement>('[data-photo]')].map(
      (tile) => tile.dataset.photo,
    );
    this.draft.photos.sort(
      (first, second) => order.indexOf(first.id) - order.indexOf(second.id),
    );
    this.changed(0);
  }

  private setStatus(status: GalleryStatus): void {
    const previous = this.draft.status;
    void this.host.run(async () => {
      this.draft.status = status;
      this.changed(0);
      this.refreshBar();
      await this.flush();
      if (this.dirty) {
        this.draft.status = previous;
        this.refreshBar();
        return;
      }
      if (status !== 'published') this.host.message('Galerie už na webu není vidět.');
      else if (this.draft.photos.some((photo) => photo.ready)) {
        this.host.message('Galerie je na webu.');
      } else
        this.host.message('Galerie se na webu objeví, jakmile se nasadí její fotky.');
    });
  }

  private openDetail(id: string): void {
    openPhotoDetail({
      photos: this.draft.photos,
      start: id,
      source: (photo) => this.source(photo),
      isCover: (photo) => photo.id === this.draft.coverPhotoId,
      isHero: (photo) => photo.id === this.host.heroPhotoId,
      onEdit: (photo) => {
        this.tiles.get(photo.id)!.caption.value = photo.caption;
        this.changed();
      },
      onCover: (photo) => this.setCover(photo.id),
      onHero: (photo) => this.toggleHero(photo.id),
      onClose: (photo) => this.tiles.get(photo.id)?.image.focus(),
    });
  }

  private async preview(): Promise<void> {
    await this.flush();
    if (this.dirty) return;
    const waiting = this.draft.photos.filter((photo) => !photo.ready).length;
    openPreview(
      `/gallery?slug=${encodeURIComponent(this.draft.folderKey)}&nahled=1`,
      waiting > 0
        ? `Zatím bez fotek, které se teprve nasazují (${waiting}).`
        : this.draft.status === 'published'
          ? ''
          : 'Návštěvníci ji uvidí až po publikování.',
    );
  }

  // --- mazání ---

  private async deleteSelected(): Promise<void> {
    const ids = [...this.selected];
    if (ids.length === 0) return;
    const count = formatPhotoCount(ids.length);
    if (!(await this.host.confirm(`Opravdu smazat: ${count}?`, 'Smazat'))) return;
    const mark = (busy: boolean) =>
      ids.forEach((id) => this.tiles.get(id)?.root.classList.toggle('is-busy', busy));
    await this.host.run(async () => {
      this.clearSelection();
      mark(true);
      this.host.progress(`Mažu: ${count}`);
      try {
        await this.host.enqueue(async () => {
          const saved = await this.host.api.deletePhotos(this.draft.folderKey, ids);
          this.host.saved(saved);
          this.merge(saved);
        });
      } finally {
        mark(false);
      }
      this.host.message(`Smazáno: ${count}.`);
    });
  }

  private async deleteGallery(): Promise<void> {
    const { folderKey, title, photos } = this.draft;
    const question = `Opravdu smazat galerii „${title}“ i s fotkami? (${formatPhotoCount(photos.length)})`;
    if (!(await this.host.confirm(question, 'Smazat galerii'))) return;
    await this.host.run(async () => {
      this.host.progress('Mažu galerii…');
      window.clearTimeout(this.saveTimer);
      await this.host.enqueue(() => this.host.api.deleteGallery(folderKey));
      this.dirty = false;
      this.host.removed(folderKey);
      this.host.message(`Galerie „${title}“ je smazaná.`);
    });
  }

  /** Převezme přidané a smazané fotografie, rozepsané texty a pořadí nechá být. */
  private merge(saved: AdminGallery): AdminPhoto[] {
    const { draft } = this;
    const known = new Set(draft.photos.map((photo) => photo.id));
    const existing = new Set(saved.photos.map((photo) => photo.id));
    const added = structuredClone(saved.photos.filter((photo) => !known.has(photo.id)));
    draft.photos = [
      ...draft.photos.filter((photo) => existing.has(photo.id)),
      ...added,
    ];
    if (!draft.coverPhotoId || !existing.has(draft.coverPhotoId)) {
      draft.coverPhotoId = saved.coverPhotoId;
    }
    if (saved.photos.length === 0) draft.status = saved.status;
    this.refresh();
    return added;
  }

  // --- nahrávání ---

  addFiles(files: File[]): void {
    if (files.length === 0) return;
    void this.host.run(async () => {
      const chosen = await this.withoutRepeated(files);
      const items = chosen.map((file) => this.createIncoming(file));
      this.incoming.push(...items);
      this.refreshGrid();
      const turn = this.uploads.then(() => this.upload(items));
      this.uploads = turn.catch(() => undefined);
      try {
        await turn;
      } finally {
        this.dropIncoming(items);
      }
    });
  }

  private async withoutRepeated(files: File[]): Promise<File[]> {
    const known = new Set([
      ...this.draft.photos.map((photo) => photo.name),
      ...this.incoming.map((item) => item.file.name),
    ]);
    const fresh = files.filter((file) => !known.has(file.name));
    const repeated = files.length - fresh.length;
    if (repeated === 0) return files;
    const again = await this.host.confirm(
      `Fotky se stejným názvem už v galerii jsou (${repeated}). Chcete je nahrát znovu?`,
      'Nahrát znovu',
      'Přeskočit',
    );
    return again ? files : fresh;
  }

  private createIncoming(file: File): Incoming {
    const image = element('div', { className: 'admin-tile__image' }, spinner());
    const root = element(
      'li',
      { className: 'admin-tile is-incoming', dataset: { incoming: file.name } },
      element('div', { className: 'admin-tile__frame' }, image),
      element('span', { className: 'admin-tile__name' }, file.name),
    );
    return { file, root, image };
  }

  private dropIncoming(items: readonly Incoming[]): void {
    this.incoming = this.incoming.filter((item) => !items.includes(item));
    this.refreshGrid();
  }

  private async upload(items: Incoming[]): Promise<void> {
    if (items.length === 0) return;
    const { host } = this;
    const failures: string[] = [];
    const small: string[] = [];
    let added = 0;
    // Každá fotografie má dva kroky (zmenšení, odeslání), každý zápis do galerie jeden.
    const steps = items.length * 2 + Math.ceil(items.length / PHOTOS_PER_COMMIT);
    for (let start = 0; start < items.length; start += PHOTOS_PER_COMMIT) {
      const batch = items.slice(start, start + PHOTOS_PER_COMMIT);
      const uploaded: UploadedPhoto[] = [];
      const previews: string[] = [];
      for (const [offset, item] of batch.entries()) {
        const index = start + offset;
        const step = index * 2 + start / PHOTOS_PER_COMMIT;
        const label = `${index + 1} z ${items.length}: ${item.file.name}`;
        host.progress(`Zmenšuji ${label}`, step / steps);
        try {
          const prepared = await host.prepare(item.file);
          const preview = URL.createObjectURL(prepared.thumb);
          item.image.prepend(element('img', { src: preview, alt: '' }));
          host.progress(`Nahrávám ${label}`, (step + 1) / steps);
          const [full, thumb] = await Promise.all([
            host.api.upload(prepared.full),
            host.api.upload(prepared.thumb),
          ]);
          uploaded.push({ name: item.file.name, full, thumb });
          const { width, height } = prepared.original;
          if (Math.max(width, height) < SMALL_PHOTO_PX) {
            small.push(`${item.file.name} (${width} × ${height})`);
          }
          previews.push(preview);
        } catch (error) {
          if (error instanceof ApiError && error.status === 401) throw error;
          failures.push(`${item.file.name} (${(error as Error).message})`);
          this.dropIncoming([item]);
        }
      }
      if (uploaded.length === 0) continue;
      host.progress(
        'Ukládám fotografie do galerie…',
        ((start + batch.length) * 2 + start / PHOTOS_PER_COMMIT) / steps,
      );
      await host.enqueue(async () => {
        const saved = await host.api.addPhotos(this.draft.folderKey, uploaded);
        const known = new Set(this.draft.photos.map((photo) => photo.id));
        saved.photos
          .filter((photo) => !known.has(photo.id))
          .forEach((photo, index) => this.previews.set(photo.id, previews[index]));
        this.incoming = this.incoming.filter((item) => !batch.includes(item));
        this.merge(saved);
        host.saved(saved);
      });
      added += uploaded.length;
    }
    const notes = [
      failures.length > 0 ? `Nepodařilo se nahrát: ${failures.join(', ')}.` : '',
      small.length > 0
        ? `Nízké rozlišení, na velkém displeji budou malé: ${small.join(', ')}.`
        : '',
    ].filter(Boolean);
    host.message(
      [`Přidáno: ${formatPhotoCount(added)}.`, ...notes].join(' '),
      notes.length > 0 ? 'alert' : 'status',
    );
  }

  /** Fotografie se objevily na webu; mění jen je, aby nepřerušila psaní. */
  markReady(ids: ReadonlySet<string>): void {
    for (const photo of this.draft.photos) {
      if (!ids.has(photo.id) || photo.ready) continue;
      photo.ready = true;
      this.tiles
        .get(photo.id)
        ?.image.querySelector('.admin-tile__waiting')
        ?.replaceWith(
          element('img', { src: photo.thumbUrl, alt: '', draggable: false }),
        );
    }
    this.refreshGrid();
  }
}
