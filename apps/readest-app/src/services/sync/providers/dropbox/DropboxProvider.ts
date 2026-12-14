/**
 * Dropbox implementation of {@link FileSyncProvider}, backed by an "App folder"
 * Dropbox app, so Readest sees only `/Apps/<app name>`. Path-addressed like
 * OneDrive: each logical path maps straight to a Dropbox path, and uploads
 * create missing parents, so `ensureDir` is a no-op. A missing path answers
 * 409 with an `error_summary` containing `not_found`. 429/5xx and thrown
 * transports are retried with Retry-After-aware backoff. Auth + fetch + sleep
 * are injected so the provider is unit-testable against a mocked API.
 */
import { isTauriAppPlatform } from '@/services/environment';
import {
  FileEntry,
  FileHead,
  FileSyncError,
  FileSyncErrorCode,
  FileSyncProvider,
} from '@/services/sync/file/provider';
import { tauriDownload, tauriUpload } from '@/utils/transfer';
import type { ProgressHandler } from '@/utils/transfer';
import { DROPBOX_API_ARG_HEADER, DROPBOX_URLS, encodeApiArg, toDropboxPath } from './dropboxRest';

export interface DropboxAuth {
  getAccessToken(): Promise<string>;
}
export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;
export type SleepFn = (ms: number) => Promise<void>;
export interface DropboxProviderOptions {
  sleep?: SleepFn;
}

const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const HTTP_CONFLICT = 409;
const HTTP_TOO_MANY_REQUESTS = 429;
const HTTP_SERVER_ERROR_FLOOR = 500;

const MAX_BACKOFF_RETRIES = 4;
const BASE_BACKOFF_MS = 500;
const LIST_PAGE_SIZE = 2000;

interface DropboxEntry {
  '.tag': 'file' | 'folder' | 'deleted';
  name: string;
  size?: number;
  rev?: string;
  server_modified?: string;
}
interface ListFolderPage {
  entries?: DropboxEntry[];
  has_more?: boolean;
  cursor?: string;
}

class DropboxHttpError extends Error {
  constructor(
    readonly status: number,
    readonly summary: string,
    message: string,
  ) {
    super(message);
    this.name = 'DropboxHttpError';
  }
}

const mapDropboxError = (e: unknown): FileSyncError => {
  if (e instanceof FileSyncError) return e;
  if (e instanceof DropboxHttpError) {
    let code: FileSyncErrorCode = 'UNKNOWN';
    if (e.status === HTTP_UNAUTHORIZED || e.status === HTTP_FORBIDDEN) code = 'AUTH_FAILED';
    else if (e.status === HTTP_CONFLICT)
      code = e.summary.includes('not_found') ? 'NOT_FOUND' : 'CONFLICT';
    else if (e.status === HTTP_TOO_MANY_REQUESTS || e.status >= HTTP_SERVER_ERROR_FLOOR)
      code = 'NETWORK';
    return new FileSyncError(e.message, code, e.status);
  }
  const message = e instanceof Error ? e.message : String(e);
  const networkLike =
    e instanceof TypeError ||
    /sending request|network|connection|timed out|timeout|dns/i.test(message);
  return new FileSyncError(message, networkLike ? 'NETWORK' : 'UNKNOWN');
};

const wrap = async <T>(fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (e) {
    throw mapDropboxError(e);
  }
};

const joinAbs = (parent: string, name: string): string =>
  parent === '/' || parent === '' ? `/${name}` : `${parent.replace(/\/+$/, '')}/${name}`;

const defaultSleep: SleepFn = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Read the response's `error_summary` (empty when the body isn't Dropbox JSON). */
const readSummary = async (res: Response): Promise<string> => {
  try {
    return ((await res.json()) as { error_summary?: string }).error_summary ?? '';
  } catch {
    return '';
  }
};

class DropboxProviderImpl {
  readonly rootPath = '/';
  constructor(
    private readonly auth: DropboxAuth,
    private readonly fetchFn: FetchFn,
    private readonly sleep: SleepFn = defaultSleep,
  ) {}

