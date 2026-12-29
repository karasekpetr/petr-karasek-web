import type { D1Database } from './d1';
import { ApiError } from './errors';
import {
  createFolderKey,
  type GalleryDocument,
  type GalleryStatus,
  type UploadedPhoto,
} from './gallery-domain';
import { isSiteTextKey, type SiteTexts, textRule } from './site-texts';

interface GalleryRow {
  folder_key: string;
  title: string;
  introduction: string;
  cover_photo_id: string | null;
  sort_order: number;
  status: GalleryStatus;
}

interface PhotoRow {
  id: string;
  folder_key: string;
  original_name: string;
  file_path: string;
  width: number;
  height: number;
  thumb_path: string;
  thumb_width: number;
  thumb_height: number;
  alt_text: string;
  caption: string;
  ready: number;
}

export interface PublicPhoto {
  id: string;
  url: string;
  width: number;
  height: number;
  thumbUrl: string;
  alt: string;
  caption?: string;
}

export interface PublicGallery {
  folderKey: string;
  title: string;
  introduction: string;
  cover: PublicPhoto;
  photos: PublicPhoto[];
}

export interface PublicCatalog {
  galleries: PublicGallery[];
  /** Fotografie v záhlaví úvodní stránky. */
  hero: PublicPhoto | null;
}

export interface AdminPhoto {
  id: string;
  name: string;
  thumbUrl: string;
  width: number;
  height: number;
  alt: string;
  caption: string;
  ready: boolean;
}

export interface AdminGallery {
  folderKey: string;
  title: string;
  introduction: string;
  status: GalleryStatus;
  coverPhotoId: string | null;
  photos: AdminPhoto[];
}

/** Fotografie s cestami v repozitáři, připravená k zápisu do databáze. */
export interface NewPhoto {
  id: string;
  name: string;
  filePath: string;
  width: number;
  height: number;
  thumbPath: string;
  thumbWidth: number;
  thumbHeight: number;
}

const GALLERY_COLUMNS =
  'folder_key, title, introduction, cover_photo_id, sort_order, status';
const PHOTO_COLUMNS = `id, folder_key, original_name, file_path, width, height,
  thumb_path, thumb_width, thumb_height, alt_text, caption, ready`;

export function describeNewPhotos(
  folder: string,
  photos: readonly UploadedPhoto[],
  createId: () => string,
): NewPhoto[] {
  return photos.map((photo) => {
    const id = createId();
    const extension = (mimeType: string) =>
      mimeType === 'image/webp' ? 'webp' : 'jpg';
    return {
      id,
      name: photo.name,
      filePath: `${folder}/${id}.${extension(photo.full.mimeType)}`,
      width: photo.full.width,
      height: photo.full.height,
      thumbPath: `${folder}/${id}-nahled.${extension(photo.thumb.mimeType)}`,
      thumbWidth: photo.thumb.width,
      thumbHeight: photo.thumb.height,
    };
  });
}

export class GalleryRepository {
  constructor(
    private readonly database: D1Database,
    private readonly photosBaseUrl: string,
  ) {}

  private url(path: string): string {
    return `${this.photosBaseUrl}/${path}`;
  }

  private async galleryRows(where = '', ...values: unknown[]): Promise<GalleryRow[]> {
    const result = await this.database
      .prepare(
        `SELECT ${GALLERY_COLUMNS} FROM galleries ${where} ORDER BY sort_order, folder_key`,
      )
      .bind(...values)
      .all<GalleryRow>();
    return result.results;
  }

  private async photoRows(where = '', ...values: unknown[]): Promise<PhotoRow[]> {
    const result = await this.database
      .prepare(
        `SELECT ${PHOTO_COLUMNS} FROM photos ${where} ORDER BY folder_key, sort_order, id`,
      )
      .bind(...values)
      .all<PhotoRow>();
    return result.results;
  }

