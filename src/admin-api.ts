import {
  type AdminCatalog,
  type AdminGallery,
  parseAdminCatalog,
  parseAdminGallery,
  type UploadedFile,
} from './admin-types';

export type RequestFunction = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

export interface UploadedPhoto {
  name: string;
  full: UploadedFile;
  thumb: UploadedFile;
}

export class ApiError extends Error {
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
    const body = (await response.json()) as { error?: unknown };
    if (typeof body.error === 'string') message = body.error;
  } catch {
    // Tělo chyby nemusí být JSON; uživateli zůstane bezpečná obecná zpráva.
  }
  return new ApiError(message, response.status);
}

export class AdminApi {
  constructor(private readonly request: RequestFunction) {}

  private async send(method: string, path: string, body?: unknown): Promise<unknown> {
    // Nativní fetch nesmí být volán jako metoda jiného objektu (Illegal invocation).
    const request = this.request;
    let response: Response;
    try {
      response = await request(`/api/${path}`, {
        method,
        ...(body instanceof Blob
          ? { headers: { 'Content-Type': body.type }, body }
          : body === undefined
            ? {}
            : {
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
              }),
      });
    } catch {
      throw new ApiError('Zkontrolujte připojení k internetu a zkuste to znovu.', 0);
    }
    if (!response.ok) throw await apiError(response);
    return response.json();
  }

  async catalog(): Promise<AdminCatalog> {
    return parseAdminCatalog(await this.send('GET', 'admin/catalog'));
  }

  async createGallery(title: string): Promise<AdminGallery> {
    return parseAdminGallery(await this.send('POST', 'admin/galleries', { title }));
  }

  async saveGallery(gallery: AdminGallery): Promise<AdminGallery> {
    const { title, introduction, status, coverPhotoId, photos } = gallery;
    return parseAdminGallery(
      await this.send('PUT', this.galleryPath(gallery.folderKey), {
        title,
        introduction,
        status,
        coverPhotoId,
        photos: photos.map(({ id, alt, caption }) => ({ id, alt, caption })),
      }),
    );
  }

  async saveOrder(folderKeys: string[]): Promise<void> {
    await this.send('PUT', 'admin/galleries/order', { folderKeys });
  }

  async saveHero(photoId: string | null): Promise<void> {
    await this.send('PUT', 'admin/hero', { photoId });
  }

  async saveTexts(texts: Record<string, string>): Promise<void> {
    await this.send('PUT', 'admin/texts', { texts });
  }

  async deleteGallery(folderKey: string): Promise<void> {
    await this.send('DELETE', this.galleryPath(folderKey));
  }

  async upload(image: Blob): Promise<UploadedFile> {
    return (await this.send('POST', 'admin/uploads', image)) as UploadedFile;
  }

  async addPhotos(folderKey: string, photos: UploadedPhoto[]): Promise<AdminGallery> {
    return parseAdminGallery(
      await this.send('POST', `${this.galleryPath(folderKey)}/photos`, { photos }),
    );
  }

  async deletePhotos(folderKey: string, ids: string[]): Promise<AdminGallery> {
    return parseAdminGallery(
      await this.send('DELETE', `${this.galleryPath(folderKey)}/photos`, { ids }),
    );
  }

  /** Vrátí ID fotografií, které se od posledního dotazu objevily na webu. */
  async checkPending(): Promise<string[]> {
    return ((await this.send('POST', 'admin/pending')) as { ready: string[] }).ready;
  }

  async logout(): Promise<void> {
    await this.send('POST', 'auth/logout');
  }

  private galleryPath(folderKey: string): string {
    return `admin/galleries/${encodeURIComponent(folderKey)}`;
  }
}
