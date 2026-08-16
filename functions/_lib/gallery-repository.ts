import type { D1Database, D1PreparedStatement } from './d1';
import {
  type GalleryAsset,
  type GalleryAssetFolder,
  type GalleryDocument,
  type GalleryStatus,
  validateGalleryDocument,
  validateGalleryOrder,
} from './gallery-domain';

interface GalleryRow {
  folder_key: string;
  title: string;
  introduction: string;
  cover_filename: string | null;
  sort_order: number;
  status: GalleryStatus;
  metadata_configured: number;
}

interface PhotoMetadataRow {
  folder_key: string;
  filename: string;
  alt_text: string;
  caption: string | null;
  sort_order: number;
}

export interface PublicPhoto {
  id: string;
  filename: string;
  url: string;
  width: number;
  height: number;
  mimeType: GalleryAsset['mimeType'];
  alt: string;
  caption?: string;
}

export interface PublicGallery {
  folderKey: string;
  title: string;
  introduction: string;
  cover: PublicPhoto | null;
  photos: PublicPhoto[];
}

export interface AdminPhoto {
  id: string;
  filename: string;
  url: string | null;
  width: number | null;
  height: number | null;
  mimeType: GalleryAsset['mimeType'] | null;
  alt: string;
  caption: string | null;
  order: number;
  missing: boolean;
}

export interface AdminGallery {
  folderKey: string;
  title: string;
  introduction: string;
  coverFilename: string | null;
  order: number;
  status: GalleryStatus;
  configured: boolean;
  folderMissing: boolean;
  photos: AdminPhoto[];
  warnings: string[];
}

const GALLERY_COLUMNS = `
  folder_key, title, introduction, cover_filename, sort_order, status,
  metadata_configured
`;
const PHOTO_COLUMNS = `
  folder_key, filename, alt_text, caption, sort_order
`;

function publicPhoto(asset: GalleryAsset, metadata: PhotoMetadataRow): PublicPhoto {
  return {
    id: asset.filename,
    filename: asset.filename,
    url: asset.url,
    width: asset.width,
    height: asset.height,
    mimeType: asset.mimeType,
    alt: metadata.alt_text,
    ...(metadata.caption === null ? {} : { caption: metadata.caption }),
  };
}

function byOrderThenName<T extends { sort_order: number }>(
  getName: (value: T) => string,
): (left: T, right: T) => number {
  return (left, right) =>
    left.sort_order - right.sort_order || getName(left).localeCompare(getName(right));
}

export class GalleryRepository {
  constructor(
    private readonly database: D1Database,
    private readonly manifest: readonly GalleryAssetFolder[],
  ) {}

  private async readGalleries(publishedOnly = false): Promise<GalleryRow[]> {
    const statement = this.database.prepare(
      publishedOnly
        ? `SELECT ${GALLERY_COLUMNS} FROM galleries WHERE status = ? ORDER BY sort_order, folder_key`
        : `SELECT ${GALLERY_COLUMNS} FROM galleries ORDER BY sort_order, folder_key`,
    );
    const result = await (
      publishedOnly ? statement.bind('published') : statement
    ).all<GalleryRow>();
    return [...result.results].sort(byOrderThenName((gallery) => gallery.folder_key));
  }

  private async readPhotoMetadata(): Promise<PhotoMetadataRow[]> {
    const result = await this.database
      .prepare(
        `SELECT ${PHOTO_COLUMNS} FROM photo_metadata ORDER BY folder_key, sort_order, filename`,
      )
      .all<PhotoMetadataRow>();
    return result.results;
  }

  async getPublicGalleries(): Promise<PublicGallery[]> {
    const [galleryRows, photoRows] = await Promise.all([
      this.readGalleries(true),
      this.readPhotoMetadata(),
    ]);

    return galleryRows.flatMap((galleryRow) => {
      const folder = this.manifest.find(
        (candidate) => candidate.folder === galleryRow.folder_key,
      );
      if (!folder) return [];

      const metadata = photoRows
        .filter((photo) => photo.folder_key === galleryRow.folder_key)
        .sort(byOrderThenName((photo) => photo.filename));
      const photos = metadata.flatMap((photo) => {
        const asset = folder.photos.find(
          (candidate) => candidate.filename === photo.filename,
        );
        return asset ? [publicPhoto(asset, photo)] : [];
      });
      const cover =
        galleryRow.cover_filename === null
          ? null
          : (photos.find((photo) => photo.filename === galleryRow.cover_filename) ??
            null);

      if (cover === null) return [];

      return [
        {
          folderKey: galleryRow.folder_key,
          title: galleryRow.title,
          introduction: galleryRow.introduction,
          cover,
          photos,
        },
      ];
    });
  }

  async getPublicGallery(folderKey: string): Promise<PublicGallery | null> {
    const galleries = await this.getPublicGalleries();
    return galleries.find((gallery) => gallery.folderKey === folderKey) ?? null;
  }

