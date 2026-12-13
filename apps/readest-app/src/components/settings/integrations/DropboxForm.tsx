import clsx from 'clsx';
import React, { useState } from 'react';
import { useEnv } from '@/context/EnvContext';
import { useTranslation } from '@/hooks/useTranslation';
import { useSettingsStore } from '@/store/settingsStore';
import { eventDispatcher } from '@/utils/event';
import {
  runDropboxConnect,
  runDropboxDisconnect,
} from '@/services/sync/providers/dropbox/dropboxConnect';
import { Tips } from '../primitives';
import FileSyncForm from './FileSyncForm';
import { persistCloudProviderEnabled } from './cloudSync';

const disconnectButtonClass = clsx(
  'eink-bordered',
  'h-10 rounded-lg px-4 text-sm font-medium',
  'text-error hover:bg-error/10',
  'transition-colors duration-150',
  'focus-visible:ring-error/40 focus-visible:outline-hidden focus-visible:ring-2',
);

const primaryButtonClass = clsx(
  'btn btn-contrast',
  'h-10 min-h-10 rounded-lg border-0 px-5 text-sm font-medium',
  'focus-visible:ring-base-content/40 focus-visible:outline-hidden focus-visible:ring-2',
);

/**
 * Dropbox provider panel, embedded in the Integrations Dropbox sub-page. Same
 * three states as `OneDriveForm` (active, configured but off, not
 * connected); Dropbox has no web flow, so there is no session-expired state.
 */
const DropboxForm: React.FC = () => {
  const _ = useTranslation();
  const { settings, setSettings, saveSettings } = useSettingsStore();
  const { envConfig } = useEnv();

  const stored = settings.dropbox;
  const isActive = !!stored?.enabled;
  const isConfigured = !!stored?.accountLabel;
  const [isConnecting, setIsConnecting] = useState(false);

  const persistDropbox = async (patch: Partial<typeof stored>) => {
    const latest = useSettingsStore.getState().settings;
    const next = { ...latest, dropbox: { ...latest.dropbox, ...patch } };
    setSettings(next);
    await saveSettings(envConfig, next);
  };

  // Switch Dropbox on, optionally stamping a freshly-resolved account label.
  // Every other provider is left untouched (#5062).
  const activate = async (accountLabel?: string) => {
    await persistCloudProviderEnabled(envConfig, 'dropbox', true, (s) =>
      accountLabel === undefined ? s : { ...s, dropbox: { ...s.dropbox, accountLabel } },
    );
  };

  const handleConnect = async () => {
    if (isConnecting) return;
    setIsConnecting(true);
    try {
      const { accountLabel } = await runDropboxConnect();
      // Only mark connected after the token persisted (runDropboxConnect
      // throws if the keychain save fails).
      await activate(accountLabel ?? undefined);
      eventDispatcher.dispatch('toast', { type: 'info', message: _('Connected') });
    } catch (e) {
      console.warn('[dropbox] connect failed', e);
      eventDispatcher.dispatch('toast', { type: 'error', message: _('Failed to connect') });
    } finally {
      setIsConnecting(false);
    }
  };

  const handleActivate = async () => {
    await activate();
    eventDispatcher.dispatch('toast', { type: 'info', message: _('Connected') });
  };

  const handleDisconnect = async () => {
    await runDropboxDisconnect();
    // Switch Dropbox off and clear its account label (a full teardown).
    // Other providers keep syncing.
    await persistCloudProviderEnabled(envConfig, 'dropbox', false, (s) => ({
      ...s,
      dropbox: { ...s.dropbox, accountLabel: undefined },
    }));
    eventDispatcher.dispatch('toast', { type: 'info', message: _('Disconnected') });
  };

  if (isActive) {
    return (
      <div className='space-y-5'>
        <FileSyncForm kind='dropbox' stored={stored} persist={persistDropbox} />
        <div className='flex justify-end'>
          <button type='button' onClick={handleDisconnect} className={disconnectButtonClass}>
            {_('Disconnect')}
          </button>
        </div>
      </div>
    );
  }

  if (isConfigured) {
    return (
      <div className='space-y-5'>
        <div className='flex justify-end gap-2'>
          <button type='button' onClick={handleDisconnect} className={disconnectButtonClass}>
            {_('Disconnect')}
          </button>
          <button type='button' onClick={handleActivate} className={primaryButtonClass}>
            {_('Use Dropbox')}
          </button>
        </div>
        <Tips>
          <li>
            {_('Connected as {{account}}. Turn {{provider}} on to start syncing.', {
              account: stored.accountLabel,
              provider: 'Dropbox',
            })}
          </li>
        </Tips>
      </div>
    );
  }

  return (
    <div className='space-y-5'>
      <div className='flex justify-end pt-1'>
        <button
          type='button'
          onClick={handleConnect}
          disabled={isConnecting}
          className={clsx(primaryButtonClass, isConnecting && 'opacity-60')}
        >
          {isConnecting ? (
            <>
              <span className='loading loading-spinner loading-sm' />
              {_('Waiting for sign-in…')}
            </>
          ) : (
            _('Connect')
          )}
        </button>
      </div>
      <Tips>
        <li>{_('Sign-in opens in your browser.')}</li>
        <li>{_('Readest only accesses its own app folder in your Dropbox.')}</li>
      </Tips>
    </div>
  );
};

export default DropboxForm;
