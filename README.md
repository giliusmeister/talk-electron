# Windows 8 Electron Web Wrapper

Reusable Electron wrapper for opening a website as a Windows desktop application.

The default build is configured for Korpus Prava Mattermost:

- site URL: local `.env`
- window title: local `.env`
- Windows application name: local `.env`

The project is pinned to Electron 22, so it can run on Windows 7, Windows 8, and Windows 8.1.

## Requirements

- Node.js and npm
- Windows for building Windows installers

## Install

```bash
npm install
```

## Run Locally

```bash
npm start
```

## Build Executable Files

```bash
npm run build:win
```

Build artifacts are written to `dist/`:

- `*-Setup.exe` is the installer.
- `*-Portable.exe` is the portable executable.
- `win-unpacked/` is the unpacked app folder.

The `.exe` inside `dist/win-unpacked/` uses the plain product name, for example `Example Chat.exe`. That is normal for an unpacked Electron app. Versioned filenames are produced for the installer and portable artifacts in `dist/`.

For a quick unpacked build only:

```bash
npm run build:dir
```

## Configure Website URL, Window Title, And Program Name

Copy `.env.example` to `.env`:

```bash
copy .env.example .env
```

Then edit `.env`:

```env
SITE_URL=https://chat.example.com
APP_NAME=Example Chat
PRODUCT_NAME=Example Chat
ARTIFACT_NAME=Example_Chat
APP_ID=com.example.chat
SHORTCUT_NAME=Example Chat
SESSION_PARTITION=example-chat
MINIMIZE_TO_TRAY=true
CLOSE_TO_TRAY=true
UNREAD_BADGE_ON_NOTIFICATION=true
SHOW_UNREAD_NOTIFICATION_FALLBACK=true
```

- `SITE_URL` is the website opened by the app.
- `APP_NAME` is the BrowserWindow title shown in the app window.
- `PRODUCT_NAME` controls the Windows app/product name and output file names.
- `ARTIFACT_NAME` controls generated installer/portable filenames. Use underscores here if you do not want spaces in executable filenames.
- `SHORTCUT_NAME` controls Start Menu and desktop shortcut names.
- `APP_ID` should be a stable reverse-DNS identifier for the app, for example `com.company.product`.
- `SESSION_PARTITION` controls the persistent cookie/storage profile. Use a different value for each wrapped site.
- `MINIMIZE_TO_TRAY=true` hides the app in the system tray when the window is minimized.
- `CLOSE_TO_TRAY=true` hides the app in the system tray when the window close button is clicked.
- `UNREAD_BADGE_ON_NOTIFICATION=true` marks the tray icon as unread when the site shows a notification while the app is hidden or unfocused.
- `SHOW_UNREAD_NOTIFICATION_FALLBACK=true` shows a generic native notification when the page title changes to an unread count while the app is hidden or unfocused.

The notification permission is granted only to the origin from `SITE_URL`. For example, if `SITE_URL` is `https://chat.example.com/team`, only `https://chat.example.com` receives notification permission.

In packaged builds, the app reads config in this order:

1. `.env` next to the executable.
2. `resources/.env` bundled by `electron-builder` when a local `.env` exists during the build.

This means the wrapper can be repointed to another website without editing `src/main.cjs`.

Also update `package.json` for public metadata:

```json
{
  "name": "example-chat-wrapper",
  "description": "Electron wrapper for Example Chat",
  "author": "Example Company"
}
```

After changing program names, rebuild:

```bash
npm run build:win
```

## Notifications And Push

The wrapper automatically grants notification permission to the configured site origin and disables renderer background throttling. This helps realtime chat sites keep websocket connections and in-page notifications active while the window is minimized.

Full Web Push support depends on the website and on Electron 22's Chromium runtime. Regular website notifications and push flows that work in Electron should be allowed by this wrapper.

## Tray And Exit

When tray mode is enabled, minimizing or closing the window hides the app instead of exiting. Use the tray icon context menu or the app menu to choose `Exit` for a real application quit.

When unread notification badging is enabled, the tray icon switches to a red-dot variant after a site notification is shown while the app is hidden or unfocused. The badge is cleared when the app window is shown or focused.

Only one app instance is allowed. If the user launches the executable again, the already-running window is shown instead of starting a second copy.

Some wrapped sites, including Mattermost-like chat apps, may not expose the same push integration to a plain Electron wrapper that their official desktop app uses. The fallback notification setting covers the common websocket/title-update case by showing a generic native notification when the hidden window title changes to an unread count such as `(1) ...`.

## Cache And Session

Use `File -> Clear and Reload` or the tray menu `Clear and Reload` when the wrapped site gets stuck. This clears the browser cache and reloads the page without intentionally logging the user out.

Use `File -> Clear Session / Logout` or the tray menu `Clear Session / Logout` to remove cookies, local storage, cache, and other saved site data for this wrapper profile. This is a real logout/reset action and asks for confirmation.

Use `File -> Test Notification` or the tray menu `Test Notification` to verify that native Windows notifications work for the wrapper itself.

## Why Electron 22

Electron 22 is the last Electron major version that supports Windows 7, Windows 8, and Windows 8.1. Electron 23 and newer require Windows 10 or newer.

Electron 22 is end-of-life and includes an old Chromium version. Use this project only when support for old Windows versions is required.
