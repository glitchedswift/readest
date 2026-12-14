/**
 * Pure request helpers for the Dropbox API v2. Dropbox is PATH-addressed like
 * Graph, but every call is a POST: RPC endpoints (`api.dropboxapi.com`) take a
 * JSON body, content endpoints (`content.dropboxapi.com`) take their argument
 * in the `Dropbox-API-Arg` header. With an "App folder" app, `/` is the app's
 * own folder (`/Apps/<app name>`) and the API spells that root as `""`.
 * No fetch, no auth, no state.
 */

export const DROPBOX_API = 'https://api.dropboxapi.com/2';
export const DROPBOX_CONTENT = 'https://content.dropboxapi.com/2';

export const DROPBOX_URLS = {
  getMetadata: `${DROPBOX_API}/files/get_metadata`,
  listFolder: `${DROPBOX_API}/files/list_folder`,
  listFolderContinue: `${DROPBOX_API}/files/list_folder/continue`,
  delete: `${DROPBOX_API}/files/delete_v2`,
  currentAccount: `${DROPBOX_API}/users/get_current_account`,
  download: `${DROPBOX_CONTENT}/files/download`,
  upload: `${DROPBOX_CONTENT}/files/upload`,
} as const;

export const DROPBOX_API_ARG_HEADER = 'Dropbox-API-Arg';

/** Map a provider path to Dropbox's spelling: root is `""`, no trailing slash. */
export const toDropboxPath = (path: string): string => {
  const trimmed = path.replace(/\/+$/, '');
  if (trimmed === '') return '';
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
};

/**
 * Serialise a `Dropbox-API-Arg` header value. HTTP headers must be ASCII, so
 * Dropbox requires every non-ASCII character JSON-escaped as `\uXXXX` (a book
 * titled in Chinese or with an accent would otherwise be rejected).
 */
export const encodeApiArg = (arg: unknown): string =>
  JSON.stringify(arg).replace(
    /[\u007f-￿]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
