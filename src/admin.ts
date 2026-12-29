import {
  type AdminGallery,
  type AdminPhoto,
  type GalleryStatus,
  parseAdminCatalog,
} from './admin-types';
import './admin.css';

type RequestFunction = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;
type ConfirmFunction = (message: string) => boolean;

interface GalleryDocument {
  title: string;
  introduction: string;
  coverFilename: string | null;
  order: number;
  status: GalleryStatus;
  purgeStaleMetadata: boolean;
  photos: Array<{
    filename: string;
    alt: string;
    caption: string | null;
    order: number;
  }>;
}

class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function apiError(response: Response): Promise<ApiError> {
  let message = 'Server požadavek odmítl.';
  try {
    const body = (await response.json()) as unknown;
    if (
      typeof body === 'object' &&
      body !== null &&
      'error' in body &&
      typeof body.error === 'string'
    ) {
      message = body.error;
    }
  } catch {
    // Tělo chyby nemusí být JSON; uživateli zůstane bezpečná obecná zpráva.
  }
  return new ApiError(message, response.status);
}

function controlId(folderKey: string, field: string, filename = ''): string {
  const suffix = filename ? `-${filename}` : '';
  return `${field}-${folderKey}${suffix}`.replace(/[^a-zA-Z0-9_-]/g, '-');
}

function labeledControl(
  root: Document,
  labelText: string,
  control: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
): HTMLLabelElement {
  const label = root.createElement('label');
  label.className = 'admin-field';
  const text = root.createElement('span');
  text.textContent = labelText;
  label.htmlFor = control.id;
  label.append(text, control);
  return label;
}

function statusLabel(status: GalleryStatus): string {
  if (status === 'published') return 'Publikováno';
  if (status === 'archived') return 'Archivováno';
  return 'Koncept';
}

export interface AdminApp {
  load(): Promise<void>;
  whenIdle(): Promise<void>;
}

class AdminAppController implements AdminApp {
  private galleries: AdminGallery[] = [];
  private pendingAction: Promise<void> = Promise.resolve();
  private busy = false;

  constructor(
    private readonly root: Document,
    private readonly request: RequestFunction,
    private readonly confirmAction: ConfirmFunction,
  ) {}

  async load(): Promise<void> {
    this.setMessage('Načítám katalog galerií…', 'status');
    try {
      const response = await this.request('/api/admin/catalog');
      if (!response.ok) throw await apiError(response);
      this.galleries = parseAdminCatalog(await response.json())
        .sort(
          (left, right) =>
            left.order - right.order || left.folderKey.localeCompare(right.folderKey),
        )
        .map((gallery, order) => ({
          ...gallery,
          order,
          purgeStaleMetadata: false,
          photos: [...gallery.photos].sort(
            (left, right) =>
              left.order - right.order || left.filename.localeCompare(right.filename),
          ),
        }));
      this.render();
      this.setMessage('Katalog galerií byl načten.', 'status');
    } catch (error) {
      const message =
        error instanceof ApiError && (error.status === 401 || error.status === 403)
          ? `Přihlášení správce není platné. ${error.message}`
          : 'Administraci se nepodařilo načíst. Zkontrolujte připojení a zkuste to znovu.';
      this.setMessage(message, 'alert');
    }
  }

  whenIdle(): Promise<void> {
    return this.pendingAction;
  }

  private setMessage(message: string, role: 'status' | 'alert'): void {
    const container = this.root.querySelector<HTMLElement>('[data-admin-status]');
    if (!container) return;
    container.className = `admin-status admin-status--${role}`;
    container.setAttribute('role', role);
    container.textContent = message;
  }

  private render(): void {
    const container = this.root.querySelector<HTMLElement>('[data-admin-catalog]');
    if (!container) return;
    const fragment = this.root.createDocumentFragment();
    this.galleries.forEach((gallery) => {
      fragment.append(this.renderGallery(gallery));
    });
    container.replaceChildren(fragment);
  }

