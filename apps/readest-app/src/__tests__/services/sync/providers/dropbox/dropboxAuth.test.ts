// @vitest-environment node
import { describe, expect, test } from 'vitest';
import { resolveDropboxAccountLabel } from '@/services/sync/providers/dropbox/dropboxAuth';
import {
  buildDropboxOAuthConfig,
  isDropboxOAuthRedirectUrl,
} from '@/services/sync/providers/dropbox/dropboxOAuthConfig';
import type { FetchFn } from '@/services/sync/providers/oauth/tokenEndpoint';

describe('Dropbox OAuth', () => {
  test('asks for an offline (refresh) token on the custom-scheme redirect', () => {
    const config = buildDropboxOAuthConfig('KEY');
    expect(config.authParams).toEqual({ token_access_type: 'offline' });
    expect(config.redirectUri).toBe('readest-dropbox://auth');
    expect(isDropboxOAuthRedirectUrl('readest-dropbox://auth?code=x')).toBe(true);
    expect(isDropboxOAuthRedirectUrl('readest://open')).toBe(false);
  });

  test('account label is the email from get_current_account', async () => {
    let sent: RequestInit | undefined;
    const fetchFn: FetchFn = async (_url, init) => {
      sent = init;
      return new Response(JSON.stringify({ email: 'a@b.c', name: { display_name: 'A' } }));
    };
    expect(await resolveDropboxAccountLabel('T', fetchFn)).toBe('a@b.c');
    expect(sent?.body).toBe('null');
    expect((sent?.headers as Record<string, string>)['Authorization']).toBe('Bearer T');
  });

  test('account label is null on an API error', async () => {
    const fetchFn: FetchFn = async () => new Response('', { status: 401 });
    expect(await resolveDropboxAccountLabel('T', fetchFn)).toBeNull();
  });
});