  async getAdminCatalog(): Promise<AdminGallery[]> {
    const [galleryRows, photoRows] = await Promise.all([
      this.readGalleries(),
      this.readPhotoMetadata(),
    ]);
    const manifestByFolder = new Map(
      this.manifest.map((folder) => [folder.folder, folder]),
    );
    const galleryByFolder = new Map(
      galleryRows.map((gallery) => [gallery.folder_key, gallery]),
    );
    const configuredKeys = galleryRows.map((gallery) => gallery.folder_key);
    const metadataOnlyKeys = photoRows
      .map((photo) => photo.folder_key)
      .filter((folderKey) => !galleryByFolder.has(folderKey));
    const unconfiguredKeys = this.manifest
      .map((folder) => folder.folder)
      .filter((folderKey) => !galleryByFolder.has(folderKey));
    const folderKeys = [
      ...new Set([...configuredKeys, ...metadataOnlyKeys, ...unconfiguredKeys]),
    ];

    return folderKeys.map((folderKey, fallbackOrder) => {
      const folder = manifestByFolder.get(folderKey);
      const row = galleryByFolder.get(folderKey);
      const configured = row?.metadata_configured === 1;
      const metadata = photoRows
        .filter((photo) => photo.folder_key === folderKey)
        .sort(byOrderThenName((photo) => photo.filename));
      const metadataByFilename = new Map(
        metadata.map((photo) => [photo.filename, photo]),
      );
      const detectedPhotos: AdminPhoto[] = (folder?.photos ?? []).map(
        (asset, index) => {
          const photo = metadataByFilename.get(asset.filename);
          return {
            id: asset.filename,
            filename: asset.filename,
            url: asset.url,
            width: asset.width,
            height: asset.height,
            mimeType: asset.mimeType,
            alt: photo?.alt_text ?? '',
            caption: photo?.caption ?? null,
            order: photo?.sort_order ?? index,
            missing: false,
          };
        },
      );
      const stalePhotos: AdminPhoto[] = metadata
        .filter(
          (photo) => !folder?.photos.some((asset) => asset.filename === photo.filename),
        )
        .map((photo) => ({
          id: photo.filename,
          filename: photo.filename,
          url: null,
          width: null,
          height: null,
          mimeType: null,
          alt: photo.alt_text,
          caption: photo.caption,
          order: photo.sort_order,
          missing: true,
        }));
      const warnings: string[] = [];
      if (!folder) {
        warnings.push(`Složka galerie „${folderKey}“ chybí ve statických souborech.`);
      }
      for (const photo of stalePhotos) {
        warnings.push(
          `Soubor „${photo.filename}“ chybí ve složce galerie „${folderKey}“.`,
        );
      }
      if (
        row?.cover_filename &&
        !folder?.photos.some((photo) => photo.filename === row.cover_filename)
      ) {
        warnings.push(
          `Náhledový soubor „${row.cover_filename}“ není ve složce galerie „${folderKey}“.`,
        );
      }
      if (!configured) {
        warnings.push(`Složka galerie „${folderKey}“ nemá nastavená metadata.`);
      }

      return {
        folderKey,
        title: row?.title ?? '',
        introduction: row?.introduction ?? '',
        coverFilename: row?.cover_filename ?? null,
        order: row?.sort_order ?? galleryRows.length + fallbackOrder,
        status: row?.status ?? 'draft',
        configured,
        folderMissing: !folder,
        photos: [...detectedPhotos, ...stalePhotos].sort(
          (left, right) =>
            left.order - right.order || left.filename.localeCompare(right.filename),
        ),
        warnings,
      };
    });
  }

  async updateGallery(folderKey: string, body: unknown): Promise<GalleryDocument> {
    const document = validateGalleryDocument(this.manifest, folderKey, body);
    const statements: D1PreparedStatement[] = [
      this.database
        .prepare(
          `INSERT INTO galleries (
            folder_key, title, introduction, cover_filename, sort_order, status,
            metadata_configured
          ) VALUES (?, ?, ?, ?, ?, ?, 1)
          ON CONFLICT(folder_key) DO UPDATE SET
            title = excluded.title,
            introduction = excluded.introduction,
            cover_filename = excluded.cover_filename,
            sort_order = excluded.sort_order,
            status = excluded.status,
            metadata_configured = 1`,
        )
        .bind(
          folderKey,
          document.title,
          document.introduction,
          document.coverFilename,
          document.order,
          document.status,
        ),
      ...(document.purgeStaleMetadata
        ? [
            this.database
              .prepare('DELETE FROM photo_metadata WHERE folder_key = ?')
              .bind(folderKey),
          ]
        : []),
      ...document.photos.map((photo) =>
        this.database
          .prepare(
            `INSERT INTO photo_metadata (
              folder_key, filename, alt_text, caption, sort_order
            ) VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(folder_key, filename) DO UPDATE SET
              alt_text = excluded.alt_text,
              caption = excluded.caption,
              sort_order = excluded.sort_order`,
          )
          .bind(folderKey, photo.filename, photo.alt, photo.caption, photo.order),
      ),
    ];

    await this.database.batch(statements);
    return document;
  }

  async updateGalleryOrder(body: unknown): Promise<string[]> {
    const folderKeys = validateGalleryOrder(this.manifest, body);
    const statements = folderKeys.map((folderKey, order) =>
      this.database
        .prepare(
          `INSERT INTO galleries (
            folder_key, title, introduction, cover_filename, sort_order, status,
            metadata_configured
          ) VALUES (?, '', '', NULL, ?, 'draft', 0)
          ON CONFLICT(folder_key) DO UPDATE SET sort_order = excluded.sort_order`,
        )
        .bind(folderKey, order),
    );
    await this.database.batch(statements);
    return folderKeys;
  }
}
