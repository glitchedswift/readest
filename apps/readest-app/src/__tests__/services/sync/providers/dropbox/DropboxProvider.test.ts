// @vitest-environment node
import { describe, expect, test } from 'vitest';
import { runSemanticContract, type ProviderScenario } from '../../file/providerSemanticContract';
import { FileSyncError } from '@/services/sync/file/provider';
import {
  createDropboxProvider,
  type FetchFn,
} from '@/services/sync/providers/dropbox/DropboxProvider';
import { encodeApiArg, toDropboxPath } from '@/services/sync/providers/dropbox/dropboxRest';

const notFound = (tag = 'path') =>
  new Response(JSON.stringify({ error_summary: `${tag}/not_found/..` }), { status: 409 });

runSemanticContract('Dropbox', (): ProviderScenario => {
  let res = () => new Response('{}', { status: 200 });
  const fetchFn = (async () => res()) as unknown as FetchFn;
  return {
    makeProvider: () =>
      createDropboxProvider({ getAccessToken: async () => 'T' }, fetchFn, {
        sleep: () => Promise.resolve(),
      }),
    stageAbsent: () => {
      res = () => notFound();
    },
    stageAuthFailure: () => {
      res = () =>
        new Response(JSON.stringify({ error_summary: 'expired_access_token/' }), { status: 401 });
    },
  };
});

interface Call {
  url: string;
  init: RequestInit;
}

const recorder = (responses: Array<() => Response>) => {
  const calls: Call[] = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const next = responses.shift();
    if (!next) throw new Error('unexpected fetch');
    return next();
  }) as unknown as FetchFn;
  const provider = createDropboxProvider({ getAccessToken: async () => 'TOKEN' }, fetchFn, {
    sleep: () => Promise.resolve(),
  });
  return { calls, provider };
};

const header = (c: Call, name: string) => (c.init.headers as Record<string, string>)[name];

describe('dropboxRest', () => {
  test('root maps to the empty path and trailing slashes are dropped', () => {
    expect(toDropboxPath('/')).toBe('');
    expect(toDropboxPath('/Readest/books/')).toBe('/Readest/books');
  });

  test('API arg escapes non-ASCII so it is a valid header value', () => {
    expect(encodeApiArg({ path: '/Readest/café 書' })).toBe(
      '{"path":"/Readest/caf\\u00e9 \\u66f8"}',
    );
  });
});

describe('DropboxProvider', () => {
  test('readText downloads with the path in Dropbox-API-Arg and a bearer token', async () => {
    const { calls, provider } = recorder([() => new Response('hello')]);
    expect(await provider.readText('/Readest/library.json')).toBe('hello');
    expect(calls[0]!.url).toBe('https://content.dropboxapi.com/2/files/download');
    expect(calls[0]!.init.method).toBe('POST');
    expect(header(calls[0]!, 'Authorization')).toBe('Bearer TOKEN');
    expect(header(calls[0]!, 'Dropbox-API-Arg')).toBe('{"path":"/Readest/library.json"}');
  });

  test('writeBinary uploads in overwrite mode', async () => {
    const { calls, provider } = recorder([() => new Response('{}')]);
    await provider.writeText('/Readest/a.json', '{}');
    expect(calls[0]!.url).toBe('https://content.dropboxapi.com/2/files/upload');
    expect(JSON.parse(header(calls[0]!, 'Dropbox-API-Arg')!)).toEqual({
      path: '/Readest/a.json',
      mode: 'overwrite',
      mute: true,
    });
    expect(header(calls[0]!, 'Content-Type')).toBe('application/octet-stream');
  });

  test('head returns size and rev for a file', async () => {
    const { provider } = recorder([
      () => new Response(JSON.stringify({ '.tag': 'file', size: 42, rev: 'abc' })),
    ]);
    expect(await provider.head('/Readest/a.json')).toEqual({ size: 42, etag: 'abc' });
  });

  test('list follows the cursor and maps files and folders', async () => {
    const { calls, provider } = recorder([
      () =>
        new Response(
          JSON.stringify({
            entries: [{ '.tag': 'folder', name: 'books' }],
            has_more: true,
            cursor: 'C1',
          }),
        ),
      () =>
        new Response(
          JSON.stringify({
            entries: [
              { '.tag': 'file', name: 'a.json', size: 3, server_modified: '2026-01-01T00:00:00Z' },
            ],
            has_more: false,
          }),
        ),
    ]);
    expect(await provider.list('/Readest')).toEqual([
      { name: 'books', path: '/Readest/books', isDirectory: true, size: undefined },
      {
        name: 'a.json',
        path: '/Readest/a.json',
        isDirectory: false,
        size: 3,
        lastModified: '2026-01-01T00:00:00Z',
      },
    ]);
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({ path: '/Readest', limit: 2000 });
    expect(calls[1]!.url).toBe('https://api.dropboxapi.com/2/files/list_folder/continue');
    expect(JSON.parse(calls[1]!.init.body as string)).toEqual({ cursor: 'C1' });
  });

  test('list of a missing folder is empty', async () => {
    const { provider } = recorder([() => notFound()]);
    expect(await provider.list('/Readest')).toEqual([]);
  });

  test('deleteDir treats a missing path as success', async () => {
    const { provider } = recorder([() => notFound('path_lookup')]);
    await expect(provider.deleteDir('/Readest/books/x')).resolves.toBeUndefined();
  });

  test('a non-not-found 409 maps to CONFLICT', async () => {
    const { provider } = recorder([
      () =>
        new Response(JSON.stringify({ error_summary: 'path/conflict/file/..' }), { status: 409 }),
    ]);
    const err = await provider.writeText('/Readest/a.json', '{}').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FileSyncError);
    expect((err as FileSyncError).code).toBe('CONFLICT');
  });

  test('retries a 429 honoring Retry-After', async () => {
    const { calls, provider } = recorder([
      () => new Response('', { status: 429, headers: { 'Retry-After': '1' } }),
      () => new Response('ok'),
    ]);
    expect(await provider.readText('/Readest/a.json')).toBe('ok');
    expect(calls).toHaveLength(2);
  });
});
