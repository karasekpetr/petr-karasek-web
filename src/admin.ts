import { AdminApi, ApiError, type RequestFunction } from './admin-api';
import { confirmDialog } from './admin-dialogs';
import { button, type Child, element, icon, spinner } from './admin-dom';
import { type EditorHost, GalleryEditor } from './admin-editor';
import { chosenHero } from './admin-hero';
import { prepareInBackground } from './admin-image-client';
import type { PreparedImage } from './admin-images';
import { renderOverview } from './admin-overview';
import { TextsEditor } from './admin-texts';
import type { AdminGallery } from './admin-types';
import './admin.css';

export interface AdminAppOptions {
  request?: RequestFunction;
  confirm?: EditorHost['confirm'];
  prepare?: (file: Blob) => Promise<PreparedImage>;
}

export interface AdminApp {
  load(): Promise<void>;
  /** Uloží rozepsané změny a počká na běžící operace; využívají ho testy. */
  whenIdle(): Promise<void>;
}

const PENDING_CHECK_MS = 10_000;
const MESSAGE_MS = 6_000;
/** Obrazovka s texty stránek; klíč galerie dvojtečku obsahovat nemůže. */
const TEXTS = ':texty';
const LOGIN_URL = '/api/auth/login';

const LOGIN_ERRORS: Record<string, string> = {
  nastaveni: 'Přihlášení přes GitHub ještě není nastavené.',
  prihlaseni: 'Přihlášení se nepodařilo dokončit. Zkuste to znovu.',
  pristup: 'Tento účet na GitHubu nemá do administrace přístup.',
};

class AdminController implements AdminApp, EditorHost {
  readonly api: AdminApi;
  readonly confirm: EditorHost['confirm'];
  readonly prepare: (file: Blob) => Promise<PreparedImage>;
  heroPhotoId: string | null = null;
  private readonly status: HTMLElement;
  private readonly content: HTMLElement;
  private readonly account: HTMLElement | null;
  private readonly editors = new Map<string, GalleryEditor>();
  private readonly tasks = new Set<Promise<void>>();
  private galleries: AdminGallery[] = [];
  private current: GalleryEditor | null = null;
  private texts: TextsEditor | null = null;
  private shown: string | null | undefined;
  private queue: Promise<unknown> = Promise.resolve();
  private pendingTimer: number | undefined;
  private messageTimer: number | undefined;

  constructor(page: HTMLElement, options: AdminAppOptions) {
    this.api = new AdminApi(options.request ?? fetch);
    this.confirm = options.confirm ?? confirmDialog;
    this.prepare = options.prepare ?? prepareInBackground;
    this.status = page.querySelector<HTMLElement>('[data-admin-status]')!;
    this.content = page.querySelector<HTMLElement>('[data-admin-content]')!;
    this.account = document.querySelector<HTMLElement>('[data-admin-account]');
    window.addEventListener('beforeunload', (event) => {
      const unsaved = this.screens().some((screen) => screen.unsaved);
      if (unsaved || this.tasks.size > 0) event.preventDefault();
    });
    window.addEventListener('hashchange', () => this.openFromAddress());
    window.addEventListener('keydown', (event) => {
      if (!document.querySelector('dialog[open]')) this.current?.handleKey(event);
    });
    this.acceptDroppedFiles();
  }

