// Build the AltStore source (apps.json) for an AltStore build of Readest.
//
// Metadata (name, description, icon) comes from the committed template
// `altstore/apps.json`; the version history comes from the source published
// with the previous build, so it survives across builds without a commit.
// The new build becomes the newest entry in `versions` (AltStore 2.x) and is
// mirrored into the top-level `version`/`downloadURL`/... fields that classic
// AltStore 1.x reads.
//
// Usage:
//   node scripts/altstore-source.mjs --template altstore/apps.json \
//     [--previous published-apps.json] --info-plist Info.json \
//     --entitlements a,b --url <ipa url> --size <bytes> \
//     [--description <text>] --out apps.json

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const buildSource = (template, previous, release) => {
  const source = structuredClone(template);
  const app = source.apps[0];
  const previousApp = previous?.apps?.find((a) => a.bundleIdentifier === app.bundleIdentifier);
  const entry = {
    version: release.version,
    buildVersion: release.buildVersion,
    date: release.date,
    localizedDescription: release.localizedDescription,
    downloadURL: release.downloadURL,
    size: release.size,
    minOSVersion: release.minOSVersion,
  };
  const older = (previousApp?.versions ?? []).filter((v) => v.version !== release.version);
  app.versions = [entry, ...older];
  app.version = entry.version;
  app.versionDate = entry.date;
  app.versionDescription = entry.localizedDescription;
  app.downloadURL = entry.downloadURL;
  app.size = entry.size;
  app.appPermissions = { entitlements: release.entitlements, privacy: release.privacy };
  return source;
};

const parseArgs = (argv) => {
  const args = {};
  for (let i = 0; i < argv.length; i += 2) args[argv[i].replace(/^--/, '')] = argv[i + 1];
  return args;
};

const main = () => {
  const args = parseArgs(process.argv.slice(2));
  const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
  const info = readJson(args['info-plist']);
  let previous = null;
  try {
    if (args.previous) previous = readJson(args.previous);
  } catch {
    previous = null; // first build, or no published source yet
  }
  const source = buildSource(readJson(args.template), previous, {
    version: info.CFBundleShortVersionString,
    buildVersion: info.CFBundleVersion,
    date: new Date().toISOString(),
    localizedDescription: args.description ?? `Readest ${info.CFBundleShortVersionString}`,
    downloadURL: args.url,
    size: Number(args.size),
    minOSVersion: info.MinimumOSVersion,
    entitlements: (args.entitlements ?? '').split(',').filter(Boolean),
    privacy: Object.fromEntries(
      Object.entries(info).filter(([key]) => /^NS\w+UsageDescription$/.test(key)),
    ),
  });
  writeFileSync(args.out, `${JSON.stringify(source, null, 2)}\n`);
};

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
