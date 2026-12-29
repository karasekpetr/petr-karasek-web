import { ApiError } from './errors';
import { toBase64 } from './session';

type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;

export interface FileChange {
  path: string;
  /** SHA nahraného blobu, nebo null pro smazání souboru. */
  sha: string | null;
}

interface TreeEntry {
  path: string;
  type: string;
  sha: string;
}

const COMMIT_ATTEMPTS = 4;

function githubHeaders(token: string): Record<string, string> {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    'User-Agent': 'foto-admin',
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

const defaultFetch: Fetcher = (input, init) => fetch(input, init);

export async function exchangeCode(
  options: {
    webUrl: string;
    clientId: string;
    clientSecret: string;
    code: string;
    verifier: string;
    redirectUri: string;
  },
  fetcher: Fetcher = defaultFetch,
): Promise<{ token: string; expiresIn: number } | null> {
  const response = await fetcher(`${options.webUrl}/login/oauth/access_token`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'User-Agent': 'foto-admin',
    },
    body: JSON.stringify({
      client_id: options.clientId,
      client_secret: options.clientSecret,
      code: options.code,
      code_verifier: options.verifier,
      redirect_uri: options.redirectUri,
    }),
  });
  if (!response.ok) return null;
  const body = (await response.json()) as {
    access_token?: unknown;
    expires_in?: unknown;
  };
  if (typeof body.access_token !== 'string') return null;
  return {
    token: body.access_token,
    expiresIn: typeof body.expires_in === 'number' ? body.expires_in : 28_800,
  };
}

export async function fetchGitHubUser(
  apiUrl: string,
  token: string,
  fetcher: Fetcher = defaultFetch,
): Promise<{ id: number; login: string } | null> {
  const response = await fetcher(`${apiUrl}/user`, { headers: githubHeaders(token) });
  if (!response.ok) return null;
  const body = (await response.json()) as { id?: unknown; login?: unknown };
  return typeof body.id === 'number' && typeof body.login === 'string'
    ? { id: body.id, login: body.login }
    : null;
}

/** Ukládá soubory fotografií do repozitáře přes Git Data API. */
export class GitHubPhotoStore {
  constructor(
    private readonly options: {
      apiUrl: string;
      repository: string;
      token: string;
    },
    private readonly fetcher: Fetcher = defaultFetch,
  ) {}

  private async call(method: string, path: string, body?: string): Promise<Response> {
    let response: Response;
    try {
      response = await this.fetcher(
        `${this.options.apiUrl}/repos/${this.options.repository}/git/${path}`,
        { method, headers: githubHeaders(this.options.token), body },
      );
    } catch {
      throw new ApiError(502, 'GitHub neodpovídá. Zkuste to za chvíli znovu.');
    }
    if (response.status === 401) {
      throw new ApiError(401, 'Přihlášení přes GitHub vypršelo. Přihlaste se znovu.');
    }
    if (response.status === 403 || response.status === 404) {
      throw new ApiError(
        502,
        'Aplikace nemá na GitHubu přístup k repozitáři s fotografiemi.',
      );
    }
    return response;
  }

  private async json<T>(method: string, path: string, body?: unknown): Promise<T> {
    const response = await this.call(
      method,
      path,
      body === undefined ? undefined : JSON.stringify(body),
    );
    if (!response.ok) {
      throw new ApiError(502, 'GitHub změnu fotografií odmítl. Zkuste to znovu.');
    }
    return (await response.json()) as T;
  }

  async createBlob(bytes: Uint8Array): Promise<string> {
    // Base64 neobsahuje znaky, které by JSON escapoval; velký řetězec se tak neprochází dvakrát.
    const response = await this.call(
      'POST',
      'blobs',
      `{"encoding":"base64","content":"${toBase64(bytes)}"}`,
    );
    if (!response.ok) {
      throw new ApiError(502, 'GitHub fotografii nepřijal. Zkuste ji nahrát znovu.');
    }
    return ((await response.json()) as { sha: string }).sha;
  }

  /** Smazání neexistujícího souboru GitHub odmítne, proto se předem vyřadí. */
  private async existingChanges(
    treeSha: string,
    changes: readonly FileChange[],
  ): Promise<FileChange[]> {
    const trees = new Map<string, Promise<TreeEntry[]>>();
    const load = (sha: string) => {
      const cached = trees.get(sha);
      if (cached) return cached;
      const loading = this.json<{ tree: TreeEntry[] }>('GET', `trees/${sha}`).then(
        (result) => result.tree,
      );
      trees.set(sha, loading);
      return loading;
    };
    const exists = async (path: string): Promise<boolean> => {
      const segments = path.split('/');
      let sha = treeSha;
      for (const [index, segment] of segments.entries()) {
        const entry = (await load(sha)).find((candidate) => candidate.path === segment);
        if (!entry) return false;
        if (index === segments.length - 1) return entry.type === 'blob';
        sha = entry.sha;
      }
      return false;
    };
    const result: FileChange[] = [];
    for (const change of changes) {
      if (change.sha !== null || (await exists(change.path))) result.push(change);
    }
    return result;
  }

  /** Zapíše všechny změny jedním commitem, a spustí tak jen jeden build. */
  async commit(message: string, requested: readonly FileChange[]): Promise<void> {
    for (let attempt = 0; attempt < COMMIT_ATTEMPTS; attempt += 1) {
      const head = await this.json<{ object: { sha: string } }>(
        'GET',
        'ref/heads/main',
      );
      const parent = await this.json<{ tree: { sha: string } }>(
        'GET',
        `commits/${head.object.sha}`,
      );
      const changes = await this.existingChanges(parent.tree.sha, requested);
      if (changes.length === 0) return;
      const tree = await this.json<{ sha: string }>('POST', 'trees', {
        base_tree: parent.tree.sha,
        tree: changes.map((change) => ({
          path: change.path,
          mode: '100644',
          type: 'blob',
          sha: change.sha,
        })),
      });
      const commit = await this.json<{ sha: string }>('POST', 'commits', {
        message,
        tree: tree.sha,
        parents: [head.object.sha],
      });
      const update = await this.call(
        'PATCH',
        'refs/heads/main',
        JSON.stringify({ sha: commit.sha, force: false }),
      );
      if (update.ok) return;
      // 409/422: větev se mezitím posunula, zkusíme to nad novým stavem.
      if (update.status !== 409 && update.status !== 422) break;
    }
    throw new ApiError(502, 'Změnu fotografií se nepodařilo zapsat na GitHub.');
  }
}
