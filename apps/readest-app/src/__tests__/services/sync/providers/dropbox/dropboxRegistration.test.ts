import { describe, expect, test } from 'vitest';
import type { SystemSettings } from '@/types/settings';
import {
  cloudProviderDisplayName,
  getEnabledFileSyncBackends,
} from '@/services/sync/cloudSyncProvider';
import { canBackendRun } from '@/services/sync/file/runLibrarySync';

describe('Dropbox backend registration', () => {
  test('an enabled Dropbox is listed after OneDrive and before iCloud', () => {
    const settings = {
      onedrive: { enabled: true },
      dropbox: { enabled: true },
      icloud: { enabled: true },
    } as unknown as SystemSettings;
    expect(getEnabledFileSyncBackends(settings)).toEqual(['onedrive', 'dropbox', 'icloud']);
    expect(cloudProviderDisplayName('dropbox')).toBe('Dropbox');
  });

  test('Dropbox cannot run outside a Tauri app built with an App key', () => {
    expect(canBackendRun('dropbox')).toBe(false);
  });
});
