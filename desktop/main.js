// Desktop edition: the offline app in its own window. It makes no network requests.
const { app, BrowserWindow, Menu, protocol, net, session, dialog } = require('electron');
const path = require('node:path'), fs = require('node:fs'), { pathToFileURL } = require('node:url');
const ROOT = path.join(__dirname, 'app');
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
for (const f of ['disable-background-networking', 'disable-component-update', 'disable-domain-reliability', 'no-pings']) app.commandLine.appendSwitch(f);
if (!app.requestSingleInstanceLock()) app.quit();
let win = null;
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(() => {
  protocol.handle('app', req => { const f = path.normalize(path.join(ROOT, decodeURIComponent(new URL(req.url).pathname)));
    if (f !== ROOT && !f.startsWith(ROOT + path.sep) || !fs.existsSync(f)) return new Response('Not found', { status: 404 }); return net.fetch(pathToFileURL(f).toString()); });
  const s = session.defaultSession;
  s.setSpellCheckerLanguages([]); s.setSpellCheckerEnabled(false);                                                  // or the engine fetches a dictionary from the internet
  s.webRequest.onBeforeRequest((d, cb) => cb({ cancel: /^(https?|wss?|ftp):/.test(d.url) }));                       // nothing leaves this computer
  s.setPermissionRequestHandler((_, p, cb) => cb(['clipboard-sanitized-write', 'persistent-storage'].includes(p)));
  /* Files go straight to Downloads. An existing file is never replaced. */
  s.on('will-download', (_, item) => { const dir = app.getPath('downloads'), { name, ext } = path.parse(item.getFilename()); let f = path.join(dir, name + ext), n = 1; while (fs.existsSync(f)) f = path.join(dir, `${name} (${n++})${ext}`); item.setSavePath(f);
    item.once('done', (_, state) => { if (state !== 'completed') dialog.showMessageBox(win, { type: 'error', message: 'The file could not be saved', detail: `${f}\n\nYour submission is safe in the archive. Open it there and press Download Word file.` }); }); });
  Menu.setApplicationMenu(Menu.buildFromTemplate([...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []), { label: 'Edit', submenu: [{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] }, { label: 'View', submenu: [{ role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { type: 'separator' }, { role: 'togglefullscreen' }] }]));
  open(); app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) open(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
function open() {
  win = new BrowserWindow({ width: 1366, height: 860, minWidth: 700, minHeight: 560, backgroundColor: '#ffffff', autoHideMenuBar: true, icon: path.join(ROOT, 'icon-512.png'), webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false, autoplayPolicy: 'no-user-gesture-required' } });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.on('will-prevent-unload', e => { if (dialog.showMessageBoxSync(win, { type: 'warning', buttons: ['Keep writing', 'Close anyway'], defaultId: 0, cancelId: 0, message: 'An examination is in progress', detail: 'Your work is saved, but the timer keeps running while the app is closed.' }) === 1) e.preventDefault(); });
  win.loadURL('app://focus/index.html');
}
