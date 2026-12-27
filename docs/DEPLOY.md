# Hosting

## With live sharing

You need a host that runs a Docker container or a Node.js program, supports WebSockets and offers a persistent disk.

1. Put this folder in a repository or upload it to the host. The Dockerfile builds it. Without Docker, use the build command `npm ci --include=dev && npm run build` and the start command `npm start`.
2. Attach a persistent disk at `/data`. Without one, shared sessions are lost at every restart.
3. Set the variables below.
4. Open the HTTPS address the host gives you. Invitation links use that address.

| Variable | Value |
|---|---|
| `TRUST_PROXY` | `1` when the host's own HTTPS proxy is in front, which is usual. Leave it out otherwise. |
| `DATA_DIR` | Folder on the disk. Already `/data` in Docker. |
| `PORT` | Most hosts set it themselves. Default 3000. |
| `KEEP_DAYS` | Days to keep finished shared sessions on the server. Default 90. |

There are no passwords or service keys to configure. Run one copy only: several copies would not see each other's sessions.

## Without live sharing

Use the included "Website" workflow for GitHub Pages (see README), or run `npm ci && npm run build` and upload the contents of `dist/offline/` to any static HTTPS host. There is no server to run.

## Back up and restore the server

Stop the server, then copy the whole data folder (`focus.db` and any files beside it that start with `focus.db`). To restore, stop the server, put the files back and start it. The tables are created automatically from `server/schema.sql`.

## Security notes

- There is no login. Anyone with the address can use the app and start sessions. An invitation link is the key to a session, so send it privately.
- Links and access keys are 192 random bits. The server stores only their hashes. Roles, the time limit and the word minimum are checked on the server.
- Work done outside a shared session never leaves the device.
- In a shared session, the text, question, images and scratchpad are stored on your server, unencrypted. The scratchpad reaches participants only while it is set to SHARED.
- The owner's control of a session is kept in the browser that started it.
- For a single person, the rules run on that person's own computer. Someone with technical skill could alter their own records or clock. For exams that matter, use a shared session, where the server keeps the time and the record.

## Updating

Replace the files and restart. Open windows keep the old version until they are all closed, so an update never interrupts an examination. Saved work is kept.
