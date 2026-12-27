# External components

Nothing is loaded from another website while the app runs. Everything below is included in the build.

| Component | Used for | Where | Licence |
|---|---|---|---|
| None | The app itself, the Word export and the service worker are plain JavaScript | All editions | |
| Yjs, with lib0 and isomorphic.js | Merging simultaneous edits | Web app with sharing | MIT |
| ws | WebSocket connections | Server | MIT |
| Node.js 22.13 or newer, with its built-in SQLite | Running the server | Server | MIT, public domain |
| Electron | Desktop window | Desktop app | MIT |
| esbuild, @electron/packager | Building only | Not in the product | MIT, BSD-2-Clause |

Typeface: Arial from the computer, or its closest match where Arial is not installed. No font is downloaded.
Exact versions are in `package-lock.json` and `desktop/package-lock.json`.