  async readText(path: string): Promise<string | null> {
    const res = await this.download(path);
    return res ? res.text() : null;
  }
  async readBinary(path: string): Promise<ArrayBuffer | null> {
    const res = await this.download(path);
    return res ? res.arrayBuffer() : null;
  }
  async head(path: string): Promise<FileHead | null> {
    const entry = await this.rpc<DropboxEntry>(
      DROPBOX_URLS.getMetadata,
      { path: toDropboxPath(path) },
      path,
    );
    return entry ? { size: entry.size, etag: entry.rev } : null;
  }
  async list(path: string): Promise<FileEntry[]> {
    const entries: FileEntry[] = [];
    let page = await this.rpc<ListFolderPage>(
      DROPBOX_URLS.listFolder,
      { path: toDropboxPath(path), limit: LIST_PAGE_SIZE },
      path,
    );
    while (page) {
      for (const e of page.entries ?? []) {
        if (e['.tag'] === 'deleted') continue;
        const isDirectory = e['.tag'] === 'folder';
        entries.push({
          name: e.name,
          path: joinAbs(path, e.name),
          isDirectory,
          size: isDirectory ? undefined : e.size,
          ...(e.server_modified ? { lastModified: e.server_modified } : {}),
        });
      }
      page = page.has_more
        ? await this.rpc<ListFolderPage>(
            DROPBOX_URLS.listFolderContinue,
            { cursor: page.cursor },
            path,
          )
        : null;
    }
    return entries;
  }
  writeText(path: string, body: string): Promise<void> {
    return this.writeBinary(path, new TextEncoder().encode(body).buffer as ArrayBuffer);
  }
  /** Content type is ignored: Dropbox's upload endpoint only takes octet-stream. */
  async writeBinary(path: string, body: ArrayBuffer): Promise<void> {
    const res = await this.authedFetch(DROPBOX_URLS.upload, {
      headers: {
        [DROPBOX_API_ARG_HEADER]: this.uploadArg(path),
        'Content-Type': 'application/octet-stream',
      },
      body,
    });
    await this.ensureOk(res, 'write', path);
  }
  /** No-op: `files/upload` creates any missing parent folders. */
  async ensureDir(_paths: string[]): Promise<void> {}
  async deleteDir(path: string): Promise<void> {
    await this.rpc(DROPBOX_URLS.delete, { path: toDropboxPath(path) }, path);
  }

  // --- streaming (Tauri only) ----------------------------------------------

  /**
   * Streaming upload straight from disk through the native transfer plugin, so
   * a large book never lands in the JS heap. A single `files/upload` request
   * takes up to 150 MB; a larger file fails here and the engine falls back.
   */
  async uploadStream(remotePath: string, localPath: string): Promise<boolean> {
    try {
      const token = await this.auth.getAccessToken();
      await tauriUpload(DROPBOX_URLS.upload, localPath, 'POST', undefined, {
        Authorization: `Bearer ${token}`,
        [DROPBOX_API_ARG_HEADER]: this.uploadArg(remotePath),
        'Content-Type': 'application/octet-stream',
      } as unknown as Map<string, string>);
      return true;
    } catch (e) {
      console.warn('DropboxProvider.uploadStream failed', remotePath, e);
      return false;
    }
  }

  /**
   * Streaming download to disk. Content-download endpoints also accept GET
   * with the argument in `Dropbox-API-Arg`, which is what the native
   * downloader sends when given no body. Single-threaded: no HEAD probe.
   */
  async downloadStream(
    remotePath: string,
    localPath: string,
    onProgress?: ProgressHandler,
  ): Promise<boolean> {
    try {
      const token = await this.auth.getAccessToken();
      await tauriDownload(
        DROPBOX_URLS.download,
        localPath,
        onProgress,
        {
          Authorization: `Bearer ${token}`,
          [DROPBOX_API_ARG_HEADER]: encodeApiArg({ path: toDropboxPath(remotePath) }),
        },
        undefined,
        true,
      );
      return true;
    } catch (e) {
      console.warn('DropboxProvider.downloadStream failed', remotePath, e);
      return false;
    }
  }

