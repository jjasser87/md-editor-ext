const { app, BrowserWindow, ipcMain, dialog, session } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { FileService } = require('./file-service.cjs');

app.setName('Folio');
const page = path.join(__dirname, 'renderer', 'index.html');
const pageUrl = pathToFileURL(page).href;
let window;
let closing = false;
const files = new FileService();
const filters = [{ name: 'Markdown and text', extensions: ['md', 'markdown', 'mdown', 'txt'] }];

function trusted(event) {
  if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame || event.senderFrame.url !== pageUrl) {
    throw new Error('Untrusted request');
  }
}
function handle(channel, callback) {
  ipcMain.handle(channel, async (event, ...args) => { trusted(event); return callback(...args); });
}

// One window owns the recovery draft. A second launch focuses that window.
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (window) { if (window.isMinimized()) window.restore(); window.focus(); } });
  app.whenReady().then(() => {
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, done) => done(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    // Document renderers cannot contact remote sites; image downloads go through
    // the narrow main-process image service and return verified image bytes.
    session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (_details, done) => done({ cancel: true }));
    window = new BrowserWindow({
      width: 1200, height: 850, minWidth: 760, minHeight: 500, title: 'Folio', show: false,
      icon: path.join(__dirname, 'assets', 'folio.ico'),
      webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    window.removeMenu();
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', (event) => event.preventDefault());
    window.on('close', (event) => { if (!closing) { event.preventDefault(); window.webContents.send('folio:close-request'); } });
    ipcMain.on('folio:close-approved', (event) => { trusted(event); closing = true; window.close(); });
    handle('folio:open', async () => {
      const result = await dialog.showOpenDialog(window, { filters, properties: ['openFile'] });
      return result.canceled ? null : files.open(result.filePaths[0]);
    });
    handle('folio:save', (token, text) => files.save(token, text));
    handle('folio:image', (token, src) => files.image(token, src));
    handle('folio:prepare-save', async (token, name, sources, as) => {
      if (typeof name !== 'string') throw new Error('Invalid document');
      let destination = null;
      if (as || !token) {
        const result = await dialog.showSaveDialog(window, { filters, defaultPath: path.basename(name) });
        if (result.canceled) return null;
        destination = result.filePath;
      }
      return files.prepare(token, destination, sources);
    });
    handle('folio:confirm', async () => {
      const { response } = await dialog.showMessageBox(window, {
        type: 'question', title: 'Unsaved changes — Folio', message: 'Save your changes before continuing?',
        buttons: ['Save', 'Discard', 'Cancel'], defaultId: 0, cancelId: 2, noLink: true,
      });
      return ['save', 'discard', 'cancel'][response];
    });
    handle('folio:print', (_event, options = {}) => new Promise((resolve, reject) => {
      const opts = { printBackground: true };
      if (options.pageSize != null) opts.pageSize = options.pageSize;
      if (options.landscape != null) opts.landscape = !!options.landscape;
      if (options.margins) opts.margins = options.margins;
      if (options.scaleFactor != null) opts.scaleFactor = options.scaleFactor;
      window.webContents.print(opts, (success, reason) => success || /cancel/i.test(reason) ? resolve(success) : reject(new Error(reason)));
    }));
    window.once('ready-to-show', () => window.show());
    window.loadFile(page);
  });
  app.on('window-all-closed', () => app.quit());
}