  private publicGallery(row: GalleryRow, rows: PhotoRow[]): PublicGallery | null {
    const photos = rows.map((photo, index): PublicPhoto => ({
      id: photo.id,
      url: this.url(photo.file_path),
      width: photo.width,
      height: photo.height,
      thumbUrl: this.url(photo.thumb_path),
      alt: photo.alt_text || photo.caption || `${row.title} – fotografie ${index + 1}`,
      ...(photo.caption ? { caption: photo.caption } : {}),
    }));
    if (photos.length === 0) return null;
    return {
      folderKey: row.folder_key,
      title: row.title,
      introduction: row.introduction,
      cover: photos.find((photo) => photo.id === row.cover_photo_id) ?? photos[0],
      photos,
    };
  }

  async getPublicCatalog(): Promise<PublicCatalog> {
    const [rows, photos, heroPhotoId] = await Promise.all([
      this.galleryRows("WHERE status = 'published'"),
      this.photoRows(
        `WHERE ready = 1 AND folder_key IN
          (SELECT folder_key FROM galleries WHERE status = 'published')`,
      ),
      this.getHeroPhotoId(),
    ]);
    const galleries = rows.flatMap((gallery) => {
      const result = this.publicGallery(
        gallery,
        photos.filter((photo) => photo.folder_key === gallery.folder_key),
      );
      return result ? [result] : [];
    });
    // Vybraná fotografie může být ve skryté galerii nebo se teprve nasazovat.
    const chosen = galleries
      .flatMap((gallery) => gallery.photos)
      .find((photo) => photo.id === heroPhotoId);
    return { galleries, hero: chosen ?? galleries[0]?.cover ?? null };
  }

  async getHeroPhotoId(): Promise<string | null> {
    const settings = await this.database
      .prepare('SELECT hero_photo_id FROM site_settings')
      .first<{ hero_photo_id: string | null }>();
    return settings?.hero_photo_id ?? null;
  }

  async updateHeroPhoto(photoId: string | null): Promise<void> {
    if (
      photoId !== null &&
      (await this.photoRows('WHERE id = ?', photoId)).length === 0
    ) {
      throw new ApiError(404, 'Fotografie nebyla nalezena. Obnovte stránku.');
    }
    await this.database
      .prepare('UPDATE site_settings SET hero_photo_id = ?')
      .bind(photoId)
      .run();
  }

  async getSiteTexts(): Promise<SiteTexts> {
    const { results } = await this.database
      .prepare('SELECT text_key, value FROM site_texts')
      .all<{ text_key: string; value: string }>();
    return Object.fromEntries(
      results
        .filter((row) => isSiteTextKey(row.text_key))
        .map((row) => [row.text_key, row.value]),
    );
  }

  /** Prázdný nebo původní text se neukládá, stránka pak ukazuje své vlastní znění. */
  async saveSiteTexts(texts: SiteTexts): Promise<void> {
    const statements = Object.entries(texts).map(([key, value]) =>
      isSiteTextKey(key) && value && value !== textRule(key).original
        ? this.database
            .prepare(
              `INSERT INTO site_texts (text_key, value) VALUES (?, ?)
               ON CONFLICT (text_key) DO UPDATE SET value = excluded.value`,
            )
            .bind(key, value)
        : this.database.prepare('DELETE FROM site_texts WHERE text_key = ?').bind(key),
    );
    if (statements.length > 0) await this.database.batch(statements);
  }

  getPublicGallery(folderKey: string): Promise<PublicGallery | null> {
    return this.findGallery("WHERE status = 'published' AND folder_key = ?", folderKey);
  }

  /** Podoba na webu bez ohledu na stav; jen pro přihlášeného správce. */
  getPreviewGallery(folderKey: string): Promise<PublicGallery | null> {
    return this.findGallery('WHERE folder_key = ?', folderKey);
  }

  private async findGallery(
    where: string,
    folderKey: string,
  ): Promise<PublicGallery | null> {
    const [galleries, photos] = await Promise.all([
      this.galleryRows(where, folderKey),
      this.photoRows('WHERE ready = 1 AND folder_key = ?', folderKey),
    ]);
    return galleries[0] ? this.publicGallery(galleries[0], photos) : null;
  }

