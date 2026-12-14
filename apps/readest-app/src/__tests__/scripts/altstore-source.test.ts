// @vitest-environment node
import { describe, expect, test } from 'vitest';
import { buildSource } from '../../../scripts/altstore-source.mjs';

const template = {
  name: 'Readest',
  apps: [
    {
      name: 'Readest',
      bundleIdentifier: 'com.bilingify.readest',
      localizedDescription: 'new description',
      appPermissions: { entitlements: [], privacy: {} },
      versions: [],
    },
  ],
};

const release = {
  version: '0.12.27',
  buildVersion: '0.12.27',
  date: '2026-12-14T00:00:00Z',
  downloadURL: 'https://example.com/Readest-0.12.27.ipa',
  size: 1234,
  minOSVersion: '16.4',
  localizedDescription: 'Build 7',
  entitlements: ['com.apple.security.application-groups'],
  privacy: { NSLocalNetworkUsageDescription: 'Nearby BookDrop' },
};

describe('buildSource', () => {
  test('adds the build as the newest version with the classic top-level fields', () => {
    const app = buildSource(template, null, release).apps[0];
    expect(app.versions).toEqual([
      {
        version: '0.12.27',
        buildVersion: '0.12.27',
        date: '2026-12-14T00:00:00Z',
        localizedDescription: 'Build 7',
        downloadURL: 'https://example.com/Readest-0.12.27.ipa',
        size: 1234,
        minOSVersion: '16.4',
      },
    ]);
    // AltStore 1.x reads these instead of `versions`.
    expect(app.version).toBe('0.12.27');
    expect(app.versionDate).toBe('2026-12-14T00:00:00Z');
    expect(app.versionDescription).toBe('Build 7');
    expect(app.downloadURL).toBe('https://example.com/Readest-0.12.27.ipa');
    expect(app.size).toBe(1234);
    expect(app.appPermissions).toEqual({
      entitlements: ['com.apple.security.application-groups'],
      privacy: { NSLocalNetworkUsageDescription: 'Nearby BookDrop' },
    });
  });

  test('keeps earlier versions from the published source but metadata from the template', () => {
    const previous = buildSource(
      { ...template, apps: [{ ...template.apps[0]!, localizedDescription: 'old description' }] },
      null,
      { ...release, version: '0.12.26', buildVersion: '0.12.26' },
    );
    const app = buildSource(template, previous, release).apps[0];
    expect(app.versions.map((v: { version: string }) => v.version)).toEqual(['0.12.27', '0.12.26']);
    expect(app.localizedDescription).toBe('new description');
  });

  test('a rebuild of the same version replaces its entry instead of duplicating it', () => {
    const previous = buildSource(template, null, { ...release, size: 1 });
    const app = buildSource(template, previous, release).apps[0];
    expect(app.versions).toHaveLength(1);
    expect(app.versions[0].size).toBe(1234);
  });
});
