# QuantumWeb

A desktop web browser for Windows, built on Chromium (through Electron), that you can restyle, extend and rewire.

## Install it

1. Download `QuantumWeb-Setup-<version>.exe` from the [newest release](https://github.com/QuantumOfficial2025/QuantumWeb/releases/latest).
2. Open it and press Install. No administrator rights are needed.

The installer is not signed with a paid certificate, so Windows may say "Windows protected your PC". If you downloaded it from the Releases page here, choose **More info > Run anyway**.

After that you never need the installer again: QuantumWeb looks for new versions by itself, downloads them, and shows an **Update** button when one is ready. Settings > Startup has the choice to be asked first or to turn this off.

To remove it, use Windows Settings > Apps.

## What you can change

| Where | What |
| --- | --- |
| Settings > Appearance | 8 one-click looks, 24 themes, a theme editor, export and import, wallpaper behind the bars, fonts, rounding, density, custom CSS |
| Settings > Tabs | Tab bar on any side of the window, 5 tab shapes, widths, previews, tab sleeping |
| Settings > Toolbar | Drag buttons in and out, toolbar on top or bottom, bookmarks bar, sites in the sidebar |
| Settings > My buttons | Buttons of your own that run commands, open pages, change the theme and wait, in any order |
| New tab page | Drag widgets into the order you like: clock, shortcuts, notes, to-do list, calendar, countdown, bookmarks and widgets from plugins. Backgrounds and custom CSS |
| Settings > Gestures and sounds | Draw with the right mouse button to run any command, sound packs |
| Settings > Shortcuts | Every command can have its own keys |
| Studio > Plugins | Features in a sandbox. 17 included. See [PLUGINS.md](PLUGINS.md) |
| Studio > Mods | CSS and JavaScript for websites or the browser window. 28 included, imports `.user.js` and `.user.css` |
| Studio > Share | Put your look, mods and buttons in one file, or load someone else's |
| Studio > Chrome extensions | Loads unpacked extensions from a folder |

Other features: profiles, tabs you can drag between windows, recently closed tabs and windows, address completion, automatic retry when a page fails, tab groups, saved passwords, read later, saved tab sets, hiding any part of a page, media controls, workspaces, split view, command palette (Ctrl+K), reader mode, focus mode, dark mode for any site, private windows, ad and tracker blocking, find in page, picture in picture, screenshots of the view or the whole page, downloads, session restore, per-site permissions, bookmark import (also straight from Chrome, Edge, Brave and Vivaldi) and export.

## Known limits

- **Chrome extensions:** the engine supports only part of Chrome's extension system, and the Chrome Web Store can't install into QuantumWeb. Simple content-script extensions tend to work; many bigger ones do not.
- **Protected video:** Netflix, Disney+, Spotify and similar need Widevine DRM, which is not part of Electron.
- **Google sign-in:** Google may refuse to sign you in, because it blocks browsers it does not recognise.
- **Location:** sites can ask and you can allow it, but no position is returned without a location service key.
- **Passwords:** they are encrypted with your Windows account and stay on this computer. Anyone using your unlocked Windows account can read them. There is no master password.
- **Not included:** sync between computers. Versions for Mac and Linux.
- **Security updates:** the browser is only as current as its Electron version, so new releases need to keep up with Electron.

## For developers

You need [Node.js](https://nodejs.org) 22.12 or newer.

```
npm install      # first time only, downloads the Chromium engine
npm start        # run from source
npm test
npm run package  # dist/QuantumWeb/QuantumWeb.exe, a copy that runs without installing
```

`QuantumWeb.exe --profile=work` starts a separate profile with its own cookies, history, settings and plugins.

```
src/main/      main process: windows, tabs, settings, blocker, plugins, mods
src/preload/   the only bridges between pages and the main process
src/ui/        the browser window (tabs, toolbar, menus, sidebar)
src/pages/     quantum:// pages (new tab, settings, studio, history...)
plugins/       bundled plugins
mods/          bundled mods
installer/     the installer and uninstaller (C#)
scripts/       building and publishing
test/          npm test
```

`npm test` runs every suite at the same time, each in its own hidden copy of the app with a throwaway profile. Name suites to run fewer: `node test/run.js ui addons`.

How the window works: the UI is one transparent page that fills the window, and each tab is its own view on top of it. While a menu is open the UI is moved above the tab, which lets menus overlap web pages.

### Publishing a version

1. Raise `version` in `package.json` and add a `## <version>` part to `CHANGELOG.md`.
2. Commit.
3. `npm run release`. This needs git and the GitHub CLI (`gh auth login`), and Windows.

The script runs the tests, builds everything, makes the tag `v<version>` and a GitHub release with three files:

| File | For |
| --- | --- |
| `QuantumWeb-Setup-<version>.exe` | New users. Also used by installed copies when the Electron version changed |
| `QuantumWeb-App-<version>.qwapp` | Installed copies. Only QuantumWeb's own files, so it is small |
| `latest.json` | Tells installed copies what is new, with a checksum of both files |

An update is unpacked into `resources/updates/<version>` and started from there. If it fails to start, the previous version is used again. `src/main/boot.js` and `versions.js` make that choice and can only be replaced by the installer.

Security rules worth keeping:

- Web pages run sandboxed and get no browser API. `src/main/main.js` checks the sender of every call.
- Only `quantum://passwords/` can read saved passwords. Filling checks the site's exact origin first.
- Web pages can't open, frame or redirect to `quantum://` or `file://` addresses.
- Plugins have no Node access and are limited to the permissions the user approved. If a plugin's permissions change, it stays off until approved again.