  private uploadArg(path: string): string {
    return encodeApiArg({ path: toDropboxPath(path), mode: 'overwrite', mute: true });
  }

  private async download(path: string): Promise<Response | null> {
    const res = await this.authedFetch(DROPBOX_URLS.download, {
      headers: { [DROPBOX_API_ARG_HEADER]: encodeApiArg({ path: toDropboxPath(path) }) },
    });
    return this.okOrNotFound(res, 'read', path);
  }

  /** POST a JSON RPC call; resolves `null` when Dropbox reports the path missing. */
  private async rpc<T>(url: string, arg: unknown, path: string): Promise<T | null> {
    const res = await this.authedFetch(url, {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(arg),
    });
    const ok = await this.okOrNotFound(res, 'rpc', path);
    return ok ? ((await ok.json()) as T) : null;
  }

  private async okOrNotFound(res: Response, op: string, path: string): Promise<Response | null> {
    if (res.ok) return res;
    const summary = await readSummary(res);
    if (res.status === HTTP_CONFLICT && summary.includes('not_found')) return null;
    throw new DropboxHttpError(
      res.status,
      summary,
      `Dropbox ${op} failed: HTTP ${res.status}${summary ? ` (${summary})` : ''} for ${path}`,
    );
  }

  private async ensureOk(res: Response, op: string, path: string): Promise<void> {
    if (res.ok) return;
    const summary = await readSummary(res);
    throw new DropboxHttpError(
      res.status,
      summary,
      `Dropbox ${op} failed: HTTP ${res.status}${summary ? ` (${summary})` : ''} for ${path}`,
    );
  }

  private async authedFetch(url: string, init: RequestInit): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        const token = await this.auth.getAccessToken();
        res = await this.fetchFn(url, {
          ...init,
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            ...(init.headers as Record<string, string>),
          },
        });
      } catch (e) {
        if (e instanceof FileSyncError || attempt >= MAX_BACKOFF_RETRIES) throw e;
        await this.sleep(BASE_BACKOFF_MS * 2 ** attempt);
        continue;
      }
      const transient =
        res.status === HTTP_TOO_MANY_REQUESTS || res.status >= HTTP_SERVER_ERROR_FLOOR;
      if (!transient || attempt >= MAX_BACKOFF_RETRIES) return res;
      const retryAfter = Number(res.headers.get('Retry-After'));
      await this.sleep(retryAfter > 0 ? retryAfter * 1000 : BASE_BACKOFF_MS * 2 ** attempt);
    }
  }
}

/**
 * Build a Dropbox {@link FileSyncProvider}. Each method is wrapped so a
 * Dropbox failure surfaces as a {@link FileSyncError}. Streaming methods are
 * attached only on Tauri and own the provider's boolean contract, matching
 * `createOneDriveProvider`.
 */
export const createDropboxProvider = (
  auth: DropboxAuth,
  fetchFn: FetchFn,
  options: DropboxProviderOptions = {},
): FileSyncProvider => {
  const impl = new DropboxProviderImpl(auth, fetchFn, options.sleep);
  const provider: FileSyncProvider = {
    rootPath: impl.rootPath,
    readText: (path) => wrap(() => impl.readText(path)),
    readBinary: (path) => wrap(() => impl.readBinary(path)),
    head: (path) => wrap(() => impl.head(path)),
    list: (path) => wrap(() => impl.list(path)),
    writeText: (path, body) => wrap(() => impl.writeText(path, body)),
    writeBinary: (path, body) => wrap(() => impl.writeBinary(path, body)),
    ensureDir: (paths) => wrap(() => impl.ensureDir(paths)),
    deleteDir: (path) => wrap(() => impl.deleteDir(path)),
  };

  if (isTauriAppPlatform()) {
    provider.uploadStream = (remotePath, localPath) => impl.uploadStream(remotePath, localPath);
    provider.downloadStream = (remotePath, localPath, onProgress) =>
      impl.downloadStream(remotePath, localPath, onProgress);
  }

  return provider;
};