  private adminGallery(row: GalleryRow, photos: PhotoRow[]): AdminGallery {
    return {
      folderKey: row.folder_key,
      title: row.title,
      introduction: row.introduction,
      status: row.status,
      coverPhotoId: row.cover_photo_id,
      photos: photos.map((photo) => ({
        id: photo.id,
        name: photo.original_name,
        thumbUrl: this.url(photo.thumb_path),
        width: photo.width,
        height: photo.height,
        alt: photo.alt_text,
        caption: photo.caption,
        ready: photo.ready === 1,
      })),
    };
  }

  async getAdminCatalog(): Promise<AdminGallery[]> {
    const [galleries, photos] = await Promise.all([
      this.galleryRows(),
      this.photoRows(),
    ]);
    return galleries.map((gallery) =>
      this.adminGallery(
        gallery,
        photos.filter((photo) => photo.folder_key === gallery.folder_key),
      ),
    );
  }

  async getAdminGallery(folderKey: string): Promise<AdminGallery> {
    const [galleries, photos] = await Promise.all([
      this.galleryRows('WHERE folder_key = ?', folderKey),
      this.photoRows('WHERE folder_key = ?', folderKey),
    ]);
    if (!galleries[0]) throw new ApiError(404, 'Galerie nebyla nalezena.');
    return this.adminGallery(galleries[0], photos);
  }

  async createGallery(title: string): Promise<AdminGallery> {
    const galleries = await this.galleryRows();
    const folderKey = createFolderKey(
      title,
      new Set(galleries.map((gallery) => gallery.folder_key)),
    );
    const sortOrder =
      Math.max(-1, ...galleries.map((gallery) => gallery.sort_order)) + 1;
    await this.database
      .prepare(
        `INSERT INTO galleries (folder_key, title, introduction, sort_order, status)
         VALUES (?, ?, '', ?, 'draft')`,
      )
      .bind(folderKey, title, sortOrder)
      .run();
    return this.getAdminGallery(folderKey);
  }

  async updateGallery(
    folderKey: string,
    document: GalleryDocument,
  ): Promise<AdminGallery> {
    const current = await this.getAdminGallery(folderKey);
    const currentIds = new Set(current.photos.map((photo) => photo.id));
    if (
      currentIds.size !== document.photos.length ||
      document.photos.some((photo) => !currentIds.has(photo.id))
    ) {
      throw new ApiError(
        409,
        'Fotografie v galerii se mezitím změnily. Obnovte stránku a úpravy zopakujte.',
      );
    }
    // Fotografie jdou jedním dotazem: D1 zdarma povolí jen 50 dotazů na požadavek.
    await this.database.batch([
      this.database
        .prepare(
          `UPDATE galleries
           SET title = ?, introduction = ?, status = ?, cover_photo_id = ?
           WHERE folder_key = ?`,
        )
        .bind(
          document.title,
          document.introduction,
          document.status,
          document.coverPhotoId,
          folderKey,
        ),
      this.database
        .prepare(
          `UPDATE photos
           SET alt_text = changes.alt, caption = changes.caption,
             sort_order = changes.sort_order
           FROM (
             SELECT value ->> 'id' AS id, value ->> 'alt' AS alt,
               value ->> 'caption' AS caption, key AS sort_order
             FROM json_each(?)
           ) AS changes
           WHERE photos.id = changes.id AND photos.folder_key = ?`,
        )
        .bind(JSON.stringify(document.photos), folderKey),
    ]);
    return this.getAdminGallery(folderKey);
  }

  async updateGalleryOrder(folderKeys: readonly string[]): Promise<void> {
    const existing = new Set((await this.galleryRows()).map((row) => row.folder_key));
    if (
      existing.size !== folderKeys.length ||
      folderKeys.some((folderKey) => !existing.has(folderKey))
    ) {
      throw new ApiError(
        409,
        'Seznam galerií se mezitím změnil. Obnovte stránku a zkuste to znovu.',
      );
    }
    await this.database
      .prepare(
        `UPDATE galleries SET sort_order = positions.key
         FROM (SELECT key, value FROM json_each(?)) AS positions
         WHERE galleries.folder_key = positions.value`,
      )
      .bind(JSON.stringify(folderKeys))
      .run();
  }

