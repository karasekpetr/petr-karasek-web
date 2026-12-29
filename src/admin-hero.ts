import type { AdminGallery, AdminPhoto } from './admin-types';

export interface ChosenHero {
  gallery: AdminGallery;
  photo: AdminPhoto;
  /** false, dokud galerie není publikovaná nebo se fotka nenasadila */
  onWeb: boolean;
}

/** Fotografie vybraná do záhlaví webu. */
export function chosenHero(
  galleries: readonly AdminGallery[],
  photoId: string | null,
): ChosenHero | null {
  for (const gallery of galleries) {
    const photo = gallery.photos.find((candidate) => candidate.id === photoId);
    if (photo) {
      return { gallery, photo, onWeb: gallery.status === 'published' && photo.ready };
    }
  }
  return null;
}

/** Bez výběru je v záhlaví úvodní fotka první galerie na webu, stejně jako na serveru. */
export function defaultHero(galleries: readonly AdminGallery[]): AdminPhoto | null {
  for (const { status, photos, coverPhotoId } of galleries) {
    const ready = status === 'published' ? photos.filter((photo) => photo.ready) : [];
    if (ready.length > 0) {
      return ready.find((photo) => photo.id === coverPhotoId) ?? ready[0];
    }
  }
  return null;
}
