import { githubUrls, type PagesFunctionContext } from '../../_lib/pages';
import {
  cookieHeader,
  OAUTH_COOKIE,
  randomToken,
  sha256Base64Url,
} from '../../_lib/session';

const LOGIN_TIMEOUT_SECONDS = 600;

export async function onRequestGet(context: PagesFunctionContext): Promise<Response> {
  const { env, request } = context;
  const origin = new URL(request.url).origin;
  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) {
    return Response.redirect(`${origin}/admin?chyba=nastaveni`, 302);
  }
  const state = randomToken();
  const verifier = randomToken();
  const target = new URL(`${githubUrls(env).web}/login/oauth/authorize`);
  target.searchParams.set('client_id', env.GITHUB_CLIENT_ID);
  target.searchParams.set('redirect_uri', `${origin}/api/auth/callback`);
  target.searchParams.set('state', state);
  target.searchParams.set('code_challenge', await sha256Base64Url(verifier));
  target.searchParams.set('code_challenge_method', 'S256');
  return new Response(null, {
    status: 302,
    headers: {
      Location: target.href,
      'Cache-Control': 'no-store',
      'Set-Cookie': cookieHeader(
        OAUTH_COOKIE,
        `${state}.${verifier}`,
        LOGIN_TIMEOUT_SECONDS,
      ),
    },
  });
}
