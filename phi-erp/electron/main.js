'use strict';

const { app, BrowserWindow, Menu, shell, dialog, Tray, nativeImage } = require('electron');
const path = require('path');
const http = require('http');
const fs   = require('fs');

const PORT    = 4173;
const APP_URL = `http://localhost:${PORT}`;

// ── Path resolution ───────────────────────────────────────────────────────────
// Packaged (.exe):
//   process.resourcesPath  → win-unpacked\resources\
//   app code (asar)        → win-unpacked\resources\app\   (read via asar)
//   data (extraResources)  → win-unpacked\resources\data\  (writable, outside asar)
// Development:
//   __dirname              → phi-erp-app\electron\
//   app code               → phi-erp-app\
//   data                   → phi-erp-app\data\

const APP_CODE = app.isPackaged
  ? path.join(process.resourcesPath, 'app')
  : path.join(__dirname, '..');

const DATA_DIR = app.isPackaged
  ? path.join(process.resourcesPath, 'data')
  : path.join(__dirname, '..', 'data');

// Ensure data directory exists
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

// ── Start embedded server ─────────────────────────────────────────────────────
function startServer() {
  // chdir to resourcesPath (writable), NOT into asar
  const workDir = app.isPackaged
    ? process.resourcesPath
    : path.join(__dirname, '..');
  try { process.chdir(workDir); } catch(e) { /* ignore */ }

  // Tell db.js where to store the database
  process.env.PHI_DATA_DIR = DATA_DIR;
  process.env.PORT = String(PORT);

  require(path.join(APP_CODE, 'server', 'index.js'));
}

// ── Poll until server is ready ────────────────────────────────────────────────
function waitForServer() {
  return new Promise((resolve, reject) => {
    let n = 0;
    const check = () => {
      http.get(`${APP_URL}/api/me`, res => { res.resume(); resolve(); })
          .on('error', () => { if (++n > 60) reject(new Error('Server start timeout')); else setTimeout(check, 200); });
    };
    check();
  });
}

// ── Icon ──────────────────────────────────────────────────────────────────────
function getIcon() {
  const p = path.join(__dirname, 'icons', 'icon.png');
  return fs.existsSync(p) ? nativeImage.createFromPath(p) : undefined;
}

