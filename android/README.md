# SOKVIA — Android App (Trusted Web Activity)

This directory contains the **Android wrapper** for SOKVIA. It is a
[Trusted Web Activity (TWA)](https://developer.chrome.com/docs/android/trusted-web-activity)
generated with [Bubblewrap](https://github.com/GoogleChromeLabs/bubblewrap). It does **not**
contain any frontend or backend code — it opens the live production site:

| Item | Value |
| --- | --- |
| App name (launcher) | `Sokvia` |
| App name (system) | `Sokvia — Connect. Communicate. Beyond.` |
| Package ID | `com.sokvia.app` |
| Version | `1.0.0` (versionCode `1`) |
| Start URL | `https://sokvia.vercel.app/` |
| Display | `standalone` (no browser address bar once Digital Asset Links verify) |
| Theme / background | `#101724` |
| Min SDK | 24 (Android 7.0) — Target/Compile SDK 36 |
| Signing | Release keystore at `keystore/sokvia-release.keystore`, alias `sokvia-release` |

All API, WebSocket (WSS + one-use tickets), WebRTC signaling, media and auth traffic
goes to the existing production backend configured in the frontend build
(`https://sokviabackend.vercel.app`). The APK itself never contacts any server directly.

## Prerequisites

1. **JDK 17** (`JAVA_HOME` pointing to it)
2. **Android SDK** with `platform-tools`, `platforms;android-36`, `build-tools;36.1.0`
3. **Bubblewrap CLI**: `npm i -g @bubblewrap/cli` (or `npx @bubblewrap/cli`)
4. Bubblewrap configuration (created by `bubblewrap doctor` on first run):
   `~/.bubblewrap/config.json` with `jdkPath` and `androidSdkPath`.

## Building

```bash
cd android

# 1. (First time only, or after a machine change) create local.properties
echo "sdk.dir=$ANDROID_HOME" > local.properties

# 2. Build + sign the release APK (reads passwords from env, never hardcodes them)
export BUBBLEWRAP_KEYSTORE_PASSWORD="<keystore password>"
export BUBBLEWRAP_KEY_PASSWORD="<key password>"
bubblewrap build
# -> android/app-release-signed.apk
```

Alternative without Bubblewrap (plain Gradle + manual signing):

```bash
cd android
./gradlew assembleRelease          # -> app/build/outputs/apk/release/app-release-unsigned.apk
$ANDROID_HOME/build-tools/36.1.0/zipalign -f 4 \
  app/build/outputs/apk/release/app-release-unsigned.apk app-release-unsigned-aligned.apk
$ANDROID_HOME/build-tools/36.1.0/apksigner sign \
  --ks keystore/sokvia-release.keystore \
  --ks-key-alias sokvia-release \
  --out SOKVIA-v1.0.0.apk \
  app-release-unsigned-aligned.apk
```

Debug (development) build:

```bash
./gradlew assembleDebug   # -> app/build/outputs/apk/debug/app-debug.apk
```

Android App Bundle (for Play Store):

```bash
bubblewrap build   # also produces app-release-bundle.aab (jarsigner-signed)
```

> **Signing credentials are user-controlled and never committed.**
> The keystore lives in `android/keystore/` which is git-ignored. If you replace it,
> you MUST regenerate `forntend/public/.well-known/assetlinks.json` with the new
> certificate fingerprint (see below) and re-deploy the frontend.

## Installing on a device

```bash
adb install -r app-release-signed.apk
```

Or copy the `.apk` to an Android device and open it (allow "Install unknown apps"
for the file manager / browser used).

## Regenerating the Android project after config changes

`twa-manifest.json` is the source of truth (package id, colors, version, URLs).
After editing it, either answer **Y** when `bubblewrap build` asks to apply changes,
or run:

```bash
bubblewrap update   # re-fetches https://sokvia.vercel.app/manifest.webmanifest
                    # and regenerates project files (requires the web manifest to be deployed)
```

## Digital Asset Links (removing the browser address bar)

The TWA shows the Chrome address bar unless the site proves the app owns the domain
via `https://sokvia.vercel.app/.well-known/assetlinks.json`.

- The file is generated from the **actual release keystore certificate fingerprint**
  and lives in `forntend/public/.well-known/assetlinks.json`.
- It only takes effect after the frontend is **re-deployed to Vercel**.
- Verify with:

```bash
curl -s https://sokvia.vercel.app/.well-known/assetlinks.json | python3 -m json.tool
# or the official verifier:
# https://developers.google.com/digital-asset-links/tools/generator
```

- After deployment, the app shows without an address bar within one launch
  (Android verifies the statement automatically via the `autoVerify` intent filter).
  Clearing app data or `adb shell pm verify-applinks --re-verify com.sokvia.app`
  forces re-verification.

## Update procedure (future releases)

1. Bump `appVersionName` + `appVersionCode` in `twa-manifest.json`
   (and mirror `versionCode`/`versionName` in `app/build.gradle`, or let
   `bubblewrap build` regenerate it by answering Y).
2. `bubblewrap build` with the same keystore/passwords.
3. Ship `app-release-signed.apk` (same signing key → Android offers an in-place update;
   users keep their login session data).

**Never lose the keystore** — an APK signed with a different key cannot be installed
as an update and cannot be re-published under the same Play Store listing.

## Behaviour notes

- Auth sessions use the site's existing httpOnly cookies + in-memory token refresh;
  they persist inside the app's isolated Chrome profile, exactly like in Chrome.
- Back navigation: the Android back button maps to Chrome's history back inside the TWA,
  so React Router history works as on the web.
- External links (other domains) open in the user's browser via Chrome Custom Tabs —
  the TWA exits safely instead of framing foreign sites.
- Offline: a minimal network-first service worker (`/sw.js` on the site) serves a branded
  "You're offline" page for navigations when the network is down; it never caches the app,
  API, media or WebSocket traffic, and recovery is automatic when connectivity returns.
- Microphone, camera, file picker and downloads are granted through the standard
  Chromium permission prompts (no extra Android permissions are declared — see
  `app/src/main/AndroidManifest.xml`, which contains none).
- Real-time reconnection is handled by the existing frontend WebSocket manager
  (exponential backoff, reconnect on `online`).