  private renderGallery(gallery: AdminGallery): HTMLElement {
    const article = this.root.createElement('article');
    article.className = 'admin-gallery';
    const form = this.root.createElement('form');
    form.dataset.galleryForm = '';
    form.dataset.folderKey = gallery.folderKey;

    const header = this.root.createElement('header');
    header.className = 'admin-gallery__header';
    const heading = this.root.createElement('h2');
    heading.textContent = gallery.title || 'Galerie bez názvu';
    const folder = this.root.createElement('p');
    folder.append('Klíč složky: ');
    const folderCode = this.root.createElement('code');
    folderCode.textContent = gallery.folderKey;
    folder.append(folderCode);
    const state = this.root.createElement('span');
    state.className = `admin-badge admin-badge--${gallery.status}`;
    state.textContent = statusLabel(gallery.status);
    header.append(heading, folder, state);

    const galleryOrdering = this.root.createElement('div');
    galleryOrdering.className = 'admin-ordering';
    galleryOrdering.setAttribute('aria-label', `Pořadí galerie ${gallery.folderKey}`);
    const orderableGalleries = this.galleries.filter(
      (candidate) => !candidate.folderMissing,
    );
    const orderableIndex = orderableGalleries.indexOf(gallery);
    galleryOrdering.append(
      this.moveButton(
        'Galerii nahoru',
        'up',
        gallery.folderMissing || orderableIndex === 0,
        () => this.moveGallery(gallery.folderKey, -1),
      ),
      this.moveButton(
        'Galerii dolů',
        'down',
        gallery.folderMissing || orderableIndex === orderableGalleries.length - 1,
        () => this.moveGallery(gallery.folderKey, 1),
      ),
    );

    form.append(header, galleryOrdering);
    if (gallery.warnings.length > 0) {
      const warnings = this.root.createElement('div');
      warnings.className = 'admin-warnings';
      warnings.dataset.galleryWarnings = '';
      const title = this.root.createElement('strong');
      title.textContent = 'Upozornění';
      const list = this.root.createElement('ul');
      gallery.warnings.forEach((warning) => {
        const item = this.root.createElement('li');
        item.textContent = warning;
        list.append(item);
      });
      warnings.append(title, list);
      form.append(warnings);
    }

    const details = this.root.createElement('fieldset');
    const detailsLegend = this.root.createElement('legend');
    detailsLegend.textContent = 'Metadata galerie';
    details.append(detailsLegend);
    const title = this.root.createElement('input');
    title.id = controlId(gallery.folderKey, 'title');
    title.name = 'title';
    title.type = 'text';
    title.value = gallery.title;
    title.autocomplete = 'off';
    const introduction = this.root.createElement('textarea');
    introduction.id = controlId(gallery.folderKey, 'introduction');
    introduction.name = 'introduction';
    introduction.rows = 4;
    introduction.value = gallery.introduction;
    const status = this.root.createElement('select');
    status.id = controlId(gallery.folderKey, 'status');
    status.name = 'status';
    (['draft', 'published', 'archived'] as const).forEach((value) => {
      const option = this.root.createElement('option');
      option.value = value;
      option.textContent = statusLabel(value);
      option.selected = gallery.status === value;
      status.append(option);
    });
    status.addEventListener('change', () => {
      const next = status.value as GalleryStatus;
      if (
        next === 'archived' &&
        gallery.status !== 'archived' &&
        !this.confirmAction(
          `Opravdu chcete archivovat galerii „${gallery.title || gallery.folderKey}“?`,
        )
      ) {
        status.value = gallery.status;
        return;
      }
      gallery.status = next;
    });
    details.append(
      labeledControl(this.root, 'Český název', title),
      labeledControl(this.root, 'Úvod galerie', introduction),
      labeledControl(this.root, 'Stav galerie', status),
    );
    form.append(details, this.renderCover(gallery), this.renderPhotos(gallery));
    const stalePurge = this.renderStalePurge(gallery);
    if (stalePurge) form.append(stalePurge);

    const save = this.root.createElement('button');
    save.className = 'admin-save';
    save.type = 'submit';
    save.textContent = 'Uložit galerii';
    save.disabled = gallery.folderMissing || this.busy;
    form.append(save);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (this.busy) return;
      this.syncAllForms();
      if (
        gallery.purgeStaleMetadata &&
        !this.confirmAction(
          `Opravdu chcete trvale odstranit zastaralá metadata chybějících souborů v galerii „${gallery.title || gallery.folderKey}“?`,
        )
      ) {
        gallery.purgeStaleMetadata = false;
        const purge = form.querySelector<HTMLInputElement>(
          '[name="purgeStaleMetadata"]',
        );
        if (purge) purge.checked = false;
        this.setMessage('Odstranění zastaralých metadat bylo zrušeno.', 'status');
        return;
      }
      this.busy = true;
      this.render();
      this.pendingAction = this.persistGallery(gallery);
    });
    article.append(form);
    return article;
  }

  private renderCover(gallery: AdminGallery): HTMLFieldSetElement {
    const fieldset = this.root.createElement('fieldset');
    fieldset.className = 'admin-cover';
    const legend = this.root.createElement('legend');
    legend.textContent = 'Náhled galerie';
    fieldset.append(legend);
    const photos = gallery.photos.filter((photo) => !photo.missing);
    if (photos.length === 0) {
      const empty = this.root.createElement('p');
      empty.textContent = 'Ve složce nebyla nalezena žádná podporovaná fotografie.';
      fieldset.append(empty);
      return fieldset;
    }
    photos.forEach((photo) => {
      const label = this.root.createElement('label');
      label.className = 'admin-cover__option';
      const radio = this.root.createElement('input');
      radio.type = 'radio';
      radio.name = 'coverFilename';
      radio.value = photo.filename;
      radio.checked = gallery.coverFilename === photo.filename;
      const text = this.root.createElement('span');
      text.textContent = photo.filename;
      label.append(radio, text);
      fieldset.append(label);
    });
    return fieldset;
  }

  private renderPhotos(gallery: AdminGallery): HTMLFieldSetElement {
    const fieldset = this.root.createElement('fieldset');
    fieldset.className = 'admin-photos';
    const legend = this.root.createElement('legend');
    legend.textContent = 'Fotografie';
    fieldset.append(legend);
    const detected = gallery.photos.filter((photo) => !photo.missing);
    detected.forEach((photo, index) => {
      fieldset.append(this.renderPhoto(gallery, photo, index, detected.length));
    });
    gallery.photos
      .filter((photo) => photo.missing)
      .forEach((photo) => fieldset.append(this.renderMissingPhoto(photo)));
    return fieldset;
  }

  private renderPhoto(
    gallery: AdminGallery,
    photo: AdminPhoto,
    index: number,
    count: number,
  ): HTMLElement {
    const article = this.root.createElement('article');
    article.className = 'admin-photo';
    article.dataset.photoFilename = photo.filename;
    if (photo.url) {
      const image = this.root.createElement('img');
      image.src = photo.url;
      image.alt = photo.alt || `Náhled fotografie ${photo.filename}`;
      image.loading = 'lazy';
      article.append(image);
    }
    const filename = this.root.createElement('code');
    filename.textContent = photo.filename;
    const alt = this.root.createElement('input');
    alt.id = controlId(gallery.folderKey, 'alt', photo.filename);
    alt.type = 'text';
    alt.dataset.photoAlt = photo.filename;
    alt.value = photo.alt;
    const caption = this.root.createElement('textarea');
    caption.id = controlId(gallery.folderKey, 'caption', photo.filename);
    caption.rows = 2;
    caption.dataset.photoCaption = photo.filename;
    caption.value = photo.caption ?? '';
    const ordering = this.root.createElement('div');
    ordering.className = 'admin-ordering';
    ordering.append(
      this.moveButton('Fotografii nahoru', 'up', index === 0, () =>
        this.movePhoto(gallery, photo.filename, -1),
      ),
      this.moveButton('Fotografii dolů', 'down', index === count - 1, () =>
        this.movePhoto(gallery, photo.filename, 1),
      ),
    );
    article.append(
      filename,
      labeledControl(this.root, 'Alternativní text', alt),
      labeledControl(this.root, 'Volitelný popisek', caption),
      ordering,
    );
    return article;
  }

  private renderMissingPhoto(photo: AdminPhoto): HTMLElement {
    const item = this.root.createElement('article');
    item.className = 'admin-photo admin-photo--missing';
    item.dataset.photoFilename = photo.filename;
    const filename = this.root.createElement('code');
    filename.textContent = photo.filename;
    const warning = this.root.createElement('p');
    warning.textContent =
      'Soubor chybí; běžné uložení tato zastaralá metadata zachová.';
    item.append(filename, warning);
    return item;
  }

  private renderStalePurge(gallery: AdminGallery): HTMLElement | null {
    if (!gallery.photos.some((photo) => photo.missing)) return null;
    const container = this.root.createElement('div');
    container.className = 'admin-stale-purge';
    const label = this.root.createElement('label');
    const checkbox = this.root.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.name = 'purgeStaleMetadata';
    checkbox.checked = gallery.purgeStaleMetadata === true;
    const text = this.root.createElement('span');
    text.textContent =
      'Trvale odstranit zastaralá metadata chybějících souborů při tomto uložení';
    label.append(checkbox, text);
    container.append(label);
    return container;
  }

  private moveButton(
    label: string,
    direction: 'up' | 'down',
    disabled: boolean,
    action: () => void,
  ): HTMLButtonElement {
    const button = this.root.createElement('button');
    button.type = 'button';
    button.dataset[label.startsWith('Galerii') ? 'moveGallery' : 'movePhoto'] =
      direction;
    button.textContent = direction === 'up' ? '↑' : '↓';
    button.setAttribute('aria-label', label);
    button.disabled = disabled || this.busy;
    button.addEventListener('click', action);
    return button;
  }

  private syncGalleryFromForm(form: HTMLFormElement, gallery: AdminGallery): void {
    gallery.title = form.querySelector<HTMLInputElement>('[name="title"]')?.value ?? '';
    gallery.introduction =
      form.querySelector<HTMLTextAreaElement>('[name="introduction"]')?.value ?? '';
    gallery.status =
      (form.querySelector<HTMLSelectElement>('[name="status"]')
        ?.value as GalleryStatus) ?? 'draft';
    gallery.coverFilename =
      form.querySelector<HTMLInputElement>('[name="coverFilename"]:checked')?.value ??
      null;
    gallery.purgeStaleMetadata =
      form.querySelector<HTMLInputElement>('[name="purgeStaleMetadata"]')?.checked ??
      false;
    gallery.photos.forEach((photo) => {
      if (photo.missing) return;
      const escaped = CSS.escape(photo.filename);
      photo.alt =
        form.querySelector<HTMLInputElement>(`[data-photo-alt="${escaped}"]`)?.value ??
        '';
      const caption =
        form.querySelector<HTMLTextAreaElement>(`[data-photo-caption="${escaped}"]`)
          ?.value ?? '';
      photo.caption = caption.trim() ? caption : null;
    });
  }

  private syncAllForms(): void {
    this.galleries.forEach((gallery) => {
      const form = this.root.querySelector<HTMLFormElement>(
        `[data-gallery-form][data-folder-key="${CSS.escape(gallery.folderKey)}"]`,
      );
      if (form) this.syncGalleryFromForm(form, gallery);
    });
  }

  private movePhoto(gallery: AdminGallery, filename: string, delta: number): void {
    if (this.busy) return;
    this.syncAllForms();
    const detected = gallery.photos.filter((photo) => !photo.missing);
    const missing = gallery.photos.filter((photo) => photo.missing);
    const index = detected.findIndex((photo) => photo.filename === filename);
    const destination = index + delta;
    if (index < 0 || destination < 0 || destination >= detected.length) return;
    [detected[index], detected[destination]] = [detected[destination], detected[index]];
    detected.forEach((photo, order) => (photo.order = order));
    gallery.photos = [...detected, ...missing];
    this.render();
    this.focusOrderingControl(
      gallery.folderKey,
      'photo',
      delta < 0 ? 'up' : 'down',
      filename,
    );
  }

  private moveGallery(folderKey: string, delta: number): void {
    if (this.busy) return;
    this.syncAllForms();
    const previousFolderKeys = this.galleries.map((gallery) => gallery.folderKey);
    const orderableGalleries = this.galleries.filter(
      (gallery) => !gallery.folderMissing,
    );
    const index = orderableGalleries.findIndex(
      (gallery) => gallery.folderKey === folderKey,
    );
    const destination = index + delta;
    if (index < 0 || destination < 0 || destination >= orderableGalleries.length)
      return;
    const currentPosition = this.galleries.indexOf(orderableGalleries[index]);
    const destinationPosition = this.galleries.indexOf(orderableGalleries[destination]);
    [this.galleries[currentPosition], this.galleries[destinationPosition]] = [
      this.galleries[destinationPosition],
      this.galleries[currentPosition],
    ];
    this.galleries
      .filter((gallery) => !gallery.folderMissing)
      .forEach((gallery, order) => (gallery.order = order));
    const folderKeys = this.galleries
      .filter((gallery) => !gallery.folderMissing)
      .map((gallery) => gallery.folderKey);
    this.busy = true;
    this.render();
    this.pendingAction = this.persistGalleryOrder(
      folderKey,
      delta < 0 ? 'up' : 'down',
      previousFolderKeys,
      folderKeys,
    );
  }

  private focusOrderingControl(
    folderKey: string,
    kind: 'gallery' | 'photo',
    preferredDirection: 'up' | 'down',
    filename?: string,
  ): void {
    const formSelector = `[data-gallery-form][data-folder-key="${CSS.escape(folderKey)}"]`;
    const itemSelector = filename
      ? ` [data-photo-filename="${CSS.escape(filename)}"]`
      : '';
    const preferred = this.root.querySelector<HTMLButtonElement>(
      `${formSelector}${itemSelector} [data-move-${kind}="${preferredDirection}"]:not(:disabled)`,
    );
    const fallback = this.root.querySelector<HTMLButtonElement>(
      `${formSelector}${itemSelector} [data-move-${kind}]:not(:disabled)`,
    );
    (preferred ?? fallback)?.focus();
  }

  private restoreGalleryOrder(folderKeys: string[]): void {
    const galleryByKey = new Map(
      this.galleries.map((gallery) => [gallery.folderKey, gallery]),
    );
    this.galleries = folderKeys.flatMap((folderKey) => {
      const gallery = galleryByKey.get(folderKey);
      return gallery ? [gallery] : [];
    });
    this.galleries
      .filter((gallery) => !gallery.folderMissing)
      .forEach((gallery, order) => (gallery.order = order));
  }

  private async persistGallery(gallery: AdminGallery): Promise<void> {
    await this.saveGallery(gallery);
    this.syncAllForms();
    this.busy = false;
    this.render();
  }

  private async persistGalleryOrder(
    folderKey: string,
    direction: 'up' | 'down',
    previousFolderKeys: string[],
    folderKeys: string[],
  ): Promise<void> {
    const saved = await this.saveGalleryOrder(folderKeys);
    this.syncAllForms();
    if (!saved) this.restoreGalleryOrder(previousFolderKeys);
    this.busy = false;
    this.render();
    this.focusOrderingControl(folderKey, 'gallery', direction);
  }

  private galleryDocument(gallery: AdminGallery): GalleryDocument {
    const photos = gallery.photos.filter((photo) => !photo.missing);
    return {
      title: gallery.title,
      introduction: gallery.introduction,
      coverFilename: gallery.coverFilename,
      order: gallery.order,
      status: gallery.status,
      purgeStaleMetadata: gallery.purgeStaleMetadata === true,
      photos: photos.map((photo, order) => ({
        filename: photo.filename,
        alt: photo.alt,
        caption: photo.caption,
        order,
      })),
    };
  }

  private validate(document: GalleryDocument, folderMissing: boolean): string | null {
    if (folderMissing) return 'Galerii nelze uložit, protože její složka chybí.';
    if (document.status !== 'published') return null;
    if (!document.title.trim()) return 'Publikovaná galerie musí mít český název.';
    if (!document.introduction.trim()) return 'Publikovaná galerie musí mít úvod.';
    if (document.coverFilename === null) {
      return 'Publikovaná galerie musí mít vybraný náhled.';
    }
    if (document.photos.length === 0) {
      return 'Publikovaná galerie musí obsahovat alespoň jednu fotografii.';
    }
    if (document.photos.some((photo) => !photo.alt.trim())) {
      return 'Každá publikovaná fotografie musí mít alternativní text.';
    }
    return null;
  }

  private async saveGallery(gallery: AdminGallery): Promise<void> {
    const body = this.galleryDocument(gallery);
    const validation = this.validate(body, gallery.folderMissing);
    if (validation) {
      this.setMessage(validation, 'alert');
      return;
    }
    this.setMessage(
      `Ukládám galerii „${gallery.title || gallery.folderKey}“…`,
      'status',
    );
    try {
      const response = await this.request(
        `/api/admin/galleries/${encodeURIComponent(gallery.folderKey)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
      );
      if (!response.ok) throw await apiError(response);
      gallery.configured = true;
      this.setMessage(
        `Galerie „${gallery.title || gallery.folderKey}“ byla uložena.`,
        'status',
      );
    } catch (error) {
      const detail =
        error instanceof ApiError ? error.message : 'Zkontrolujte připojení.';
      this.setMessage(`Uložení se nezdařilo: ${detail}`, 'alert');
    }
  }

  private async saveGalleryOrder(folderKeys: string[]): Promise<boolean> {
    this.setMessage('Ukládám pořadí galerií…', 'status');
    try {
      const response = await this.request('/api/admin/galleries/order', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folderKeys }),
      });
      if (!response.ok) throw await apiError(response);
      this.setMessage('Pořadí galerií bylo uloženo.', 'status');
      return true;
    } catch (error) {
      const detail =
        error instanceof ApiError ? error.message : 'Zkontrolujte připojení.';
      this.setMessage(`Pořadí se nepodařilo uložit: ${detail}`, 'alert');
      return false;
    }
  }
}

export function createAdminApp(
  root: Document,
  // Nativní fetch nesmí být volán jako metoda jiného objektu (Illegal invocation).
  request: RequestFunction = (input, init) => fetch(input, init),
  confirmArchive: ConfirmFunction = (message) => window.confirm(message),
): AdminApp {
  return new AdminAppController(root, request, confirmArchive);
}

if (document.querySelector('[data-admin-page]')) {
  const app = createAdminApp(document);
  void app.load();
}
