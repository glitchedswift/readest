/**
 * Dropbox OAuth config for the shared runners: a public (secretless) PKCE
 * client, `token_access_type=offline` so Dropbox issues a refresh token, the
 * scopes an App-folder sync needs plus the account label, and a fixed
 * custom-scheme redirect registered in the platform manifests.
 *
 * There is no official Readest Dropbox app: a build enables Dropbox by setting
 * `NEXT_PUBLIC_DROPBOX_CLIENT_ID` to the App key of an "App folder" app whose
 * redirect URIs include {@link DROPBOX_REDIRECT_URI}.
 */
import type { OAuthClientConfig } from '@/services/sync/providers/oauth/oauthFlow';

export const DROPBOX_AUTH_ENDPOINT = 'https://www.dropbox.com/oauth2/authorize';
export const DROPBOX_TOKEN_ENDPOINT = 'https://api.dropboxapi.com/oauth2/token';
export const DROPBOX_SCOPE =
  'account_info.read files.metadata.read files.content.read files.content.write';
export const DROPBOX_REDIRECT_SCHEME = 'readest-dropbox';
export const DROPBOX_REDIRECT_URI = `${DROPBOX_REDIRECT_SCHEME}://auth`;

export const getDropboxClientId = (): string | undefined =>
  process.env['NEXT_PUBLIC_DROPBOX_CLIENT_ID'] || undefined;

export const buildDropboxOAuthConfig = (clientId: string): OAuthClientConfig => ({
  clientId,
  scope: DROPBOX_SCOPE,
  authEndpoint: DROPBOX_AUTH_ENDPOINT,
  tokenEndpoint: DROPBOX_TOKEN_ENDPOINT,
  redirectUri: DROPBOX_REDIRECT_URI,
  redirectScheme: DROPBOX_REDIRECT_SCHEME,
  authParams: { token_access_type: 'offline' },
});

/** Whether an OS-delivered URL is the Dropbox OAuth redirect (not a book to import). */
export const isDropboxOAuthRedirectUrl = (url: string): boolean =>
  url.toLowerCase().startsWith(`${DROPBOX_REDIRECT_SCHEME}:`);
