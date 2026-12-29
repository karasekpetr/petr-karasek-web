import { exchangeCode, fetchGitHubUser } from '../../_lib/github';
import {
  githubUrls,
  isAllowedAdmin,
  type PagesFunctionContext,
} from '../../_lib/pages';
import {
  cookieHeader,
  createSession,
  OAUTH_COOKIE,
  readCookie,
  SESSION_COOKIE,
} from '../../_lib/session';

const MAX_SESSION_SECONDS = 8 * 60 * 60;

export async function onRequestGet(context: PagesFunctionContext): Promise<Response> {
  const { env, request } = context;
  const url = new URL(request.url);
  const finish = (path: string, sessionCookie?: string) => {
    const headers = new Headers({
      Location: `${url.origin}${path}`,
      'Cache-Control': 'no-store',
    });
    headers.append('Set-Cookie', cookieHeader(OAUTH_COOKIE, '', 0));
    if (sessionCookie) headers.append('Set-Cookie', sessionCookie);
    return new Response(null, { status: 302, headers });
  };

  try {
    const [state, verifier] = (readCookie(request, OAUTH_COOKIE) ?? '').split('.');
    const code = url.searchParams.get('code');
    if (
      !env.GITHUB_CLIENT_ID ||
      !env.GITHUB_CLIENT_SECRET ||
      !code ||
      !state ||
      !verifier ||
      url.searchParams.get('state') !== state
    ) {
      return finish('/admin?chyba=prihlaseni');
    }
    const github = githubUrls(env);
    const access = await exchangeCode({
      webUrl: github.web,
      clientId: env.GITHUB_CLIENT_ID,
      clientSecret: env.GITHUB_CLIENT_SECRET,
      code,
      verifier,
      redirectUri: `${url.origin}/api/auth/callback`,
    });
    const user = access && (await fetchGitHubUser(github.api, access.token));
    if (!user) return finish('/admin?chyba=prihlaseni');
    if (!isAllowedAdmin(env, user.id)) return finish('/admin?chyba=pristup');

    const now = Math.floor(Date.now() / 1000);
    const lifetime = Math.min(access.expiresIn, MAX_SESSION_SECONDS);
    const sessionToken = await createSession(
      env.DB,
      { githubId: user.id, login: user.login, githubToken: access.token },
      now + lifetime,
      now,
    );
    return finish('/admin', cookieHeader(SESSION_COOKIE, sessionToken, lifetime));
  } catch (error) {
    console.error(error);
    return finish('/admin?chyba=prihlaseni');
  }
}