  async load(): Promise<void> {
    this.progress('Načítám galerie…');
    try {
      const catalog = await this.api.catalog();
      this.galleries = catalog.galleries;
      this.heroPhotoId = catalog.heroPhotoId;
      this.texts = new TextsEditor(this, catalog.texts);
      this.message('');
      this.renderAccount(catalog.login, catalog.testing);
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

  async whenIdle(): Promise<void> {
    do {
      await this.flushAll();
      await Promise.all(this.tasks);
    } while (this.tasks.size > 0);
  }

  private screens(): Array<GalleryEditor | TextsEditor> {
    return [...this.editors.values(), ...(this.texts ? [this.texts] : [])];
  }

  private async flushAll(): Promise<void> {
    await Promise.all(this.screens().map((screen) => screen.flush()));
  }

  // --- zprávy ---

  message(text: string, role: 'status' | 'alert' = 'status', ...more: Child[]): void {
    window.clearTimeout(this.messageTimer);
    this.status.className = text ? `admin-toast admin-toast--${role}` : '';
    this.status.setAttribute('role', role);
    if (!text) {
      this.status.replaceChildren();
      return;
    }
    this.status.replaceChildren(
      element(
        'p',
        {},
        text,
        ...more.filter((child): child is Node | string => child !== null),
      ),
      button(icon('close'), () => this.message(''), {
        className: 'admin-button admin-button--icon',
        ariaLabel: 'Zavřít zprávu',
      }),
    );
    if (role === 'status') {
      this.messageTimer = window.setTimeout(() => this.message(''), MESSAGE_MS);
    }
  }

  /**
   * Točítko s popisem běžící operace, se známým podílem (0–1) i ukazatel průběhu.
   * Mění se na místě, jinak by se animace s každým krokem trhala.
   */
  progress(text: string, ratio?: number): void {
    window.clearTimeout(this.messageTimer);
    if (!this.status.querySelector('[data-progress-text]')) {
      this.status.className = 'admin-toast admin-toast--progress';
      this.status.setAttribute('role', 'status');
      this.status.replaceChildren(
        spinner(),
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

  reportError(error: unknown): void {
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

  // --- operace ---

  run(action: () => Promise<void>): Promise<void> {
    const task: Promise<void> = action()
      .catch((error: unknown) => this.reportError(error))
      .finally(() => this.tasks.delete(task));
    this.tasks.add(task);
    return task;
  }

  enqueue<T>(action: () => Promise<T>): Promise<T> {
    const turn = this.queue.then(action);
    this.queue = turn.catch(() => undefined);
    return turn;
  }

  find(folderKey: string): AdminGallery | undefined {
    return this.galleries.find((gallery) => gallery.folderKey === folderKey);
  }

  saved(gallery: AdminGallery): void {
    this.galleries = this.galleries.map((candidate) =>
      candidate.folderKey === gallery.folderKey ? gallery : candidate,
    );
    this.forgetDeletedHero();
    this.refreshOverview();
    this.watchPending();
  }

  removed(folderKey: string): void {
    this.galleries = this.galleries.filter((item) => item.folderKey !== folderKey);
    this.forgetDeletedHero();
    this.editors.delete(folderKey);
    if (this.shown === folderKey) this.open(null);
    else this.refreshOverview();
  }

  // --- fotka v záhlaví webu ---

  setHero(photoId: string | null): void {
    const previous = this.heroPhotoId;
    this.showHero(photoId);
    void this.run(async () => {
      try {
        await this.enqueue(() => this.api.saveHero(photoId));
      } catch (error) {
        if (this.heroPhotoId === photoId) this.showHero(previous);
        throw error;
      }
      const chosen = chosenHero(this.galleries, photoId);
      if (!chosen) this.message('V záhlaví webu je zase úvodní fotka první galerie.');
      else if (chosen.onWeb) this.message('Fotka je v záhlaví webu.');
      else {
        this.message(
          chosen.gallery.status === 'published'
            ? 'Fotka se v záhlaví webu objeví, jakmile se nasadí.'
            : 'Fotka se v záhlaví webu objeví, až galerii publikujete.',
        );
      }
    });
  }

  private showHero(photoId: string | null): void {
    this.heroPhotoId = photoId;
    for (const editor of this.editors.values()) editor.refreshHero();
    this.refreshOverview();
  }

  /** Smazáním fotky zruší výběr databáze sama. */
  private forgetDeletedHero(): void {
    if (!chosenHero(this.galleries, this.heroPhotoId)) this.heroPhotoId = null;
  }

  // --- navigace ---

  open(folderKey: string | null): void {
    window.location.hash = folderKey ? `galerie=${encodeURIComponent(folderKey)}` : '';
    this.openFromAddress();
  }

  private openFromAddress(): void {
    const address = new URLSearchParams(window.location.hash.slice(1));
    const key = address.get('galerie');
    const gallery = key ? this.find(key) : undefined;
    const texts = address.has('texty') ? this.texts : null;
    const target = texts ? TEXTS : (gallery?.folderKey ?? null);
    if (this.shown === target) return;
    void this.flushAll();
    this.shown = target;
    this.current = null;
    if (texts) this.content.replaceChildren(texts.root);
    else if (gallery) {
      let editor = this.editors.get(gallery.folderKey);
      if (!editor) {
        editor = new GalleryEditor(this, gallery);
        this.editors.set(gallery.folderKey, editor);
      }
      this.current = editor;
      this.content.replaceChildren(editor.root);
    } else this.renderOverview();
    document.documentElement.scrollTop = 0;
    texts?.scrollTo(address.get('texty'));
  }

  private renderOverview(): void {
    this.content.replaceChildren(
      renderOverview({
        galleries: this.galleries,
        heroPhotoId: this.heroPhotoId,
        onResetHero: () => this.setHero(null),
        text: (key) => this.texts?.text(key) ?? '',
        onTexts: (page) => {
          window.location.hash = `texty=${page}`;
          this.openFromAddress();
        },
        onOpen: (folderKey) => this.open(folderKey),
        onCreate: (title) => this.createGallery(title),
        onOrder: (folderKeys) => this.saveOrder(folderKeys),
      }),
    );
  }

  private refreshOverview(): void {
    // Rozepsaný název ani probíhající přetahování nesmí překreslení přerušit.
    const busy =
      this.content.contains(document.activeElement) ||
      document.documentElement.classList.contains('is-sorting');
    if (this.shown === null && !busy) this.renderOverview();
  }

  private createGallery(title: string): void {
    void this.run(async () => {
      this.progress('Vytvářím galerii…');
      const gallery = await this.enqueue(() => this.api.createGallery(title));
      this.galleries = [...this.galleries, gallery];
      this.open(gallery.folderKey);
      this.message('Galerie je založená. Teď do ní přidejte fotky.');
    });
  }

  private saveOrder(folderKeys: string[]): void {
    const previous = this.galleries;
    this.galleries = folderKeys.map((folderKey) => this.find(folderKey)!);
    void this.run(async () => {
      try {
        await this.enqueue(() => this.api.saveOrder(folderKeys));
        this.message('Pořadí galerií je uložené.');
      } catch (error) {
        this.galleries = previous;
        if (this.shown === null) this.renderOverview();
        throw error;
      }
    });
  }

  // --- přihlášení ---

  private renderAccount(login: string, testing: boolean): void {
    this.account?.replaceChildren(
      ...(testing
        ? [
            element(
              'span',
              {
                className: 'admin-badge admin-badge--testing',
                title: 'Změny se na ostrém webu neprojeví',
              },
              'Testovací web',
            ),
          ]
        : []),
      element('span', { className: 'admin-hint' }, login),
      element('a', { href: '/', className: 'admin-textbutton' }, 'Zpět na web'),
      button('Odhlásit se', () => this.logout(), {
        className: 'admin-textbutton',
        dataset: { logout: '' },
      }),
    );
  }

  private renderLogin(): void {
    const reason = new URLSearchParams(window.location.search).get('chyba') ?? '';
    this.message(LOGIN_ERRORS[reason] ?? '', 'alert');
    this.account?.replaceChildren();
    this.content.replaceChildren(
      element(
        'section',
        { className: 'admin-login' },
        element('h1', {}, 'Správa galerií'),
        element('p', {}, 'Přístup mají jen povolené účty na GitHubu.'),
        element(
          'a',
          { href: LOGIN_URL, className: 'admin-button admin-button--primary' },
          'Přihlásit se přes GitHub',
        ),
      ),
    );
  }

  private logout(): void {
    void this.run(async () => {
      await this.flushAll();
      await this.api.logout();
      window.clearInterval(this.pendingTimer);
      this.editors.clear();
      this.texts = null;
      this.current = null;
      this.shown = undefined;
      this.renderLogin();
    });
  }

  // --- soubory a nasazení ---

  /** Fotky lze pustit kamkoli na stránku; mimo galerii je prohlížeč nesmí otevřít. */
  private acceptDroppedFiles(): void {
    const hasFiles = (event: DragEvent) =>
      event.dataTransfer?.types.includes('Files') ?? false;
    const highlight = (active: boolean) =>
      document.documentElement.classList.toggle('is-dropping', active);
    window.addEventListener('dragover', (event) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      highlight(this.current !== null);
    });
    window.addEventListener('dragleave', (event) => {
      if (!event.relatedTarget) highlight(false);
    });
    window.addEventListener('drop', (event) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      highlight(false);
      this.current?.addFiles([...(event.dataTransfer?.files ?? [])]);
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

  private showReady(ids: ReadonlySet<string>): void {
    if (ids.size === 0) return;
    for (const { photos } of this.galleries) {
      for (const photo of photos) if (ids.has(photo.id)) photo.ready = true;
    }
    for (const editor of this.editors.values()) editor.markReady(ids);
    this.refreshOverview();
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
