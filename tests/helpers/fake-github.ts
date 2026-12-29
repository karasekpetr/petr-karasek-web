import { createHash } from 'node:crypto';

interface Commit {
  message: string;
  tree: string;
  parents: string[];
}

type Files = Map<string, string>;

/** Zjednodušený GitHub: přihlášení, blob, strom, commit a posun větve main. */
export class FakeGitHub {
  readonly blobs = new Map<string, Buffer>();
  readonly commits = new Map<string, Commit>();
  readonly requests: string[] = [];
  readonly tokens = new Map([['ghu_admin', { id: 317576785, login: 'karasekpetr' }]]);
  /** Kód z přihlášení -> token a očekávaný PKCE challenge. */
  readonly codes = new Map<string, { token: string; challenge: string }>();
  /** Zavolá se před posunem větve; test tak může předběhnout zápis. */
  beforeRefUpdate: (() => void) | null = null;
  offline = false;
  head: string;
  private readonly snapshots = new Map<string, Files>();
  private counter = 0;

  constructor(files: Record<string, string> = {}) {
    const entries = Object.entries(files).map(
      ([path, content]) => [path, this.addBlob(Buffer.from(content))] as const,
    );
    this.head = this.addCommit('Začátek', new Map(entries), []);
  }

  get files(): string[] {
    return [...this.snapshots.get(this.commits.get(this.head)!.tree)!.keys()].sort();
  }

  get log(): string[] {
    const messages: string[] = [];
    for (let sha: string | undefined = this.head; sha;) {
      const commit: Commit = this.commits.get(sha)!;
      messages.push(commit.message);
      sha = commit.parents[0];
    }
    return messages;
  }

  addBlob(content: Buffer): string {
    const sha = createHash('sha1').update(content).digest('hex');
    this.blobs.set(sha, content);
    return sha;
  }

  addCommit(message: string, files: Files, parents: string[]): string {
    const tree = this.nextSha();
    this.snapshots.set(tree, files);
    const sha = this.nextSha();
    this.commits.set(sha, { message, tree, parents });
    return sha;
  }

  /** Commit někoho jiného, který posune větev main. */
  pushFile(path: string): void {
    const files = new Map(this.snapshots.get(this.commits.get(this.head)!.tree)!);
    files.set(path, this.addBlob(Buffer.from(path)));
    this.head = this.addCommit(`Cizí ${path}`, files, [this.head]);
  }

  private nextSha(): string {
    this.counter += 1;
    return createHash('sha1').update(`sha-${this.counter}`).digest('hex');
  }

  /** Jedna úroveň stromu; podadresář má SHA ve tvaru <strom>:<cesta>. */
  private listTree(reference: string) {
    const [tree, prefix = ''] = reference.split(':');
    const files = this.snapshots.get(tree);
    if (!files) return null;
    const entries = new Map<string, { path: string; type: string; sha: string }>();
    for (const [path, sha] of files) {
      if (prefix && !path.startsWith(`${prefix}/`)) continue;
      const rest = prefix ? path.slice(prefix.length + 1) : path;
      const [name] = rest.split('/');
      const folder = rest.includes('/');
      entries.set(name, {
        path: name,
        type: folder ? 'tree' : 'blob',
        sha: folder ? `${tree}:${prefix ? `${prefix}/` : ''}${name}` : sha,
      });
    }
    return [...entries.values()];
  }

  readonly fetch = async (input: string, init: RequestInit = {}): Promise<Response> => {
    if (this.offline) throw new TypeError('network');
    const url = new URL(input);
    const method = init.method ?? 'GET';
    this.requests.push(`${method} ${url.pathname}`);
    const body = init.body ? JSON.parse(String(init.body)) : {};
    const reply = (value: unknown, status = 200) => Response.json(value, { status });

    if (url.pathname === '/login/oauth/access_token') {
      const login = this.codes.get(body.code);
      const challenge = createHash('sha256')
        .update(body.code_verifier ?? '')
        .digest('base64url');
      return login && login.challenge === challenge && body.client_secret === 'tajne'
        ? reply({ access_token: login.token, expires_in: 28_800, token_type: 'bearer' })
        : reply({ error: 'bad_verification_code' });
    }

    const token = new Headers(init.headers)
      .get('Authorization')
      ?.replace('Bearer ', '');
    const user = this.tokens.get(token ?? '');
    if (!user) return reply({ message: 'Bad credentials' }, 401);
    if (url.pathname === '/user') return reply(user);

    const [, repository, path] =
      url.pathname.match(/^\/repos\/([^/]+\/[^/]+)\/git\/(.+)$/) ?? [];
    if (repository !== 'karasekpetr/photos')
      return reply({ message: 'Not Found' }, 404);

    if (method === 'POST' && path === 'blobs') {
      return reply({ sha: this.addBlob(Buffer.from(body.content, 'base64')) }, 201);
    }
    if (method === 'GET' && path === 'ref/heads/main') {
      return reply({ object: { sha: this.head } });
    }
    if (method === 'GET' && path.startsWith('commits/')) {
      return reply({ tree: { sha: this.commits.get(path.slice(8))!.tree } });
    }
    if (method === 'GET' && path.startsWith('trees/')) {
      const tree = this.listTree(decodeURIComponent(path.slice(6)));
      return tree ? reply({ tree }) : reply({ message: 'Not Found' }, 404);
    }
    if (method === 'POST' && path === 'trees') {
      const files = new Map(this.snapshots.get(body.base_tree)!);
      for (const change of body.tree as Array<{ path: string; sha: string | null }>) {
        const known =
          change.sha === null ? files.has(change.path) : this.blobs.has(change.sha);
        if (!known) return reply({ message: 'GitRPC::BadObjectState' }, 422);
        if (change.sha === null) files.delete(change.path);
        else files.set(change.path, change.sha);
      }
      const sha = this.nextSha();
      this.snapshots.set(sha, files);
      return reply({ sha }, 201);
    }
    if (method === 'POST' && path === 'commits') {
      const sha = this.nextSha();
      this.commits.set(sha, body);
      return reply({ sha }, 201);
    }
    if (method === 'PATCH' && path === 'refs/heads/main') {
      this.beforeRefUpdate?.();
      if (this.commits.get(body.sha)!.parents[0] !== this.head) {
        return reply({ message: 'Update is not a fast forward' }, 422);
      }
      this.head = body.sha;
      return reply({ object: { sha: body.sha } });
    }
    return reply({ message: 'Not Found' }, 404);
  };
}
