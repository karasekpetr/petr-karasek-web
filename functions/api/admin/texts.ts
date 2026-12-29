import { validateSiteTexts } from '../../_lib/gallery-domain';
import { adminHandler, readJson, repositoryFor } from '../../_lib/pages';
import { editableTexts } from '../../_lib/site-texts';

export const onRequestPut = adminHandler(async ({ env, request }) => {
  const texts = validateSiteTexts(await readJson(request));
  const repository = repositoryFor(env);
  await repository.saveSiteTexts(texts);
  return { texts: editableTexts(await repository.getSiteTexts()) };
});