  async addPhotos(
    folderKey: string,
    photos: readonly NewPhoto[],
  ): Promise<AdminGallery> {
    await this.database.batch([
      this.database
        .prepare(
          `INSERT INTO photos (
             id, folder_key, original_name, file_path, width, height,
             thumb_path, thumb_width, thumb_height, sort_order
           )
           SELECT value ->> 'id', ?1, value ->> 'name', value ->> 'filePath',
             value ->> 'width', value ->> 'height', value ->> 'thumbPath',
             value ->> 'thumbWidth', value ->> 'thumbHeight',
             key + (SELECT COALESCE(MAX(sort_order) + 1, 0) FROM photos WHERE folder_key = ?1)
           FROM json_each(?2)`,
        )
        .bind(folderKey, JSON.stringify(photos)),
      this.database
        .prepare(
          `UPDATE galleries SET cover_photo_id = ?
           WHERE folder_key = ? AND cover_photo_id IS NULL`,
        )
        .bind(photos[0].id, folderKey),
    ]);
    return this.getAdminGallery(folderKey);
  }

  /** Cesty souborů vybraných fotografií, nebo celé galerie. */
  async photoFiles(folderKey: string, ids?: readonly string[]): Promise<string[]> {
    const wanted = ids && new Set(ids);
    const rows = await this.photoRows('WHERE folder_key = ?', folderKey);
    return rows
      .filter((photo) => !wanted || wanted.has(photo.id))
      .flatMap((photo) => [photo.file_path, photo.thumb_path]);
  }

  async deletePhotos(folderKey: string, ids: readonly string[]): Promise<AdminGallery> {
    await this.database.batch([
      this.database
        .prepare(
          `DELETE FROM photos
           WHERE folder_key = ? AND id IN (SELECT value FROM json_each(?))`,
        )
        .bind(folderKey, JSON.stringify(ids)),
      this.database
        .prepare(
          `UPDATE galleries
           SET cover_photo_id = (
             SELECT id FROM photos WHERE folder_key = ?1 ORDER BY sort_order, id LIMIT 1
           )
           WHERE folder_key = ?1
             AND cover_photo_id NOT IN (SELECT id FROM photos WHERE folder_key = ?1)`,
        )
        .bind(folderKey),
      this.database
        .prepare(
          `UPDATE galleries SET status = 'draft'
           WHERE folder_key = ?1 AND status = 'published'
             AND NOT EXISTS (SELECT 1 FROM photos WHERE folder_key = ?1)`,
        )
        .bind(folderKey),
    ]);
    return this.getAdminGallery(folderKey);
  }

  async deleteGallery(folderKey: string): Promise<void> {
    await this.database.batch([
      this.database.prepare('DELETE FROM photos WHERE folder_key = ?').bind(folderKey),
      this.database
        .prepare('DELETE FROM photo_metadata WHERE folder_key = ?')
        .bind(folderKey),
      this.database
        .prepare('DELETE FROM galleries WHERE folder_key = ?')
        .bind(folderKey),
    ]);
  }

  async pendingPhotos(limit: number): Promise<Array<{ id: string; urls: string[] }>> {
    const result = await this.database
      .prepare(
        `SELECT id, file_path, thumb_path FROM photos
         WHERE ready = 0 ORDER BY rowid LIMIT ?`,
      )
      .bind(limit)
      .all<Pick<PhotoRow, 'id' | 'file_path' | 'thumb_path'>>();
    return result.results.map((photo) => ({
      id: photo.id,
      urls: [this.url(photo.file_path), this.url(photo.thumb_path)],
    }));
  }

  async markReady(ids: readonly string[]): Promise<void> {
    await this.database
      .prepare(
        'UPDATE photos SET ready = 1 WHERE id IN (SELECT value FROM json_each(?))',
      )
      .bind(JSON.stringify(ids))
      .run();
  }
}
