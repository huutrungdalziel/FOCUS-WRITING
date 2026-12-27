# Focus Writing

Timed writing for exams and practice. It runs on its own: no account, no AI service, and no internet connection for anything one person does.

## Which edition to use

| Edition | Where it is | Internet | Live sharing |
|---|---|---|---|
| Web app | `server/` with `dist/web/` | Needed once, then opens offline | Yes |
| Web app without a server | `dist/offline/` on any static HTTPS host | Needed once, then opens offline | No |
| Single file | `dist/Focus-Writing-Offline.html` | Never | No |
| Desktop app | `desktop/` | Never | No |

**Offline mode:** one computer, everything except live sharing.
**Online shared mode:** open the web app's address, start a task and press SHARE SESSION. It needs the server and an internet connection.

## Start it

**Single file.** Copy `Focus-Writing-Offline.html` to the computer and double-click it. Chrome or Edge is recommended. Leave the file where it is: some browsers tie saved work to its location.

**Desktop app.** Unzip, then open `Focus Writing.exe` (Windows) or `Focus Writing` (Linux). The app is not code-signed, so Windows shows a warning the first time: choose More info, then Run anyway. See "Build the desktop app" for macOS.

**Web app on your own computer.** Install Node.js 22.13 or newer from https://nodejs.org, open a terminal in this folder and run:

    npm ci
    npm run build
    npm start

Then open http://localhost:3000. To put it on the internet, see `docs/DEPLOY.md`.

**Install the web app.** Chrome and Edge: the install icon in the address bar. Safari on Mac: File, then Add to Dock. iPhone and iPad: Share, then Add to Home Screen. Open the app once while online first. This works only at an https:// address or at localhost.

## Back up, restore and move to another computer

1. Open Archive and press **Back up all**. One `.json` file is saved with every submission, its images, timestamps and status.
2. On the other computer, open Archive, press **Restore backup** and choose that file.

Restoring only adds. A submission that is already there is never changed. Each submission can also be saved as a Word file from its own page.

Each edition, browser and web address keeps its own archive, so use a backup to move between them. Updating the app keeps the archive. Clearing the browser's site data erases it, so back up first. The backup file is plain text and is not encrypted.

An examination in progress is not part of a backup.

## Three-phase timer

- Set a total time, a draft time and an error check of 1, 2 or 3 minutes. Final writing is always the total minus the other two. Either can be switched off. "No draft phase" gives a single timer with an ordinary scratchpad.
- **DRAFT:** only the question and Draft Notes are open. **FINAL WRITING:** starts by itself, the notes are locked and kept for reference. **ERROR CHECK:** the last minutes, when the writing can still be corrected. It is then submitted by itself.
- The phase comes from the start time, so reloading or closing the app never adds time.
- **Teacher PIN** (Settings): lets a teacher reset or restart an exam in progress. Resets are counted in the submission. The PIN stops casual use; it is not strong security. A lost PIN can only be removed by clearing the app's data, so back up the archive first.

## Publish with GitHub

- **Website for single users:** in the repository, set Settings, Pages, Source to **GitHub Actions**, then run the "Website" workflow in Actions. It runs again after every change. The address is `https://YOUR-NAME.github.io/YOUR-REPOSITORY/`, and the single file is at `Focus-Writing-Offline.html` under it.
- **Desktop apps:** run the "Desktop app" workflow in Actions, then download the results from its page.
- **Live sharing** needs the server, which GitHub Pages cannot run. See `docs/DEPLOY.md`.

## Everyday use

- A new task starts with the duration, draft time, word limits and reminders of the last one. Timer type and early submission always start at the strict setting.
- **Write again**, on a submission's page, starts a new task with the same question, images and settings. The submission itself is not changed.
- On a phone, the question, the writing and the scratchpad are tabs. On larger screens, the two icons beside SUBMIT show or hide the question and the scratchpad.

## Build it again

    npm ci
    npm run build

`src/` is the only source. The build writes `dist/` and `desktop/app/`, which are not kept in the repository.

## Build the desktop app

    cd desktop
    npm ci
    npm run package

The result is in `desktop/release/`, for the system you run it on. To get Windows, macOS and Linux together, put this folder in a GitHub repository and run the included "Desktop app" workflow. macOS blocks unsigned apps that were downloaded; build on the Mac that will use it, or sign it with an Apple developer account.

## What is where

| Path | Purpose |
|---|---|
| `src/index.html` | The whole app |
| `src/live.js` | Live sharing in the browser |
| `src/sw.js` | Service worker: keeps the app available offline |
| `server/server.js`, `server/schema.sql` | Sharing server and its database |
| `desktop/main.js` | Desktop window |
| `build.js` | Makes the editions |
| `docs/DEPLOY.md` | Hosting, server backup, security notes |
| `docs/DEPENDENCIES.md` | Every external component |
