/**
 * Assemble the Dropbox {@link FileSyncProvider} for the Tauri apps: the
 * env-baked App key, native `fetch` (bypasses the WebView CSP and CORS), and
 * the keychain token store. Kept apart from `dropboxConnect.ts` so the
 * provider registry can import it without an import cycle.
 */
import { fetch as tauriFetch } from '@tauri-apps/plugin-http';
import { isTauriAppPlatform } from '@/services/environment';
import type { FileSyncProvider } from '@/services/sync/file/provider';
import { createDropboxProvider, type FetchFn } from './DropboxProvider';
import { createDropboxAuth, createDropboxTokenPersistence } from './dropboxAuth';
import { getDropboxClientId } from './dropboxOAuthConfig';

export const nativeFetch = tauriFetch as unknown as FetchFn;

/** Whether this build can offer Dropbox: a Tauri app with an App key baked in. */
export const isDropboxAvailable = (): boolean => isTauriAppPlatform() && !!getDropboxClientId();

/** The provider, or `null` when Dropbox can't run here (see {@link isDropboxAvailable}). */
export const buildDropboxProvider = async (): Promise<FileSyncProvider | null> => {
  const clientId = getDropboxClientId();
  if (!isTauriAppPlatform() || !clientId) return null;
  const persistence = await createDropboxTokenPersistence();
  if (!persistence) return null;
  return createDropboxProvider(
    createDropboxAuth({ clientId, fetchFn: nativeFetch, persistence }),
    nativeFetch,
  );
};
