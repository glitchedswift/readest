/**
 * Run Dropbox connect / disconnect on the Tauri apps
 * (desktop deep-link, Android Custom Tab, iOS web-auth session). Mirrors the
 * OneDrive equivalents; there is no web flow.
 */
import { type as osType } from '@tauri-apps/plugin-os';
import { resetFileSyncProviderCache } from '@/services/sync/file/providerRegistry';
import { runDesktopDeepLinkOAuth } from '@/services/sync/providers/oauth/oauthDesktop';
import { runAndroidOAuth } from '@/services/sync/providers/oauth/oauthAndroid';
import { runIosOAuth } from '@/services/sync/providers/oauth/oauthIos';
import { nativeFetch } from './buildDropboxProvider';
import { createDropboxAuth, createDropboxTokenPersistence } from './dropboxAuth';
import { buildDropboxOAuthConfig, getDropboxClientId } from './dropboxOAuthConfig';

const resolveOAuthRunner = () => {
  const os = osType();
  if (os === 'android') return runAndroidOAuth;
  if (os === 'ios') return runIosOAuth;
  return runDesktopDeepLinkOAuth;
};

/**
 * Run the platform Dropbox sign-in, save the refresh token, and return the
 * account label. Throws when the token could not be saved, so the caller never
 * marks Dropbox connected against a token that won't survive a restart.
 */
export const runDropboxConnect = async (): Promise<{ accountLabel: string | null }> => {
  resetFileSyncProviderCache();
  const clientId = getDropboxClientId();
  if (!clientId) throw new Error('Dropbox is not configured in this build');
  const persistence = await createDropboxTokenPersistence();
  if (!persistence) throw new Error('Dropbox requires a Readest app build with secure storage');

  const tokens = await resolveOAuthRunner()(buildDropboxOAuthConfig(clientId), nativeFetch);
  await persistence.save(tokens);

  const auth = createDropboxAuth({
    clientId,
    fetchFn: nativeFetch,
    persistence,
    initialTokens: tokens,
  });
  const accountLabel = await auth.accountLabel().catch((e: unknown) => {
    console.warn('[dropbox] account label fetch failed', e);
    return null;
  });
  return { accountLabel };
};

/** Forget the stored Dropbox token (the settings flag is cleared by the caller). */
export const runDropboxDisconnect = async (): Promise<void> => {
  resetFileSyncProviderCache();
  const persistence = await createDropboxTokenPersistence();
  await persistence?.clear();
};
