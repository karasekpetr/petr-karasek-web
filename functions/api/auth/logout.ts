import {
  authenticateAdmin,
  jsonResponse,
  type PagesFunctionContext,
  withApiErrors,
} from '../../_lib/pages';
import {
  cookieHeader,
  deleteSession,
  readCookie,
  SESSION_COOKIE,
} from '../../_lib/session';

export function onRequestPost(context: PagesFunctionContext): Promise<Response> {
  return withApiErrors(async () => {
    await authenticateAdmin(context);
    const sessionToken = readCookie(context.request, SESSION_COOKIE);
    if (sessionToken) await deleteSession(context.env.DB, sessionToken);
    const response = jsonResponse({ ok: true });
    response.headers.append('Set-Cookie', cookieHeader(SESSION_COOKIE, '', 0));
    return response;
  });
}