// ── Splash screen ─────────────────────────────────────────────────────────────
function createSplash() {
  const w = new BrowserWindow({
    width: 440, height: 300, frame: false, transparent: true,
    alwaysOnTop: true, resizable: false, skipTaskbar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false }
  });
  w.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`<!DOCTYPE html>
<html><head><style>
*{margin:0;padding:0;box-sizing:border-box}
body{width:440px;height:300px;background:#1e2a4a;border-radius:16px;display:flex;
  flex-direction:column;align-items:center;justify-content:center;
  font-family:Arial,sans-serif;color:white;overflow:hidden;-webkit-app-region:drag}
.top{position:absolute;top:0;left:0;right:0;height:5px;
  background:linear-gradient(90deg,#1d4ed8,#3b82f6,#60a5fa);border-radius:16px 16px 0 0}
.bars{display:flex;gap:7px;margin-bottom:20px}
.b{height:20px;border-radius:4px;background:#2563eb}
.b1{width:40px;opacity:.95}.b2{width:28px;opacity:.7}.b3{width:50px;opacity:.5}
h1{font-size:26px;font-weight:700;letter-spacing:3px;margin-bottom:4px}
p{font-size:11px;color:rgba(255,255,255,.5);letter-spacing:2px;margin-bottom:28px}
.track{width:260px;height:4px;background:rgba(255,255,255,.1);border-radius:2px;overflow:hidden}
.fill{height:100%;background:linear-gradient(90deg,#1d4ed8,#60a5fa);
  animation:go 2.5s ease-in-out forwards;border-radius:2px}
@keyframes go{0%{width:0%}50%{width:60%}100%{width:100%}}
.msg{font-size:11px;color:rgba(255,255,255,.35);margin-top:12px}
</style></head><body>
<div class="top"></div>
<div class="bars"><div class="b b1"></div><div class="b b2"></div><div class="b b3"></div></div>
<h1>PHI GROUP ERP</h1>
<p>FINANCE MANAGEMENT SYSTEM</p>
<div class="track"><div class="fill"></div></div>
<div class="msg">Starting finance server...</div>
</body></html>`)}`);
  return w;
}

// ── Main window ───────────────────────────────────────────────────────────────
let mainWindow = null;
let tray = null;

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1440, height: 900,
    minWidth: 1100, minHeight: 680,
    show: false,
    title: 'PHI Group ERP',
    icon: getIcon(),
    backgroundColor: '#f8fafc',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: false
    }
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url); return { action: 'deny' };
  });
  mainWindow.on('closed', () => { mainWindow = null; });
  return mainWindow;
}

// ── Native menu ───────────────────────────────────────────────────────────────
function buildMenu() {
  const go = (page) => () => {
    if (!mainWindow) return;
    mainWindow.show(); mainWindow.focus();
    mainWindow.webContents.executeJavaScript(
      `if(typeof navigate==='function')navigate('${page}');`
    ).catch(() => {});
  };

  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'File', submenu: [
      { label: 'New Voucher',        accelerator: 'CmdOrCtrl+N', click: go('voucher-new') },
      { type: 'separator' },
      { label: 'Backup Database...', accelerator: 'CmdOrCtrl+B', click: backupDB },
      { label: 'Open Data Folder',   click: () => shell.openPath(DATA_DIR) },
      { label: 'Open User Manual',   click: openManual },
      { type: 'separator' },
      { label: 'Open in Browser',    click: () => shell.openExternal(APP_URL) },
      { type: 'separator' },
      { label: 'Quit', accelerator: 'CmdOrCtrl+Q', role: 'quit' }
    ]},
    { label: 'Navigate', submenu: [
      { label: 'Dashboard',          accelerator: 'CmdOrCtrl+1', click: go('dashboard') },
      { label: 'Approval Queue',     accelerator: 'CmdOrCtrl+2', click: go('approvals') },
      { label: 'Reports',            accelerator: 'CmdOrCtrl+3', click: go('reports') },
      { label: 'Vouchers',           accelerator: 'CmdOrCtrl+4', click: go('vouchers') },
      { type: 'separator' },
      { label: 'Chart of Accounts',  click: go('coa') },
      { label: 'Cost Centers',       click: go('costcenter') },
      { label: 'Ledgers',            click: go('ledgers') },
      { label: 'Customers',          click: go('customers') },
      { label: 'Suppliers',          click: go('suppliers') },
      { label: 'Projects',           click: go('projects') },
      { type: 'separator' },
      { label: 'Approval Rules',     click: go('approval-rules') },
      { label: 'Audit Log',          click: go('audit') },
    ]},
    { label: 'View', submenu: [
      { role: 'reload',           accelerator: 'CmdOrCtrl+R' },
      { role: 'forceReload',      accelerator: 'CmdOrCtrl+Shift+R' },
      { type: 'separator' },
      { role: 'resetZoom',        accelerator: 'CmdOrCtrl+0' },
      { role: 'zoomIn',           accelerator: 'CmdOrCtrl+=' },
      { role: 'zoomOut',          accelerator: 'CmdOrCtrl+-' },
      { type: 'separator' },
      { role: 'togglefullscreen', accelerator: 'F11' },
      { label: 'Developer Tools', accelerator: 'F12',
        click: () => mainWindow?.webContents.toggleDevTools() }
    ]},
    { label: 'Help', submenu: [
      { label: 'About PHI Group ERP', click: showAbout }
    ]}
  ]));
}

async function backupDB() {
  const src = path.join(DATA_DIR, 'phi-erp.db');
  if (!fs.existsSync(src)) { dialog.showErrorBox('No Database', 'No database found yet.'); return; }
  const { filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'Backup Database',
    defaultPath: `PHI-ERP-Backup-${new Date().toISOString().slice(0,10)}.db`,
    filters: [{ name: 'SQLite Database', extensions: ['db'] }]
  });
  if (filePath) {
    fs.copyFileSync(src, filePath);
    dialog.showMessageBox(mainWindow, { type: 'info', title: 'Backup Saved', message: 'Database backed up to:\n' + filePath });
  }
}

function openManual() {
  const candidates = [
    path.join(DATA_DIR, '..', 'PHI-ERP-User-Manual.pdf'),
    path.join(APP_CODE, 'PHI-ERP-User-Manual.pdf'),
    path.join(app.getPath('exe'), '..', 'PHI-ERP-User-Manual.pdf'),
  ];
  const found = candidates.find(p => fs.existsSync(p));
  if (found) shell.openPath(found);
  else dialog.showMessageBox(mainWindow, { type: 'info', title: 'Manual Not Found',
    message: 'Place PHI-ERP-User-Manual.pdf in the same folder as the app to open it here.' });
}

function showAbout() {
  dialog.showMessageBox(mainWindow || undefined, {
    type: 'info', title: 'About PHI Group ERP',
    message: 'PHI Group ERP v1.0',
    detail: [
      'Finance Management System',
      'PHI Group Holdings Ltd',
      '',
      `Electron : ${process.versions.electron}`,
      `Node.js  : ${process.versions.node}`,
      `Platform : ${process.platform} ${process.arch}`,
      `Data     : ${DATA_DIR}`,
    ].join('\n'),
    buttons: ['OK'], icon: getIcon()
  });
}

function setupTray() {
  const iconPath = path.join(__dirname, 'icons', 'icon.png');
  if (!fs.existsSync(iconPath)) return;
  const img = nativeImage.createFromPath(iconPath).resize({ width: 16 });
  tray = new Tray(img);
  tray.setToolTip('PHI Group ERP');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open',        click: () => { mainWindow?.show(); mainWindow?.focus(); } },
    { label: 'New Voucher', click: () => { mainWindow?.show(); mainWindow?.webContents.executeJavaScript("navigate('voucher-new')").catch(()=>{}); } },
    { type: 'separator' },
    { label: 'Quit', role: 'quit' }
  ]));
  tray.on('double-click', () => { mainWindow?.show(); mainWindow?.focus(); });
}

// ── App lifecycle ─────────────────────────────────────────────────────────────
app.whenReady().then(async () => {
  try { startServer(); } catch(e) {
    dialog.showErrorBox('Server Error', `Failed to start finance server:\n\n${e.message}\n\nData dir: ${DATA_DIR}\nApp code: ${APP_CODE}`);
    app.quit(); return;
  }

  const splash = createSplash();

  try { await waitForServer(); } catch(e) {
    splash.close();
    dialog.showErrorBox('Startup Timeout', 'Finance server did not start in time.\nPlease restart PHI Group ERP.');
    app.quit(); return;
  }

  const win = createMainWindow();
  buildMenu();
  setupTray();
  win.loadURL(APP_URL);
  win.once('ready-to-show', () => { splash.destroy(); win.show(); win.focus(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => {
  if (!mainWindow) { createMainWindow().loadURL(APP_URL); }
  else mainWindow.show();
});
