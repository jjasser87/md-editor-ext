# Folio

Folio is a local Markdown writing app for Windows, built from this repository's
WYSIWYG editor. The desktop edition has native Open, Save, and Save as dialogs,
source editing, tables, diagrams, math, light/dark themes, draft recovery, and
printing through the Windows print dialog (including Microsoft Print to PDF).
It has no Drive connection or sign-in. Linked images are downloaded to local assets.

## Windows app

Requires Windows 10 or later, on Intel/AMD **x64** or **ARM64**. The combined
installer selects the native architecture. 32-bit x86 is not a target.

```sh
npm ci
npm run desktop          # build and launch Folio
npm run test:desktop     # local file safety tests
npm run package:windows  # build x64 + ARM64 into one Windows installer
```

The installer is written to `release/Folio-0.1.2-Windows-Setup.exe`.
Build on Windows with Node.js 22.12 or later. The first package build downloads
Electron and the NSIS installer tools. GitHub Actions can also build it using
the **Folio Windows** workflow or a `folio-v*` tag.

Use `npm run package:windows` for releases: its wrapper forces NSIS-compatible
compression so installation includes the executable and DLLs on both architectures.
Version 0.1.1 fixes missing shortcut targets after installing 0.1.0; install it
over the earlier version to repair the application files.

Use Ctrl+O to open, Ctrl+S to save, Ctrl+Shift+S to save a copy, Ctrl+N for a new
document, and Ctrl+P to print. Folio asks you to save before replacing a document
or closing. It keeps one recovery draft in its local application data; after an
interrupted session, the recovered text opens on launch and Save as lets you
choose a destination. A second launch focuses the existing window.

If a file changes outside Folio, normal Save refuses to overwrite it. Save as
can keep your edits separately. This check is best effort, not a filesystem lock.
Linked Markdown images are downloaded into a folder beside each document, such as
`My Note.assets` for `My Note.md`. Saving writes relative image links into Markdown;
keep the file and its assets folder together when moving or sharing them. Save as
copies images beside the new file. Existing images inside the document folder and
embedded data images also display. Unsaved notes cache previews in memory until
their first save. Failed downloads keep their original links and report a warning.
Supported images: PNG, JPEG, GIF, WebP, AVIF, BMP, ICO, SVG (up to 20 MB each).
Raw HTML image blocks remain read-only source. Use Open rather than dropping a file onto the window.
The current installer is unsigned; Windows may show a publisher warning.

Desktop code is in `desktop/` and `src/desktop/`; both app editions share
`src/editor/`. The original extension remains separately buildable below.

## Original Chrome extension (MV3)

Open, edit and save local Markdown files in a WYSIWYG editor, right in Chrome.

## Features
- WYSIWYG editing (TipTap, fully bundled, no remote code) with toolbar: headings, bold/italic/strike, code, lists, task lists, quotes, links, images, tables, horizontal rules
- Markdown source toggle, light/dark theme
- Open/save real files via the File System Access API (Save writes back to the same file), drag-and-drop, Save as / Download fallback
- Autosaved draft (chrome.storage.local); unsaved work is restored
- On `file://*.md` pages an "Edit in Markdown Editor" button opens the file in the editor (enable "Allow access to file URLs" for the extension in `chrome://extensions`)
- GFM round-trip: tables, task lists, fenced code; raw HTML and footnotes are preserved verbatim (shown read-only)
- Minimal permissions: `storage` only. Strict CSP (`script-src 'self'`).

## Install (load unpacked)
1. Download `dist/md-editor-ext.zip` and unzip it, or build it yourself (below).
2. Open `chrome://extensions`, enable Developer mode, click **Load unpacked**, and select the `extension/` folder (or the unzipped folder).
3. Click the toolbar icon to open the editor.

## Google Drive setup (optional)
Drive editing needs your own Google OAuth client. The extension works fully without it (local files, drag-drop, autosave).

1. In [Google Cloud Console](https://console.cloud.google.com/), create or pick a project and enable the **Google Drive API**.
2. **OAuth consent screen**: choose External, fill in the basics, add the scope `https://www.googleapis.com/auth/drive`, and add your Google account under **Test users**.
3. **Credentials > Create credentials > OAuth client ID**, type **Chrome extension**, Item ID = the extension ID in `EXTENSION_ID.txt` (`egbgaoinpgdhchefefmlakihmbddmnfc`; it is pinned by the `key` field in `manifest.json`, so it is the same on every machine).
4. Put the client ID into the manifest and rebuild:
   ```
   npm run set-client-id -- 1234567890-abc.apps.googleusercontent.com
   npm run release
   ```
5. Reload the extension in `chrome://extensions`, then use **Open from Drive** and sign in.

Notes and limits:
- Sign-in uses `chrome.identity.getAuthToken`, which only works in **Google Chrome** (not Chromium, Edge or Brave).
- The `drive` scope is a Google *restricted* scope. It is fine for personal use with yourself as a test user (Google may show an "unverified app" warning; tokens for test users expire after 7 days). Publishing to the Chrome Web Store would require Google's OAuth verification and security assessment. The narrower `drive.file` scope needs Google's Picker, which loads remote script and is incompatible with this extension's no-remote-code CSP.
- Saving checks Drive's `modifiedTime` first and asks before overwriting a file that changed since you opened it. That check is not atomic (Drive's API has no If-Match for media uploads), so a change landing in the milliseconds between the check and the write can still be overwritten.
- Extra permissions used for Drive: `identity` and host access to `https://www.googleapis.com/*` only.

## Build
```
npm install
npm run build      # bundles src/ into extension/editor/
npm run release    # build + dist/md-editor-ext.zip
```

## Layout
- `extension/` manifest, background, content script, icons; `extension/editor/` is the Vite build output
- `src/page/` editor page (file I/O, autosave, drag-drop, theme, shortcuts)
- `src/editor/` TipTap editor module and round-trip tests (`node src/editor/roundtrip.test.mjs`)
- `qa/` Playwright suite (`cd qa && npm install && npm test`) and `qa/REPORT.md`
- `BUGS.md`, `EDITOR_NOTES.md`, `SCAFFOLD.md`, `PLAN.md` project notes

## Known limits
See `EDITOR_NOTES.md` and `BUGS.md`. Relative image paths (including nested ones like `images/foo.png`) resolve when opening via `?src=file://…` (enable "Allow access to file URLs") or via Open/drag-drop after granting the document folder. Remote images still load when a document is opened.

## New note per click
Every click on the toolbar icon (or the **New** button / Alt+N) opens a new tab with its own empty note named `Untitled-N.md`. Each such tab has its own draft slot (`mdwe.draft.doc.<id>` in `chrome.storage.local`), so notes never overwrite each other. A reload keeps the note (the tab URL carries its id). **Drafts** in the file bar lists unsaved notes that are not open in any tab, so a closed tab's note can be reopened or discarded. Plain page loads (`editor/index.html` with no query) and `?src=` still use the older shared draft slots. Numbering: a new note takes the lowest `N` not used by an open tab or by a stored draft with real text, so empty notes you open and close never use up a number, and with no editor tabs open the next note is `Untitled-1.md`. A blank untitled note never writes a draft. Two quick clicks still get different numbers. No new permissions.
