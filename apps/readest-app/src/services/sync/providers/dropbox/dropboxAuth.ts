/**
 * Dropbox's binding to the shared PersistedOAuth and keychain token store, plus
 * the account-label lookup. Dropbox does not rotate refresh tokens; the shared
 * PersistedOAuth keeps the existing one when a refresh omits it.
 */
import { PersistedOAuth } from '@/services/sync/providers/oauth/persistedOAuth';
import {
  createKeychainTokenPersistence,
  type TokenPersistence,
} from '@/services/sync/providers/oauth/keychainTokenStore';
import type { FetchFn, TokenSet } from '@/services/sync/providers/oauth/tokenEndpoint';
import { DROPBOX_URLS } from './dropboxRest';
import { DROPBOX_TOKEN_ENDPOINT } from './dropboxOAuthConfig';

export const DROPBOX_TOKEN_KEY = 'dropbox_token_set';

export const createDropboxTokenPersistence = (): Promise<TokenPersistence | null> =>
  createKeychainTokenPersistence(DROPBOX_TOKEN_KEY, 'Dropbox');

export const resolveDropboxAccountLabel = async (
  accessToken: string,
  fetchFn: FetchFn,
): Promise<string | null> => {
  // An argument-less RPC call takes the JSON body `null`.
  const res = await fetchFn(DROPBOX_URLS.currentAccount, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: 'null',
  });
  if (!res.ok) return null;
  const body = (await res.json()) as { email?: string; name?: { display_name?: string } };
  return body.email ?? body.name?.display_name ?? null;
};

export const createDropboxAuth = (deps: {
  clientId: string;
  fetchFn: FetchFn;
  persistence: TokenPersistence;
  initialTokens?: TokenSet;
}): PersistedOAuth =>
  new PersistedOAuth({
    clientId: deps.clientId,
    tokenEndpoint: DROPBOX_TOKEN_ENDPOINT,
    fetchFn: deps.fetchFn,
    persistence: deps.persistence,
    providerLabel: 'Dropbox',
    resolveAccountLabel: resolveDropboxAccountLabel,
    initialTokens: deps.initialTokens,
  });
