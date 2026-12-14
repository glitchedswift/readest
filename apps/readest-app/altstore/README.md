# AltStore builds

Unsigned Readest IPAs for classic AltStore, built by
`.github/workflows/ios-altstore.yml` on a macOS runner.

## Build and publish

1. Enable GitHub Actions on the repository (Actions tab).
2. Run **iOS AltStore build** from the Actions tab, or push a tag named
   `altstore-v<anything>`.
3. The run publishes `Readest-<version>.ipa` on its own release and refreshes
   the source on the `altstore-source` release.

## Add the source to AltStore

In AltStore: Browse › Sources › **+**, and enter:

```
https://github.com/glitchedswift/readest/releases/download/altstore-source/apps.json
```

`apps.json` in this folder is the template: edit the name, description or icon
here, and the next build publishes it. The version history lives in the
published file, not in this one.

## What this build leaves out

AltStore signs with the user's own Apple ID. A free account cannot provision
these, so the build drops their entitlements:

- Sign in with Apple
- iCloud Drive sync (the iCloud row stays hidden)
- CarPlay
- Universal links (`web.readest.com`)

The App Group stays, so the reading widget and share extension work.
